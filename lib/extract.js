import path from 'node:path'
import { findCollection } from './collections.js'
import { readChapterFiles, readChapterIndex } from './chapters.js'
import { AppError } from './errors.js'
import { loadMammoth } from './optional-deps.js'

const MAX_SAMPLE_CHARS = 120_000
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024

function decodeEntities(text) {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
}

export function stripHtml(html) {
  return decodeEntities(
    String(html || '')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<\/(p|div|section|article|h[1-6]|li|blockquote|tr)>/gi, '\n\n')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim(),
  )
}

function assertHttpUrl(value) {
  let url
  try {
    url = new URL(String(value || ''))
  } catch {
    throw new AppError('INVALID_URL', '链接格式不正确')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new AppError('INVALID_URL', '只支持 http/https 链接')
  }
  const host = url.hostname.toLowerCase()
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host.endsWith('.localhost') ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    /^169\.254\./.test(host)
  ) {
    throw new AppError('BLOCKED_URL', '不允许抓取本机或内网地址')
  }
  return url
}

export async function fetchUrlText(ctx, value) {
  const url = assertHttpUrl(value)
  const web = typeof ctx?.get === 'function' ? ctx.get('web') : undefined
  if (!web || typeof web.fetch !== 'function') {
    throw new AppError('WEB_FETCH_UNAVAILABLE', '当前环境没有可用的网页抓取服务', 501)
  }
  const page = await web.fetch({ url: url.toString() })
  // DSH 的 WebFetchResult.body 是 { kind: 'html' | 'text', content }。
  // 这里同时兼容只返回字符串的旧结构，避免上游改形状后整条路径失效。
  const body = page?.body
  const text =
    typeof body === 'string'
      ? body
      : typeof body?.content === 'string'
        ? body.content
        : typeof page?.content === 'string'
          ? page.content
          : ''
  if (!text.trim()) {
    const status = page?.statusCode
    throw new AppError('EMPTY_PAGE', status && status >= 400 ? `这一页返回 ${status}，没有可提取的正文` : '这一页没有可提取的正文')
  }
  const normalized = body?.kind === 'html' ? stripHtml(text) : String(text)
  return normalized.slice(0, MAX_SAMPLE_CHARS)
}

export async function extractChapterText(root, collectionId, chapterIds) {
  const { dir } = await findCollection(root, collectionId)
  const ids = Array.isArray(chapterIds) ? chapterIds.filter((id) => typeof id === 'string' && id) : []
  if (ids.length === 0) throw new AppError('NO_CHAPTERS', '请至少选择一章')
  const index = await readChapterIndex(dir)
  const known = new Set(index.chapters.map((item) => item.id))
  const parts = []
  for (const id of ids) {
    if (!known.has(id)) continue
    const { content } = await readChapterFiles(dir, index, id)
    if (content.trim()) parts.push(content.trim())
  }
  if (parts.length === 0) throw new AppError('EMPTY_CHAPTERS', '选中的章节还没有正文')
  return parts.join('\n\n---\n\n').slice(0, MAX_SAMPLE_CHARS)
}

export async function extractUploadedFile(name, base64) {
  const buffer = Buffer.from(String(base64 || ''), 'base64')
  if (buffer.length === 0) throw new AppError('EMPTY_FILE', '文件内容为空')
  if (buffer.length > MAX_UPLOAD_BYTES) throw new AppError('FILE_TOO_LARGE', '文件不能超过 10MB', 413)

  const ext = path.extname(String(name || '')).toLowerCase()
  if (ext === '.docx') {
    const mammoth = await loadMammoth()
    if (!mammoth) {
      throw new AppError(
        'DOCX_UNSUPPORTED',
        '当前安装缺少 mammoth 依赖，暂时无法解析 DOCX；请改用 .txt / .md。',
        501,
      )
    }
    try {
      const result = await mammoth.extractRawText({ buffer })
      const text = String(result.value || '').trim()
      if (!text) throw new AppError('EMPTY_FILE', '这个 DOCX 没有可提取的文字')
      return text.slice(0, MAX_SAMPLE_CHARS)
    } catch (error) {
      if (error instanceof AppError) throw error
      throw new AppError('DOCX_FAILED', `DOCX 解析失败：${error.message}`, 400)
    }
  }
  if (ext === '.txt' || ext === '.md' || ext === '.markdown' || ext === '') {
    const text = buffer.toString('utf8').replace(/^\uFEFF/, '').trim()
    if (!text) throw new AppError('EMPTY_FILE', '文件内容为空')
    return text.slice(0, MAX_SAMPLE_CHARS)
  }
  throw new AppError('UNSUPPORTED_FILE', '目前支持 .txt / .md / .docx')
}

export async function collectVoiceSamples(ctx, root, samples) {
  if (!Array.isArray(samples) || samples.length === 0) {
    throw new AppError('NO_SAMPLES', '请至少提供一个样本')
  }
  const texts = []
  const labels = []
  const warnings = []

  for (const sample of samples.slice(0, 8)) {
    if (!sample || typeof sample !== 'object') continue
    try {
      if (sample.kind === 'text') {
        const text = String(sample.text || '').trim()
        if (text) {
          texts.push(text.slice(0, MAX_SAMPLE_CHARS))
          labels.push(sample.label || '粘贴文本')
        }
      } else if (sample.kind === 'url') {
        const text = await fetchUrlText(ctx, sample.url)
        texts.push(text)
        labels.push(sample.label || `链接：${sample.url}`)
      } else if (sample.kind === 'chapters') {
        const text = await extractChapterText(root, sample.collectionId, sample.chapterIds)
        texts.push(text)
        labels.push(sample.label || '写作台章节')
      } else if (sample.kind === 'file') {
        const text = await extractUploadedFile(sample.name, sample.data)
        texts.push(text)
        labels.push(sample.label || sample.name || '上传文档')
      }
    } catch (error) {
      warnings.push(error.message || String(error))
    }
  }

  if (texts.length === 0) {
    throw new AppError('NO_VALID_SAMPLES', warnings[0] || '没有可用的样本')
  }
  return { texts, labels, warnings }
}