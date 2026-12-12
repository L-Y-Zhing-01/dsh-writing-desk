import path from 'node:path'
import { rename } from 'node:fs/promises'
import { ensureDir, exists, newId, nowIso, readJson, readText, writeJson, writeText } from './fsjson.js'
import { AppError } from './errors.js'
import { VOICES_DIR } from './collections.js'
import { countWords } from './wordcount.js'

const INDEX_FILE = 'index.json'
const TRASH_DIR = '.trash'

function voiceDir(root) {
  return path.join(root, VOICES_DIR)
}

function indexFile(root) {
  return path.join(voiceDir(root), INDEX_FILE)
}

function voiceFile(root, id) {
  return path.join(voiceDir(root), `${id}.md`)
}

function normalizeProfile(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !raw.id) return null
  return {
    id: raw.id,
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : '未命名语气',
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : nowIso(),
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : nowIso(),
    sourceCount: Math.max(0, Math.round(Number(raw.sourceCount) || 0)),
    wordCount: Math.max(0, Math.round(Number(raw.wordCount) || 0)),
    summary: typeof raw.summary === 'string' ? raw.summary : '',
    isDefault: raw.isDefault === true,
  }
}

export async function readVoiceIndex(root) {
  const raw = await readJson(indexFile(root), { schemaVersion: 1, profiles: [] })
  const profiles = Array.isArray(raw?.profiles) ? raw.profiles.map(normalizeProfile).filter(Boolean) : []
  let sawDefault = false
  for (const profile of profiles) {
    if (profile.isDefault && !sawDefault) sawDefault = true
    else profile.isDefault = false
  }
  profiles.sort((a, b) => {
    if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1
    return String(b.updatedAt).localeCompare(String(a.updatedAt))
  })
  return { schemaVersion: 1, profiles }
}

async function writeIndex(root, index) {
  await ensureDir(voiceDir(root))
  await writeJson(indexFile(root), { schemaVersion: 1, profiles: index.profiles })
}

function summaryOf(markdown) {
  const text = String(markdown || '')
    .replace(/^#{1,6}.*$/gm, '')
    .replace(/^更新[:：].*$/gm, '')
    .replace(/\s+/g, ' ')
    .trim()
  return text.slice(0, 120)
}

export async function listVoices(root) {
  if (!root || !exists(voiceDir(root))) return { profiles: [], default: null }
  const index = await readVoiceIndex(root)
  return { profiles: index.profiles, default: index.profiles.find((item) => item.isDefault) || null }
}

export async function getVoice(root, id) {
  const index = await readVoiceIndex(root)
  const profile = index.profiles.find((item) => item.id === id)
  if (!profile) throw new AppError('VOICE_NOT_FOUND', '语气档案不存在', 404)
  const markdown = await readText(voiceFile(root, id), '')
  return { profile, markdown }
}

export async function createVoice(root, input = {}) {
  const name = String(input.name || '').trim() || '未命名语气'
  const markdown = String(input.markdown || '')
  const id = newId('v')
  await ensureDir(voiceDir(root))
  const stamp = nowIso()
  const profile = {
    id,
    name,
    createdAt: stamp,
    updatedAt: stamp,
    sourceCount: Math.max(0, Math.round(Number(input.sourceCount) || 0)),
    wordCount: countWords(markdown),
    summary: summaryOf(markdown),
    isDefault: false,
  }
  const index = await readVoiceIndex(root)
  if (index.profiles.length === 0 || input.isDefault === true) {
    for (const item of index.profiles) item.isDefault = false
    profile.isDefault = true
  }
  index.profiles.push(profile)
  await writeText(voiceFile(root, id), markdown)
  await writeIndex(root, index)
  return profile
}

export async function saveVoice(root, id, input = {}) {
  const index = await readVoiceIndex(root)
  const profile = index.profiles.find((item) => item.id === id)
  if (!profile) throw new AppError('VOICE_NOT_FOUND', '语气档案不存在', 404)

  if (typeof input.name === 'string' && input.name.trim()) profile.name = input.name.trim()
  if (typeof input.markdown === 'string') {
    await writeText(voiceFile(root, id), input.markdown)
    profile.wordCount = countWords(input.markdown)
    profile.summary = summaryOf(input.markdown)
  }
  if (Number.isFinite(Number(input.sourceCount))) profile.sourceCount = Math.max(0, Math.round(Number(input.sourceCount)))
  profile.updatedAt = nowIso()

  if (input.isDefault === true) {
    for (const item of index.profiles) item.isDefault = item.id === id
  }
  await writeIndex(root, index)
  return profile
}

export async function duplicateVoice(root, id) {
  const { profile, markdown } = await getVoice(root, id)
  return createVoice(root, {
    name: `${profile.name} 副本`,
    markdown,
    sourceCount: profile.sourceCount,
  })
}

export async function deleteVoice(root, id) {
  const index = await readVoiceIndex(root)
  const at = index.profiles.findIndex((item) => item.id === id)
  if (at < 0) throw new AppError('VOICE_NOT_FOUND', '语气档案不存在', 404)

  const wasDefault = index.profiles[at].isDefault
  index.profiles.splice(at, 1)
  if (wasDefault && index.profiles.length > 0) index.profiles[0].isDefault = true

  const trash = path.join(voiceDir(root), TRASH_DIR)
  await ensureDir(trash)
  const source = voiceFile(root, id)
  if (exists(source)) {
    await rename(source, path.join(trash, `${id}-${Date.now()}.md`)).catch(() => {})
  }
  await writeIndex(root, index)
  return { ok: true, profiles: index.profiles }
}

export async function setDefaultVoice(root, id) {
  const index = await readVoiceIndex(root)
  const profile = index.profiles.find((item) => item.id === id)
  if (!profile) throw new AppError('VOICE_NOT_FOUND', '语气档案不存在', 404)
  for (const item of index.profiles) item.isDefault = item.id === id
  profile.updatedAt = nowIso()
  await writeIndex(root, index)
  return profile
}

export async function readDefaultVoiceMarkdown(root) {
  const index = await readVoiceIndex(root)
  const profile = index.profiles.find((item) => item.isDefault)
  if (!profile) return null
  return {
    profile,
    markdown: await readText(voiceFile(root, profile.id), ''),
  }
}

export async function readVoiceMarkdown(root, id) {
  if (!id) return null
  try {
    return await readText(voiceFile(root, id), '')
  } catch {
    return null
  }
}