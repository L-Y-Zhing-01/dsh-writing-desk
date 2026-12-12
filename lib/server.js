import { createReadStream, readFileSync } from 'node:fs'
import { stat } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { AppError, asAppError } from './errors.js'
import { validateLibraryRoot, writeConnectionTest, resolveLibraryRoot } from './library.js'
import { isInside } from './paths.js'
import {
  clearCover,
  createCollection,
  deleteCollection,
  findCollection,
  findCoverFile,
  readOutline,
  renameCollection,
  saveCover,
  saveOutline,
  scanCollections,
  updateCollection,
} from './collections.js'
import {
  createChapter,
  deleteChapter,
  getChapter,
  listChapters,
  patchChapter,
  reorderChapters,
  saveChapter,
} from './chapters.js'
import { readCanon, saveCanon } from './canon.js'
import { getOverview } from './overview.js'
import { analyzeVoiceSamples, buildContinueRequest, createAiEngine, extractOutline, polishText, reviewChapter } from './ai.js'
import {
  DEFAULT_REVIEW_SKILLS,
  effectiveReviewSkills,
  emptyModel,
  isDefaultReviewSkill,
  normalizeModel,
  normalizeReviewSkills,
  resolveReviewSelection,
} from './review-skills.js'
import { collectVoiceSamples, extractUploadedFile } from './extract.js'
import { PROMPT_ENTRIES, effectivePrompts, normalizePromptOverrides } from './prompts.js'
import {
  createVoice,
  deleteVoice,
  duplicateVoice,
  getVoice,
  listVoices,
  saveVoice,
  setDefaultVoice,
} from './voices.js'
import {
  DEFAULT_LIBRARY_ROOT,
  dataDir,
  normalizeSettings,
  readSettings,
  saveSettings,
  settingsFile,
} from './settings.js'

export const BASE = '/writing-desk'
const WEB_ROOT = fileURLToPath(new URL('../web/dist/', import.meta.url))
const PKG = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
const MAX_JSON_BODY = 2 * 1024 * 1024

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
}

function sendJson(res, status, body) {
  const payload = JSON.stringify(body)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  })
  res.end(payload)
}

function sendError(res, error) {
  const appError = asAppError(error)
  if (!res.headersSent) {
    sendJson(res, appError.status || 500, {
      error: { code: appError.code || 'INTERNAL', message: appError.message || '内部错误' },
    })
  } else {
    try {
      res.destroy()
    } catch {
      /* ignore */
    }
  }
}

function notFound(res, api) {
  if (api) return sendJson(res, 404, { error: { code: 'NOT_FOUND', message: '接口不存在' } })
  res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
  res.end('not found')
}

function readJson(req, max = MAX_JSON_BODY) {
  if (req.method !== 'POST' && req.method !== 'PUT' && req.method !== 'PATCH') {
    throw new AppError('METHOD_NOT_ALLOWED', '只接受 POST/PUT/PATCH', 405)
  }
  const type = String(req.headers['content-type'] || '')
  if (!/^application\/json\b/i.test(type)) {
    throw new AppError('UNSUPPORTED_MEDIA_TYPE', '请求体必须是 application/json', 415)
  }
  const origin = req.headers.origin
  if (origin) {
    let originHost = ''
    try {
      originHost = new URL(origin).host
    } catch {
      throw new AppError('BAD_ORIGIN', '请求来源无效', 403)
    }
    if (originHost !== req.headers.host) {
      throw new AppError('BAD_ORIGIN', '只接受同源请求', 403)
    }
  }

  return new Promise((resolve, reject) => {
    let size = 0
    let settled = false
    const chunks = []
    const fail = (error) => {
      if (settled) return
      settled = true
      reject(error)
    }
    req.on('data', (chunk) => {
      if (settled) return
      size += chunk.length
      if (size > max) {
        fail(new AppError('BODY_TOO_LARGE', '请求体过大', 413))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (settled) return
      settled = true
      try {
        const text = Buffer.concat(chunks).toString('utf8').trim()
        resolve(text ? JSON.parse(text) : {})
      } catch {
        reject(new AppError('INVALID_JSON', 'JSON 解析失败'))
      }
    })
    req.on('error', (error) => fail(new AppError('REQUEST_ERROR', error.message, 400)))
  })
}

async function pickDirectory(ctx) {
  const picker = typeof ctx?.get === 'function' ? ctx.get('directoryPicker') : undefined
  if (!picker || typeof picker.capability !== 'function') {
    throw new AppError('DIRECTORY_PICKER_UNAVAILABLE', '当前环境没有可用的文件夹选择器', 501)
  }

  let capability
  try {
    capability = picker.capability()
  } catch (error) {
    throw new AppError('DIRECTORY_PICKER_FAILED', error?.message || '无法读取选择器能力', 500)
  }

  if (!capability || capability.kind !== 'native' || typeof capability.pick !== 'function') {
    return { kind: capability?.kind || 'unknown', path: null, needsManualPath: true }
  }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 120_000)
  try {
    const selected = await capability.pick(controller.signal)
    const picked = typeof selected === 'string' ? selected : selected?.path
    return { kind: 'native', path: picked || null }
  } catch (error) {
    if (error?.name === 'AbortError') {
      return { kind: 'native', path: null, cancelled: true }
    }
    throw new AppError('DIRECTORY_PICKER_FAILED', error?.message || '选择文件夹失败', 500)
  } finally {
    clearTimeout(timer)
  }
}

async function activeRoot() {
  const settings = await readSettings()
  if (!settings.libraryRoot) {
    throw new AppError('LIBRARY_NOT_SET', '请先在概况页设置写作库位置', 400)
  }
  return resolveLibraryRoot(settings.libraryRoot)
}

function defaultModelOf(ctx) {
  const model = typeof ctx?.get === 'function' ? ctx.get('agentDefaultModel') : undefined
  try {
    const selection = model?.currentSelection?.()
    if (selection && typeof selection.provider === 'string' && typeof selection.model === 'string') {
      return { provider: selection.provider, model: selection.model }
    }
  } catch {
    /* ignore */
  }
  return null
}

async function listModelPool(ctx) {
  const llm = typeof ctx?.get === 'function' ? ctx.get('llm') : undefined
  if (!llm || typeof llm.listProviders !== 'function') {
    return { providers: [], defaultModel: defaultModelOf(ctx) }
  }
  const providers = await llm.listProviders()
  const result = await Promise.all(
    (providers || []).map(async (provider) => {
      let models = []
      try {
        models = await llm.listModels(provider.id)
      } catch {
        models = []
      }
      return {
        id: provider.id,
        name: provider.name || provider.id,
        models: models.map((model) => ({
          id: model.id,
          name: model.name || model.id,
          description: model.description || '',
        })),
      }
    }),
  )
  return { providers: result, defaultModel: defaultModelOf(ctx) }
}

async function saveReviewSkills(body) {
  const current = await readSettings()
  const incoming = Array.isArray(body?.skills) ? body.skills : []
  const overrides = {}

  for (const base of DEFAULT_REVIEW_SKILLS) {
    const incomingSkill = incoming.find((item) => item && item.id === base.id)
    const currentSkill = effectiveReviewSkills(current).find((item) => item.id === base.id)
    const source = incomingSkill || currentSkill
    const candidate = {
      id: base.id,
      label: String(source?.label || '').trim() || base.label,
      description: String(source?.description || '').trim() || base.description,
      instruction: String(source?.instruction || '').trim() || base.instruction,
      model: normalizeModel(source?.model),
    }
    if (!isDefaultReviewSkill(candidate)) {
      overrides[base.id] = {
        label: candidate.label,
        description: candidate.description,
        instruction: candidate.instruction,
        model: candidate.model,
        updatedAt: new Date().toISOString(),
      }
    }
  }

  const settings = await saveSettings({
    reviewSkills: normalizeReviewSkills({
      globalModel: body?.globalModel,
      overrides,
    }),
  })
  return {
    skills: effectiveReviewSkills(settings),
    defaults: DEFAULT_REVIEW_SKILLS.map((skill) => ({
      ...skill,
      model: emptyModel(),
      isCustom: false,
      updatedAt: '',
    })),
    globalModel: settings.reviewSkills.globalModel,
    defaultModel: null,
  }
}

async function handleAiStream(req, res, ctx, root, body) {
  const settings = await readSettings()
  const engine = createAiEngine(ctx, resolveReviewSelection(settings, 'continue'))
  if (!engine.available()) {
    throw new AppError('LLM_UNAVAILABLE', '当前环境没有可用的模型，请先在 DSH 配置默认模型', 501)
  }
  const request = await buildContinueRequest(root, body)

  res.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-cache, no-transform',
    connection: 'keep-alive',
    'x-accel-buffering': 'no',
  })

  const send = (event, data) => {
    if (res.writableEnded) return
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
  }

  const controller = new AbortController()
  const abort = () => controller.abort()
  res.on('close', abort)

  try {
    send('meta', {
      task: body?.task || 'continue',
      model: engine.route?.model || '',
      contextChars: request.contextChars,
      targetWords: request.targetWords,
      currentWords: request.currentWords,
      remaining: request.remaining,
    })
    let text = ''
    for await (const delta of engine.stream({
      system: request.system,
      prompt: request.prompt,
      maxTokens: request.maxTokens,
      temperature: request.temperature,
      signal: controller.signal,
    })) {
      text += delta
      send('delta', { text: delta })
    }
    send('done', { text, chars: text.length })
  } catch (error) {
    if (!controller.signal.aborted) {
      send('error', {
        code: error?.code || 'AI_FAILED',
        message: error?.message || '生成失败',
      })
    }
  } finally {
    res.off('close', abort)
    if (!res.writableEnded) res.end()
  }
}

async function handleApi(req, res, url, rest, ctx) {
  const method = req.method || 'GET'

  if (rest === '/api/ping' && method === 'GET') {
    return sendJson(res, 200, {
      ok: true,
      name: 'writing-desk',
      version: PKG.version,
      base: BASE,
      now: new Date().toISOString(),
    })
  }

  if (rest === '/api/settings' && method === 'GET') {
    const settings = await readSettings()
    let rootExists = false
    if (settings.libraryRoot) {
      try {
        const info = await stat(settings.libraryRoot)
        rootExists = info.isDirectory()
      } catch {
        rootExists = false
      }
    }
    return sendJson(res, 200, {
      settings,
      defaults: normalizeSettings({}),
      defaultRoot: DEFAULT_LIBRARY_ROOT,
      rootExists,
      version: PKG.version,
      paths: { dataDir: dataDir(), settingsFile: settingsFile() },
    })
  }

  if (rest === '/api/settings' && (method === 'PUT' || method === 'POST')) {
    const body = await readJson(req)
    let validation = null
    let root = body?.libraryRoot
    if (typeof root === 'string' && root.trim()) {
      validation = await validateLibraryRoot(root)
      root = validation.root
    }
    const settings = await saveSettings({ ...body, ...(validation ? { libraryRoot: root } : {}) })
    return sendJson(res, 200, { settings, validation })
  }

  if (rest === '/api/library/validate' && method === 'POST') {
    const body = await readJson(req)
    const settings = await readSettings()
    const validation = await validateLibraryRoot(body?.path || settings.libraryRoot)
    return sendJson(res, 200, validation)
  }

  if (rest === '/api/library/pick' && method === 'POST') {
    await readJson(req)
    const picked = await pickDirectory(ctx)
    return sendJson(res, 200, picked)
  }

  if (rest === '/api/library/test-write' && method === 'POST') {
    const body = await readJson(req)
    const settings = await readSettings()
    const result = await writeConnectionTest(body?.path || settings.libraryRoot)
    return sendJson(res, 200, result)
  }

  if (rest === '/api/library/root' && method === 'GET') {
    const settings = await readSettings()
    const root = resolveLibraryRoot(settings.libraryRoot)
    return sendJson(res, 200, { root })
  }

  if (rest === '/api/overview' && method === 'GET') {
    const settings = await readSettings()
    const root = settings.libraryRoot ? resolveLibraryRoot(settings.libraryRoot) : ''
    const overview = await getOverview(root, { year: url.searchParams.get('year') })
    return sendJson(res, 200, overview)
  }

  if (rest === '/api/models' && method === 'GET') {
    const pool = await listModelPool(ctx)
    return sendJson(res, 200, pool)
  }

  if (rest === '/api/skills' && method === 'GET') {
    const settings = await readSettings()
    return sendJson(res, 200, {
      skills: effectiveReviewSkills(settings),
      defaults: DEFAULT_REVIEW_SKILLS.map((skill) => ({
        ...skill,
        model: emptyModel(),
        isCustom: false,
        updatedAt: '',
      })),
      globalModel: settings.reviewSkills.globalModel,
      defaultModel: defaultModelOf(ctx),
    })
  }

  if (rest === '/api/skills' && (method === 'PUT' || method === 'POST')) {
    const body = await readJson(req)
    const result = await saveReviewSkills(body)
    result.defaultModel = defaultModelOf(ctx)
    return sendJson(res, 200, result)
  }

  if (rest === '/api/prompts' && method === 'GET') {
    const settings = await readSettings()
    return sendJson(res, 200, { prompts: effectivePrompts(settings) })
  }

  if (rest === '/api/prompts' && (method === 'PUT' || method === 'POST')) {
    const body = await readJson(req)
    // 只接受 { overrides: { id: text } }；文本为空表示恢复默认。
    const settings = await saveSettings({
      prompts: { overrides: normalizePromptOverrides(body?.overrides) },
    })
    return sendJson(res, 200, { prompts: effectivePrompts(settings) })
  }

  if (rest === '/api/collections' && method === 'GET') {
    const root = await activeRoot()
    const { collections, warnings } = await scanCollections(root)
    return sendJson(res, 200, { collections, warnings })
  }

  if (rest === '/api/collections' && method === 'POST') {
    const root = await activeRoot()
    const body = await readJson(req)
    const { collection } = await createCollection(root, body)
    return sendJson(res, 200, { collection })
  }

  let match = rest.match(/^\/api\/collections\/([^/]+)\/outline$/)
  if (match && (method === 'GET' || method === 'PUT')) {
    const root = await activeRoot()
    const id = decodeURIComponent(match[1])
    if (method === 'GET') {
      const outline = await readOutline(root, id)
      return sendJson(res, 200, { outline })
    }
    const body = await readJson(req)
    const result = await saveOutline(root, id, body?.outline ?? '')
    return sendJson(res, 200, result)
  }

  match = rest.match(/^\/api\/collections\/([^/]+)\/chapters\/reorder$/)
  if (match && method === 'PATCH') {
    const root = await activeRoot()
    const id = decodeURIComponent(match[1])
    const body = await readJson(req)
    const result = await reorderChapters(root, id, body?.order)
    return sendJson(res, 200, result)
  }

  match = rest.match(/^\/api\/collections\/([^/]+)\/chapters$/)
  if (match && (method === 'GET' || method === 'POST')) {
    const root = await activeRoot()
    const id = decodeURIComponent(match[1])
    if (method === 'GET') {
      const result = await listChapters(root, id)
      return sendJson(res, 200, result)
    }
    const body = await readJson(req)
    const result = await createChapter(root, id, body)
    return sendJson(res, 200, result)
  }

  match = rest.match(/^\/api\/collections\/([^/]+)\/chapters\/([^/]+)$/)
  if (match) {
    const root = await activeRoot()
    const collectionId = decodeURIComponent(match[1])
    const chapterId = decodeURIComponent(match[2])
    if (method === 'GET') {
      const result = await getChapter(root, collectionId, chapterId)
      return sendJson(res, 200, result)
    }
    if (method === 'PUT' || method === 'POST') {
      const body = await readJson(req)
      const result = await saveChapter(root, collectionId, chapterId, body)
      return sendJson(res, 200, result)
    }
    if (method === 'PATCH') {
      const body = await readJson(req)
      const result = await patchChapter(root, collectionId, chapterId, body)
      return sendJson(res, 200, result)
    }
    if (method === 'DELETE') {
      const result = await deleteChapter(root, collectionId, chapterId)
      return sendJson(res, 200, result)
    }
  }

  match = rest.match(/^\/api\/collections\/([^/]+)\/canon\/([^/]+)$/)
  if (match && (method === 'GET' || method === 'PUT')) {
    const root = await activeRoot()
    const id = decodeURIComponent(match[1])
    const section = decodeURIComponent(match[2])
    if (method === 'GET') {
      const result = await readCanon(root, id, section)
      return sendJson(res, 200, result)
    }
    const body = await readJson(req)
    const result = await saveCanon(root, id, section, body)
    return sendJson(res, 200, result)
  }

  /* ---------- 作品封面 ---------- */

  match = rest.match(/^\/api\/collections\/([^/]+)\/cover$/)
  if (match) {
    const root = await activeRoot()
    const id = decodeURIComponent(match[1])
    if (method === 'POST' || method === 'PUT') {
      const body = await readJson(req, 12 * 1024 * 1024)
      const result = await saveCover(root, id, { data: body?.data, mime: body?.mime })
      return sendJson(res, 200, result)
    }
    if (method === 'DELETE') {
      const result = await clearCover(root, id)
      return sendJson(res, 200, result)
    }
  }

  match = rest.match(/^\/api\/collections\/([^/]+)\/cover\/file$/)
  if (match && method === 'GET') {
    const root = await activeRoot()
    const id = decodeURIComponent(match[1])
    const { collection, dir } = await findCollection(root, id)
    const file = await findCoverFile(dir, collection)
    if (!file) return notFound(res, false)
    const info = await stat(file).catch(() => null)
    if (!info?.isFile()) return notFound(res, false)
    res.writeHead(200, {
      'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'content-length': info.size,
      // 文件名固定为 cover.*，用更新时间做弱缓存校验。
      'cache-control': 'no-cache',
      etag: `"${info.size}-${Math.round(info.mtimeMs)}"`,
      'x-content-type-options': 'nosniff',
    })
    if (req.method === 'HEAD') return res.end()
    createReadStream(file).pipe(res)
    return undefined
  }

  if (rest === '/api/voices' && method === 'GET') {
    const root = await activeRoot()
    const result = await listVoices(root)
    return sendJson(res, 200, result)
  }

  if (rest === '/api/voices' && method === 'POST') {
    const root = await activeRoot()
    const body = await readJson(req)
    const profile = await createVoice(root, body)
    return sendJson(res, 200, { profile })
  }

  if (rest === '/api/voices/extract' && method === 'POST') {
    const root = await activeRoot()
    const body = await readJson(req)
    const samples = await collectVoiceSamples(ctx, root, body?.samples)
    const name = String(body?.name || '').trim() || '未命名语气'
    const analysis = await analyzeVoiceSamples(ctx, { ...samples, name })
    return sendJson(res, 200, {
      draft: {
        name,
        markdown: analysis.markdown,
        sourceCount: samples.texts.length,
        wordCount: samples.texts.join('').length,
      },
      engine: analysis.engine,
      model: analysis.model || '',
      note: analysis.note || '',
      warnings: samples.warnings,
    })
  }

  match = rest.match(/^\/api\/voices\/([^/]+)\/duplicate$/)
  if (match && method === 'POST') {
    const root = await activeRoot()
    const profile = await duplicateVoice(root, decodeURIComponent(match[1]))
    return sendJson(res, 200, { profile })
  }

  match = rest.match(/^\/api\/voices\/([^/]+)\/default$/)
  if (match && method === 'POST') {
    const root = await activeRoot()
    const profile = await setDefaultVoice(root, decodeURIComponent(match[1]))
    return sendJson(res, 200, { profile })
  }

  match = rest.match(/^\/api\/voices\/([^/]+)$/)
  if (match) {
    const root = await activeRoot()
    const id = decodeURIComponent(match[1])
    if (method === 'GET') {
      const result = await getVoice(root, id)
      return sendJson(res, 200, result)
    }
    if (method === 'PUT' || method === 'PATCH') {
      const body = await readJson(req)
      const profile = await saveVoice(root, id, body)
      return sendJson(res, 200, { profile })
    }
    if (method === 'DELETE') {
      const result = await deleteVoice(root, id)
      return sendJson(res, 200, result)
    }
  }

  if (rest === '/api/upload' && method === 'POST') {
    const body = await readJson(req, 14 * 1024 * 1024)
    const text = await extractUploadedFile(body?.name, body?.data)
    return sendJson(res, 200, { name: body?.name || '', text })
  }

  if (rest === '/api/ai/review' && method === 'POST') {
    const root = await activeRoot()
    const body = await readJson(req)
    const result = await reviewChapter(root, ctx, body)
    return sendJson(res, 200, result)
  }

  if (rest === '/api/ai/check' && method === 'POST') {
    const root = await activeRoot()
    const body = await readJson(req)
    const result = await reviewChapter(root, ctx, { ...body, command: body?.command || 'outline' })
    return sendJson(res, 200, result)
  }

  if (rest === '/api/ai/outline' && method === 'POST') {
    const root = await activeRoot()
    const body = await readJson(req)
    const result = await extractOutline(root, ctx, body)
    return sendJson(res, 200, result)
  }

  if (rest === '/api/ai/polish' && method === 'POST') {
    const root = await activeRoot()
    const body = await readJson(req)
    const result = await polishText(root, ctx, body)
    return sendJson(res, 200, result)
  }

  if (rest === '/api/ai/stream' && method === 'POST') {
    const root = await activeRoot()
    const body = await readJson(req)
    return await handleAiStream(req, res, ctx, root, body)
  }

  match = rest.match(/^\/api\/collections\/([^/]+)$/)
  if (match) {
    const root = await activeRoot()
    const id = decodeURIComponent(match[1])
    if (method === 'PATCH' || method === 'PUT') {
      const body = await readJson(req)
      let collection
      if (typeof body?.name === 'string' && body.name.trim()) {
        collection = await renameCollection(root, id, body.name)
      }
      collection = await updateCollection(root, id, body)
      return sendJson(res, 200, { collection })
    }
    if (method === 'DELETE') {
      const result = await deleteCollection(root, id)
      return sendJson(res, 200, result)
    }
  }

  return notFound(res, true)
}

async function serveStatic(req, res, rest) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    throw new AppError('METHOD_NOT_ALLOWED', '只接受 GET/HEAD', 405)
  }

  let rel
  try {
    rel = decodeURIComponent(rest)
  } catch {
    throw new AppError('BAD_PATH', '路径编码无效')
  }
  if (rel === '' || rel === '/') rel = '/index.html'
  if (rel.includes('\0')) throw new AppError('BAD_PATH', '路径无效')

  let file = path.resolve(WEB_ROOT, `.${rel}`)
  if (!isInside(WEB_ROOT, file)) throw new AppError('FORBIDDEN', '路径越界', 403)

  let info = await stat(file).catch(() => null)
  if (info?.isDirectory()) {
    file = path.join(file, 'index.html')
    info = await stat(file).catch(() => null)
  }
  if (!info && !path.extname(rel)) {
    file = path.join(WEB_ROOT, 'index.html')
    info = await stat(file).catch(() => null)
  }
  if (!info?.isFile()) return notFound(res, false)

  const ext = path.extname(file).toLowerCase()
  const immutable = ext !== '.html' && ext !== '.json'
  res.writeHead(200, {
    'content-type': MIME[ext] || 'application/octet-stream',
    'content-length': info.size,
    'cache-control': immutable ? 'public, max-age=3600' : 'no-cache',
    'x-content-type-options': 'nosniff',
  })
  if (req.method === 'HEAD') return res.end()
  createReadStream(file).pipe(res)
}

/**
 * 创建一个 HTTP handler。独立于 ctx，方便在 Node 里用临时目录做集成测试。
 */
export function createHandler(ctx) {
  return async function handler(req, res) {
    try {
      const url = new URL(req.url || '/', 'http://localhost')
      if (!url.pathname.startsWith(BASE)) return notFound(res, false)
      const rest = url.pathname.slice(BASE.length) || '/'
      if (rest === '/api' || rest.startsWith('/api/')) {
        return await handleApi(req, res, url, rest, ctx)
      }
      return await serveStatic(req, res, rest)
    } catch (error) {
      if (!(error instanceof AppError)) {
        console.error('[writing-desk] 请求失败', error)
      }
      sendError(res, error)
    }
  }
}
