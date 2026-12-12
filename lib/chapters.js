import { access, rename, rm, unlink } from 'node:fs/promises'
import path from 'node:path'
import { saveCollection, findCollection, CHAPTERS_DIR, STATS_FILE } from './collections.js'
import { AppError } from './errors.js'
import { ensureDir, newId, nowIso, readJson, readText, writeJson, writeText } from './fsjson.js'
import { enqueue } from './queue.js'
import { readSettings } from './settings.js'
import { addDailyWords, readCollectionStats, writeCollectionStats } from './stats.js'
import { stripEmptyLines } from './text.js'
import { countWords } from './wordcount.js'

const INDEX_FILE = 'index.json'
const TITLE_LIMIT = 40

function normalizeMeta(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !raw.id) return null
  return {
    id: raw.id,
    title: typeof raw.title === 'string' && raw.title.trim() ? raw.title : '未命名',
    status: raw.status === 'revise' || raw.status === 'done' ? raw.status : 'draft',
    words: Math.max(0, Math.round(Number(raw.words) || 0)),
    updatedAt: typeof raw.updatedAt === 'string' && raw.updatedAt ? raw.updatedAt : nowIso(),
  }
}

function indexFile(dir) {
  return path.join(dir, CHAPTERS_DIR, INDEX_FILE)
}

function padNumber(value) {
  return String(value).padStart(2, '0')
}

/** 去掉文件名里不能用的字符，并限制长度。 */
export function safeChapterTitle(raw) {
  const text = String(raw ?? '')
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s.]+|[\s.]+$/g, '')
  const clipped = [...text].slice(0, TITLE_LIMIT).join('').trim()
  return clipped || '未命名'
}

/** 磁盘上的文件名（不含扩展名）：01 雨夜 */
export function chapterFileBase(position, title) {
  return `${padNumber(position + 1)} ${safeChapterTitle(title)}`
}

export function chapterPaths(dir, position, chapter) {
  const base = chapterFileBase(position, chapter.title)
  return {
    base,
    main: path.join(dir, CHAPTERS_DIR, `${base}.md`),
    outline: path.join(dir, CHAPTERS_DIR, `${base}.outline.md`),
  }
}

export function legacyChapterFile(dir, chapterId) {
  return path.join(dir, CHAPTERS_DIR, `${chapterId}.md`)
}

export function legacyChapterOutlineFile(dir, chapterId) {
  return path.join(dir, CHAPTERS_DIR, `${chapterId}.outline.md`)
}

async function fileExists(file) {
  try {
    await access(file)
    return true
  } catch {
    return false
  }
}

/** 老版本按 id 命名的文件迁移成按「章号 标题」命名。 */
async function ensureChapterFilesAt(dir, position, chapter) {
  const paths = chapterPaths(dir, position, chapter)
  if (!(await fileExists(paths.main))) {
    const legacy = legacyChapterFile(dir, chapter.id)
    if (await fileExists(legacy)) await rename(legacy, paths.main)
    else await writeText(paths.main, '')
  }
  if (!(await fileExists(paths.outline))) {
    const legacy = legacyChapterOutlineFile(dir, chapter.id)
    if (await fileExists(legacy)) await rename(legacy, paths.outline)
    else await writeText(paths.outline, '')
  }
  return paths
}

async function syncChapterFiles(dir, index) {
  await ensureDir(path.join(dir, CHAPTERS_DIR))
  for (let position = 0; position < index.chapters.length; position += 1) {
    await ensureChapterFilesAt(dir, position, index.chapters[position])
  }
}

/** 对比前后两版章节顺序/标题，算出需要改名的文件。 */
function computeFileMoves(previousChapters, nextChapters) {
  const previous = new Map(
    previousChapters.map((item, position) => [item.id, chapterFileBase(position, item.title)]),
  )
  const moves = []
  nextChapters.forEach((item, position) => {
    const from = previous.get(item.id)
    const to = chapterFileBase(position, item.title)
    if (from && from !== to) moves.push({ from, to })
  })
  return moves
}

/**
 * 批量改名。先统一挪到临时名，再挪到目标名，避免 a→b、b→a 这类环状冲突。
 */
async function moveChapterFiles(dir, moves) {
  if (!moves.length) return
  const staged = []
  let sequence = 0
  const stamp = `${process.pid}-${Date.now()}`
  for (const move of moves) {
    if (!move.from || move.from === move.to) continue
    for (const suffix of ['', '.outline']) {
      const from = path.join(dir, CHAPTERS_DIR, `${move.from}${suffix}.md`)
      const temp = path.join(dir, CHAPTERS_DIR, `.wd-move-${stamp}-${sequence}${suffix}.md`)
      sequence += 1
      try {
        await rename(from, temp)
        staged.push({ temp, to: path.join(dir, CHAPTERS_DIR, `${move.to}${suffix}.md`) })
      } catch (error) {
        if (error?.code !== 'ENOENT') throw error
      }
    }
  }
  for (const item of staged) {
    await rm(item.to, { force: true })
    await rename(item.temp, item.to)
  }
}

function invertMoves(moves) {
  return moves.map((move) => ({ from: move.to, to: move.from }))
}

async function commitFileMoves(dir, index, moves) {
  await moveChapterFiles(dir, moves)
  await writeIndexWithRollback(dir, index, moves)
}

async function writeIndexWithRollback(dir, index, moves) {
  try {
    await writeChapterIndex(dir, index)
  } catch (error) {
    if (moves.length) await moveChapterFiles(dir, invertMoves(moves)).catch(() => {})
    throw error
  }
}

export async function readChapterIndex(dir) {
  const raw = await readJson(indexFile(dir), { schemaVersion: 1, chapters: [] })
  const chapters = Array.isArray(raw?.chapters) ? raw.chapters.map(normalizeMeta).filter(Boolean) : []
  return { schemaVersion: 1, chapters }
}

async function writeChapterIndex(dir, index) {
  await ensureDir(path.join(dir, CHAPTERS_DIR))
  await writeJson(indexFile(dir), { schemaVersion: 1, chapters: index.chapters })
}

function totalOf(index) {
  return index.chapters.reduce((sum, item) => sum + (item.words || 0), 0)
}

async function syncCollectionState(dir, collection, index, last = {}) {
  collection.totalWords = totalOf(index)
  collection.chapterCount = index.chapters.length
  if (last.lastChapterId !== undefined) collection.lastChapterId = last.lastChapterId
  if (last.lastChapterTitle !== undefined) collection.lastChapterTitle = last.lastChapterTitle
  if (last.lastChapterId === undefined && collection.lastChapterId) {
    const existing = index.chapters.find((item) => item.id === collection.lastChapterId)
    if (existing) collection.lastChapterTitle = existing.title
  }
  collection.updatedAt = nowIso()
  await saveCollection(dir, collection)
}

async function syncStatsTotal(dir, total) {
  const stats = await readCollectionStats(dir)
  stats.total = total
  await writeCollectionStats(dir, stats)
}

async function listChaptersUnlocked(root, collectionId) {
  const { collection, dir } = await findCollection(root, collectionId)
  const index = await readChapterIndex(dir)
  await syncChapterFiles(dir, index)
  return { collection, chapters: index.chapters }
}

async function createChapterUnlocked(root, collectionId, input = {}) {
  const { collection, dir } = await findCollection(root, collectionId)
  const index = await readChapterIndex(dir)
  const previousChapters = index.chapters.map((item) => ({ ...item }))
  const chapter = {
    id: newId('ch'),
    title: String(input.title ?? '').trim() || '未命名',
    status: 'draft',
    words: 0,
    updatedAt: nowIso(),
  }

  let insertAt = index.chapters.length
  if (typeof input.afterId === 'string' && input.afterId) {
    const at = index.chapters.findIndex((item) => item.id === input.afterId)
    if (at >= 0) insertAt = at + 1
  }
  index.chapters.splice(insertAt, 0, chapter)

  const moves = computeFileMoves(previousChapters, index.chapters)
  await ensureDir(path.join(dir, CHAPTERS_DIR))
  await moveChapterFiles(dir, moves)
  const paths = chapterPaths(dir, insertAt, chapter)
  await writeText(paths.main, '')
  await writeText(paths.outline, '')
  try {
    await writeIndexWithRollback(dir, index, moves)
  } catch (error) {
    await unlink(paths.main).catch(() => {})
    await unlink(paths.outline).catch(() => {})
    throw error
  }
  await syncCollectionState(dir, collection, index, {
    lastChapterId: chapter.id,
    lastChapterTitle: chapter.title,
  })
  await syncStatsTotal(dir, collection.totalWords)

  return { chapter, collection, chapters: index.chapters }
}

async function getChapterUnlocked(root, collectionId, chapterId) {
  const { collection, dir } = await findCollection(root, collectionId)
  const index = await readChapterIndex(dir)
  const { meta, content, outline } = await readChapterFiles(dir, index, chapterId)
  return { chapter: { ...meta, content, outline }, collection }
}

/** 读取某一章的正文与章纲；顺带把老版本按 id 命名的文件迁移成新命名。 */
export async function readChapterFiles(dir, index, chapterId) {
  const position = index.chapters.findIndex((item) => item.id === chapterId)
  if (position < 0) throw new AppError('CHAPTER_NOT_FOUND', '章节不存在', 404)
  const meta = index.chapters[position]
  const paths = await ensureChapterFilesAt(dir, position, meta)
  return {
    position,
    meta,
    content: await readText(paths.main, ''),
    outline: await readText(paths.outline, ''),
  }
}

export function saveChapter(root, collectionId, chapterId, input = {}) {
  // 同一集合的章节文件操作串行执行，避免并发改名/写索引互相覆盖。
  return enqueue(`${collectionId}/chapters`, async () => {
    const { collection, dir } = await findCollection(root, collectionId)
    const index = await readChapterIndex(dir)
    const position = index.chapters.findIndex((item) => item.id === chapterId)
    const meta = index.chapters[position]
    if (!meta) throw new AppError('CHAPTER_NOT_FOUND', '章节不存在', 404)

    if (input.baseUpdatedAt && meta.updatedAt !== input.baseUpdatedAt) {
      throw new AppError('CONFLICT', '这一章在别处被修改过，请先重新加载', 409)
    }

    const previousChapters = index.chapters.map((item) => ({ ...item }))
    const before = await ensureChapterFilesAt(dir, position, meta)

    const settings = await readSettings()
    const oldWords = meta.words || 0
    // 正文保存时删除空行：一段一行，空行与纯空白行不落盘。
    const content = stripEmptyLines(
      input.content !== undefined ? String(input.content) : await readText(before.main, ''),
    )
    const outline = input.outline !== undefined ? String(input.outline) : await readText(before.outline, '')
    const words = countWords(content, { countPunctuation: settings.writing.countPunctuation })
    const title = String(input.title ?? meta.title ?? '').trim() || '未命名'

    meta.title = title
    meta.words = words
    meta.updatedAt = nowIso()
    if (input.status === 'draft' || input.status === 'revise' || input.status === 'done') meta.status = input.status

    const moves = computeFileMoves(previousChapters, index.chapters)
    await moveChapterFiles(dir, moves)
    const paths = chapterPaths(dir, position, meta)

    await writeText(paths.main, content)
    await writeText(paths.outline, outline)
    await unlink(legacyChapterFile(dir, chapterId)).catch(() => {})
    await unlink(legacyChapterOutlineFile(dir, chapterId)).catch(() => {})
    await writeIndexWithRollback(dir, index, moves)
    await syncCollectionState(dir, collection, index, {
      lastChapterId: chapterId,
      lastChapterTitle: title,
    })
    await syncStatsTotal(dir, collection.totalWords)

    const delta = Math.max(0, words - oldWords)
    if (delta > 0) {
      await addDailyWords(root, dir, collectionId, delta, settings.writing.dayStartHour)
    }

    return {
      chapter: { ...meta, content, outline },
      collection,
      dailyDelta: delta,
    }
  })
}

async function patchChapterUnlocked(root, collectionId, chapterId, input = {}) {
  const { collection, dir } = await findCollection(root, collectionId)
  const index = await readChapterIndex(dir)
  const meta = index.chapters.find((item) => item.id === chapterId)
  if (!meta) throw new AppError('CHAPTER_NOT_FOUND', '章节不存在', 404)

  const previousChapters = index.chapters.map((item) => ({ ...item }))
  if (typeof input.title === 'string') meta.title = input.title.trim() || '未命名'
  if (input.status === 'draft' || input.status === 'revise' || input.status === 'done') meta.status = input.status
  meta.updatedAt = nowIso()

  const moves = computeFileMoves(previousChapters, index.chapters)
  await commitFileMoves(dir, index, moves)
  await syncCollectionState(dir, collection, index, {
    lastChapterId: chapterId,
    lastChapterTitle: meta.title,
  })
  return { chapter: meta, collection }
}

async function deleteChapterUnlocked(root, collectionId, chapterId) {
  const { collection, dir } = await findCollection(root, collectionId)
  const index = await readChapterIndex(dir)
  const position = index.chapters.findIndex((item) => item.id === chapterId)
  if (position < 0) throw new AppError('CHAPTER_NOT_FOUND', '章节不存在', 404)

  const previousChapters = index.chapters.map((item) => ({ ...item }))
  const removed = index.chapters[position]
  const removedPaths = chapterPaths(dir, position, removed)

  // 先把要删的文件挪到临时名，空出位置给后续章节改名；写盘成功后再真正删除。
  const stamp = `${process.pid}-${Date.now()}`
  const trashMain = path.join(dir, CHAPTERS_DIR, `.wd-del-${stamp}.md`)
  const trashOutline = path.join(dir, CHAPTERS_DIR, `.wd-del-${stamp}.outline.md`)
  await rename(removedPaths.main, trashMain).catch(() => {})
  await rename(removedPaths.outline, trashOutline).catch(() => {})

  index.chapters.splice(position, 1)
  const moves = computeFileMoves(previousChapters, index.chapters)

  try {
    await moveChapterFiles(dir, moves)
    await writeChapterIndex(dir, index)
  } catch (error) {
    await moveChapterFiles(dir, invertMoves(moves)).catch(() => {})
    await rename(trashMain, removedPaths.main).catch(() => {})
    await rename(trashOutline, removedPaths.outline).catch(() => {})
    throw error
  }

  await rm(trashMain, { force: true })
  await rm(trashOutline, { force: true })
  await unlink(legacyChapterFile(dir, chapterId)).catch(() => {})
  await unlink(legacyChapterOutlineFile(dir, chapterId)).catch(() => {})

  const last = index.chapters[index.chapters.length - 1]
  await syncCollectionState(dir, collection, index, {
    lastChapterId: last ? last.id : '',
    lastChapterTitle: last ? last.title : '',
  })
  await syncStatsTotal(dir, collection.totalWords)

  return { ok: true, chapters: index.chapters, collection }
}

async function reorderChaptersUnlocked(root, collectionId, order) {
  const { collection, dir } = await findCollection(root, collectionId)
  const index = await readChapterIndex(dir)
  if (!Array.isArray(order)) throw new AppError('INVALID_ORDER', '章节顺序格式不正确')

  const byId = new Map(index.chapters.map((item) => [item.id, item]))
  if (order.length !== index.chapters.length) throw new AppError('INVALID_ORDER', '章节顺序必须包含全部章节')
  const next = []
  for (const id of order) {
    const item = byId.get(id)
    if (!item) throw new AppError('INVALID_ORDER', '章节顺序包含未知章节')
    next.push(item)
  }

  const previousChapters = index.chapters.map((item) => ({ ...item }))
  index.chapters = next
  const moves = computeFileMoves(previousChapters, index.chapters)
  await commitFileMoves(dir, index, moves)
  await syncCollectionState(dir, collection, index)
  return { chapters: index.chapters, collection }
}

export { INDEX_FILE, STATS_FILE }

/* 所有会动章节文件的操作共用同一个集合锁。 */
function withChapterLock(collectionId, task) {
  return enqueue(`${collectionId}/chapters`, task)
}

export function listChapters(root, collectionId) {
  return withChapterLock(collectionId, () => listChaptersUnlocked(root, collectionId))
}

export function createChapter(root, collectionId, input = {}) {
  return withChapterLock(collectionId, () => createChapterUnlocked(root, collectionId, input))
}

export function getChapter(root, collectionId, chapterId) {
  return withChapterLock(collectionId, () => getChapterUnlocked(root, collectionId, chapterId))
}

export function patchChapter(root, collectionId, chapterId, input = {}) {
  return withChapterLock(collectionId, () => patchChapterUnlocked(root, collectionId, chapterId, input))
}

export function deleteChapter(root, collectionId, chapterId) {
  return withChapterLock(collectionId, () => deleteChapterUnlocked(root, collectionId, chapterId))
}

export function reorderChapters(root, collectionId, order) {
  return withChapterLock(collectionId, () => reorderChaptersUnlocked(root, collectionId, order))
}