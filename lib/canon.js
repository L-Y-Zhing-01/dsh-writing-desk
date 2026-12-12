import path from 'node:path'
import { CANON_DIR, findCollection, saveCollection } from './collections.js'
import { AppError } from './errors.js'
import { ensureDir, newId, nowIso, readJson, writeJson } from './fsjson.js'

export const CANON_SECTIONS = ['characters', 'world', 'foreshadow', 'names']

function sectionFile(dir, section) {
  return path.join(dir, CANON_DIR, `${section}.json`)
}

function emptySection(section) {
  return section === 'names'
    ? { schemaVersion: 1, favorites: [] }
    : { schemaVersion: 1, items: [] }
}

function normalizeItems(section, raw) {
  if (section === 'names') {
    const favorites = Array.isArray(raw?.favorites) ? raw.favorites : []
    return {
      schemaVersion: 1,
      favorites: favorites
        .filter((item) => item && typeof item === 'object')
        .map((item) => ({
          id: typeof item.id === 'string' && item.id ? item.id : newId('nm'),
          name: typeof item.name === 'string' ? item.name : '',
          note: typeof item.note === 'string' ? item.note : '',
          tags: Array.isArray(item.tags) ? item.tags.filter((tag) => typeof tag === 'string') : [],
          createdAt: typeof item.createdAt === 'string' ? item.createdAt : nowIso(),
        })),
    }
  }

  const items = Array.isArray(raw?.items) ? raw.items : []
  return {
    schemaVersion: 1,
    items: items
      .filter((item) => item && typeof item === 'object')
      .map((item) => ({
        ...item,
        id: typeof item.id === 'string' && item.id ? item.id : newId('item'),
        updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : nowIso(),
      })),
    // 侧栏拖动排序的结果：不能因为保存一条资料就被丢掉。
    groupOrder: Array.isArray(raw?.groupOrder)
      ? raw.groupOrder.filter((name) => typeof name === 'string' && name.trim())
      : [],
  }
}

export async function readCanon(root, collectionId, section) {
  if (!CANON_SECTIONS.includes(section)) throw new AppError('UNKNOWN_SECTION', '未知的资料分区', 404)
  const { collection, dir } = await findCollection(root, collectionId)
  await ensureDir(path.join(dir, CANON_DIR))
  const raw = await readJson(sectionFile(dir, section), emptySection(section))
  return { collection, section, data: normalizeItems(section, raw) }
}

export async function saveCanon(root, collectionId, section, payload) {
  if (!CANON_SECTIONS.includes(section)) throw new AppError('UNKNOWN_SECTION', '未知的资料分区', 404)
  const { collection, dir } = await findCollection(root, collectionId)
  const data = normalizeItems(section, payload)
  await ensureDir(path.join(dir, CANON_DIR))
  await writeJson(sectionFile(dir, section), data)
  collection.updatedAt = nowIso()
  await saveCollection(dir, collection)
  return { collection, section, data }
}