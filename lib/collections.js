import { existsSync } from 'node:fs'
import { readdir, rename as fsRename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { AppError } from './errors.js'
import { ensureDir, exists, newId, nowIso, readJson, readText, writeJson, writeText } from './fsjson.js'
import { sanitizeName } from './paths.js'

export const COLLECTION_FILE = 'collection.json'
export const OUTLINE_FILE = 'outline.md'
export const CHAPTERS_DIR = 'chapters'
export const CANON_DIR = 'canon'
export const STATS_FILE = 'stats.json'
export const VOICES_DIR = '_voices'
export const TRASH_DIR = '_trash'
export const COVER_DIR = 'cover'

/** 允许的封面图片类型 → 落盘扩展名。 */
export const COVER_TYPES = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
}

/** 封面尺寸上限，避免把巨大的原图塞进写作库。 */
export const MAX_COVER_BYTES = 8 * 1024 * 1024

export const DEFAULT_SKILLS = ['voice', 'outline']

export function defaultCollection(name, folder) {
  const stamp = nowIso()
  return {
    schemaVersion: 1,
    id: newId('col'),
    name,
    status: 'serial',
    genre: '',
    logline: '',
    targetWords: 0,
    voiceId: '',
    cover: '',
    enabledSkills: [...DEFAULT_SKILLS],
    createdAt: stamp,
    updatedAt: stamp,
    lastChapterId: '',
    lastChapterTitle: '',
    totalWords: 0,
    chapterCount: 0,
  }
}

export function normalizeCollection(raw, folder = '') {
  const source = raw && typeof raw === 'object' ? raw : {}
  const name = typeof source.name === 'string' && source.name.trim() ? source.name.trim() : folder || '未命名'
  return {
    schemaVersion: 1,
    id: typeof source.id === 'string' && source.id ? source.id : newId('col'),
    name,
    status: source.status === 'completed' ? 'completed' : 'serial',
    genre: typeof source.genre === 'string' ? source.genre : '',
    logline: typeof source.logline === 'string' ? source.logline : '',
    targetWords: Number.isFinite(Number(source.targetWords)) ? Math.max(0, Math.round(Number(source.targetWords))) : 0,
    voiceId: typeof source.voiceId === 'string' ? source.voiceId : '',
    // 封面文件名（相对 cover/ 目录）；空串表示用内置默认封面。
    cover: typeof source.cover === 'string' ? source.cover : '',
    enabledSkills: Array.isArray(source.enabledSkills)
      ? source.enabledSkills.filter((item) => typeof item === 'string')
      : [...DEFAULT_SKILLS],
    createdAt: typeof source.createdAt === 'string' && source.createdAt ? source.createdAt : nowIso(),
    updatedAt: typeof source.updatedAt === 'string' && source.updatedAt ? source.updatedAt : nowIso(),
    lastChapterId: typeof source.lastChapterId === 'string' ? source.lastChapterId : '',
    lastChapterTitle: typeof source.lastChapterTitle === 'string' ? source.lastChapterTitle : '',
    totalWords: Number.isFinite(Number(source.totalWords)) ? Math.max(0, Math.round(Number(source.totalWords))) : 0,
    chapterCount: Number.isFinite(Number(source.chapterCount)) ? Math.max(0, Math.round(Number(source.chapterCount))) : 0,
  }
}

function safeFolderName(name) {
  let folder = sanitizeName(name)
  if (folder.startsWith('_') || folder.startsWith('.')) folder = `作品-${folder.replace(/^[_.]+/, '')}`
  return folder || '未命名'
}

async function uniqueFolder(root, base) {
  let candidate = base
  let index = 2
  while (existsSync(path.join(root, candidate))) {
    candidate = `${base} (${index})`
    index += 1
  }
  return candidate
}

export function collectionDir(root, folder) {
  return path.join(root, folder)
}

export async function scanCollections(root) {
  if (!root || !existsSync(root)) return { collections: [], warnings: [] }
  let entries = []
  try {
    entries = await readdir(root, { withFileTypes: true })
  } catch (error) {
    throw new AppError('LIBRARY_UNREADABLE', `无法读取写作库：${error.message}`, 500)
  }

  const collections = []
  const warnings = []
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    if (entry.name.startsWith('.') || entry.name.startsWith('_')) continue
    const dir = path.join(root, entry.name)
    const file = path.join(dir, COLLECTION_FILE)
    if (!existsSync(file)) continue
    try {
      const raw = await readJson(file, null)
      if (!raw || typeof raw !== 'object') continue
      const collection = normalizeCollection(raw, entry.name)
      // 封面文件可能被手工删掉，按实际存在与否决定要不要返回 URL。
      const coverExists = collection.cover ? existsSync(path.join(dir, COVER_DIR, path.basename(collection.cover))) : false
      collections.push(
        coverExists
          ? collection
          : { ...collection, cover: '' },
      )
    } catch (error) {
      warnings.push({ folder: entry.name, message: error.message })
    }
  }

  collections.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
  return { collections, warnings }
}

export async function findCollection(root, id) {
  if (!id) throw new AppError('COLLECTION_NOT_FOUND', '没有指定作品集合', 404)
  const { collections } = await scanCollections(root)
  const collection = collections.find((item) => item.id === id)
  if (!collection) throw new AppError('COLLECTION_NOT_FOUND', '作品集合不存在或已被移动', 404)

  // 扫描结果不携带目录名，按 collection.json 的 id 再定位一次。
  const entries = await readdir(root, { withFileTypes: true })
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith('.') || entry.name.startsWith('_')) continue
    const dir = path.join(root, entry.name)
    const file = path.join(dir, COLLECTION_FILE)
    if (!existsSync(file)) continue
    try {
      const raw = await readJson(file, null)
      if (raw?.id === collection.id) return { collection, dir, folder: entry.name }
    } catch {
      /* scanCollections 已经报告过损坏，这里跳过 */
    }
  }
  throw new AppError('COLLECTION_NOT_FOUND', '作品集合不存在或已被移动', 404)
}

export async function createCollection(root, input = {}) {
  const name = String(input.name ?? '').trim()
  if (!name) throw new AppError('NAME_REQUIRED', '请给作品集合起一个名字')
  if (name.length > 60) throw new AppError('NAME_TOO_LONG', '作品名称最多 60 个字符')

  await ensureDir(root)
  const folder = await uniqueFolder(root, safeFolderName(name))
  const dir = path.join(root, folder)
  const collection = defaultCollection(name, folder)

  if (typeof input.genre === 'string') collection.genre = input.genre.trim().slice(0, 40)
  if (Number.isFinite(Number(input.targetWords))) collection.targetWords = Math.max(0, Math.round(Number(input.targetWords)))

  await ensureDir(path.join(dir, CHAPTERS_DIR))
  await ensureDir(path.join(dir, CANON_DIR))
  await writeJson(path.join(dir, COLLECTION_FILE), collection)
  await writeText(path.join(dir, OUTLINE_FILE), '')
  await writeJson(path.join(dir, CHAPTERS_DIR, 'index.json'), { schemaVersion: 1, chapters: [] })
  await writeJson(path.join(dir, CANON_DIR, 'characters.json'), { schemaVersion: 1, items: [] })
  await writeJson(path.join(dir, CANON_DIR, 'world.json'), { schemaVersion: 1, items: [] })
  await writeJson(path.join(dir, CANON_DIR, 'foreshadow.json'), { schemaVersion: 1, items: [] })
  await writeJson(path.join(dir, CANON_DIR, 'names.json'), { schemaVersion: 1, favorites: [] })
  await writeJson(path.join(dir, STATS_FILE), { schemaVersion: 1, days: {}, total: 0, updatedAt: nowIso() })

  return { collection, folder, dir }
}

export async function saveCollection(dir, collection) {
  collection.updatedAt = collection.updatedAt || nowIso()
  await writeJson(path.join(dir, COLLECTION_FILE), collection)
  return collection
}

export async function touchCollection(root, id, patch = {}) {
  const { collection, dir } = await findCollection(root, id)
  const next = normalizeCollection({ ...collection, ...patch, updatedAt: nowIso() })
  await saveCollection(dir, next)
  return next
}

export async function renameCollection(root, id, nextName) {
  const name = String(nextName ?? '').trim()
  if (!name) throw new AppError('NAME_REQUIRED', '请给作品集合起一个名字')
  if (name.length > 60) throw new AppError('NAME_TOO_LONG', '作品名称最多 60 个字符')

  const { collection, dir, folder } = await findCollection(root, id)
  if (name === collection.name) return collection

  const base = safeFolderName(name)
  const targetFolder = base === folder ? folder : base
  const targetDir = path.join(root, targetFolder)
  if (targetFolder !== folder && existsSync(targetDir)) {
    throw new AppError('NAME_TAKEN', '同名文件夹已存在，请换一个名字')
  }

  if (targetFolder !== folder) {
    await fsRename(dir, targetDir)
  }

  const next = normalizeCollection({ ...collection, name, updatedAt: nowIso() })
  try {
    await saveCollection(targetDir, next)
  } catch (error) {
    if (targetFolder !== folder) {
      await fsRename(targetDir, dir).catch(() => {})
    }
    throw error
  }
  return next
}

export async function updateCollection(root, id, patch = {}) {
  const { collection, dir } = await findCollection(root, id)
  const allowed = {}
  for (const key of ['status', 'genre', 'logline', 'targetWords', 'voiceId', 'enabledSkills', 'lastChapterId', 'lastChapterTitle', 'totalWords', 'chapterCount']) {
    if (patch[key] !== undefined) allowed[key] = patch[key]
  }
  if (allowed.status && allowed.status !== 'serial' && allowed.status !== 'completed') delete allowed.status
  if (allowed.enabledSkills && !Array.isArray(allowed.enabledSkills)) delete allowed.enabledSkills
  const next = normalizeCollection({ ...collection, ...allowed, updatedAt: nowIso() })
  await saveCollection(dir, next)
  return next
}

export async function deleteCollection(root, id) {
  const { collection, dir, folder } = await findCollection(root, id)
  const trashRoot = path.join(root, TRASH_DIR)
  await ensureDir(trashRoot)
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  let target = path.join(trashRoot, `${folder}-${stamp}`)
  let index = 2
  while (existsSync(target)) {
    target = path.join(trashRoot, `${folder}-${stamp}-${index}`)
    index += 1
  }
  await fsRename(dir, target)
  return { ok: true, id: collection.id, trash: target }
}

export async function readOutline(root, id) {
  const { dir } = await findCollection(root, id)
  return readText(path.join(dir, OUTLINE_FILE), '')
}

export async function saveOutline(root, id, text) {
  const { collection, dir } = await findCollection(root, id)
  await writeText(path.join(dir, OUTLINE_FILE), text ?? '')
  collection.updatedAt = nowIso()
  await saveCollection(dir, collection)
  return { outline: String(text ?? ''), updatedAt: collection.updatedAt }
}

function coverDir(dir) {
  return path.join(dir, COVER_DIR)
}

/** 找出集合当前实际存在的封面文件路径；没有则返回 null。 */
export async function findCoverFile(dir, collection) {
  if (!collection?.cover) return null
  const file = path.join(coverDir(dir), path.basename(collection.cover))
  return existsSync(file) ? file : null
}

/**
 * 保存封面图片。data 是 base64（可带 data: 前缀），
 * 成功后清掉旧封面并返回新的 collection。
 */
export async function saveCover(root, id, { data, mime }) {
  const { collection, dir } = await findCollection(root, id)
  const type = String(mime || '').toLowerCase()
  const ext = COVER_TYPES[type]
  if (!ext) throw new AppError('COVER_TYPE', '封面只支持 PNG / JPEG / WebP / GIF')

  const raw = String(data || '')
  const payload = raw.includes(',') ? raw.slice(raw.indexOf(',') + 1) : raw
  let buffer
  try {
    buffer = Buffer.from(payload, 'base64')
  } catch {
    throw new AppError('COVER_INVALID', '封面数据无法解析')
  }
  if (!buffer.length) throw new AppError('COVER_EMPTY', '封面文件是空的')
  if (buffer.length > MAX_COVER_BYTES) {
    throw new AppError('COVER_TOO_LARGE', `封面不能超过 ${Math.round(MAX_COVER_BYTES / 1024 / 1024)}MB`, 413)
  }

  await ensureDir(coverDir(dir))
  const name = `cover${ext}`
  const target = path.join(coverDir(dir), name)
  // 换扩展名时把旧文件一起清掉，避免残留多个 cover.*。
  for (const other of Object.values(COVER_TYPES)) {
    if (other === ext) continue
    await rm(path.join(coverDir(dir), `cover${other}`), { force: true }).catch(() => {})
  }
  await writeFile(target, buffer)

  const next = normalizeCollection({ ...collection, cover: name, updatedAt: nowIso() })
  await saveCollection(dir, next)
  return { collection: next }
}

/** 清空封面，回落到内置默认封面。 */
export async function clearCover(root, id) {
  const { collection, dir } = await findCollection(root, id)
  for (const ext of Object.values(COVER_TYPES)) {
    await rm(path.join(coverDir(dir), `cover${ext}`), { force: true }).catch(() => {})
  }
  const next = normalizeCollection({ ...collection, cover: '', updatedAt: nowIso() })
  await saveCollection(dir, next)
  return { collection: next }
}