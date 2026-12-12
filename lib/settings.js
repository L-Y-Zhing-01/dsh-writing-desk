import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { writeJsonAtomic } from './atomic.js'
import { normalizePromptOverrides } from './prompts.js'
import { normalizeReviewSkills } from './review-skills.js'

export const DEFAULT_LIBRARY_ROOT = path.join(os.homedir(), 'Documents', '写作台')

export const DEFAULT_SETTINGS = {
  schemaVersion: 1,
  libraryRoot: '',
  activeCollectionId: '',
  editor: {
    fontFamily: 'songti',
    fontSizePt: 14,
    lineHeight: 1,
    paragraphSpacingEm: 2,
    measureEm: 42,
    theme: 'auto',
  },
  writing: {
    dailyGoal: 2000,
    countPunctuation: false,
    dayStartHour: 0,
  },
  ai: {
    contextBudget: 12000,
    temperature: 0.8,
    stream: true,
  },
  prompts: {
    overrides: {},
  },
  reviewSkills: normalizeReviewSkills({}),
  updatedAt: '',
}

const FONT_FAMILIES = new Set(['songti', 'heiti', 'kaiti', 'custom'])
const THEMES = new Set(['auto', 'light', 'dark', 'sepia'])

function clampInt(value, min, max, fallback) {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, Math.round(n)))
}

function clampNumber(value, min, max, fallback) {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, n))
}

function mergeSection(base, patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return base
  return { ...base, ...patch }
}

export function normalizeSettings(input) {
  const src = input && typeof input === 'object' ? input : {}
  const editor = mergeSection(DEFAULT_SETTINGS.editor, src.editor)
  const writing = mergeSection(DEFAULT_SETTINGS.writing, src.writing)
  const ai = mergeSection(DEFAULT_SETTINGS.ai, src.ai)

  return {
    schemaVersion: 1,
    libraryRoot: typeof src.libraryRoot === 'string' ? src.libraryRoot.trim() : '',
    activeCollectionId: typeof src.activeCollectionId === 'string' ? src.activeCollectionId : '',
    editor: {
      fontFamily: FONT_FAMILIES.has(editor.fontFamily) ? editor.fontFamily : 'songti',
      fontSizePt: clampNumber(editor.fontSizePt, 10, 24, 14),
      lineHeight: clampNumber(editor.lineHeight, 0.8, 2.5, 1),
      paragraphSpacingEm: clampNumber(editor.paragraphSpacingEm, 0, 4, 2),
      measureEm: clampNumber(editor.measureEm, 28, 80, 42),
      theme: THEMES.has(editor.theme) ? editor.theme : 'auto',
    },
    writing: {
      dailyGoal: clampInt(writing.dailyGoal, 0, 100000, 2000),
      countPunctuation: writing.countPunctuation === true,
      dayStartHour: clampInt(writing.dayStartHour, 0, 12, 0),
    },
    ai: {
      contextBudget: clampInt(ai.contextBudget, 2000, 100000, 12000),
      temperature: clampNumber(ai.temperature, 0, 2, 0.8),
      stream: ai.stream !== false,
    },
    prompts: {
      overrides: normalizePromptOverrides(src.prompts?.overrides),
    },
    reviewSkills: normalizeReviewSkills(src.reviewSkills),
    updatedAt: typeof src.updatedAt === 'string' ? src.updatedAt : '',
  }
}

export function dshHome() {
  return process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
}

export function dataDir() {
  return path.join(dshHome(), 'plugin-data', 'writing-desk')
}

export function settingsFile() {
  return path.join(dataDir(), 'settings.json')
}

export async function readSettings() {
  const file = settingsFile()
  if (!existsSync(file)) return normalizeSettings(DEFAULT_SETTINGS)
  try {
    const text = await readFile(file, 'utf8')
    return normalizeSettings(JSON.parse(text))
  } catch (error) {
    console.warn('[writing-desk] settings.json 解析失败，使用默认设置', error?.message || error)
    return normalizeSettings(DEFAULT_SETTINGS)
  }
}

export async function saveSettings(patch) {
  const current = await readSettings()
  const next = normalizeSettings({
    ...current,
    ...patch,
    editor: mergeSection(current.editor, patch?.editor),
    writing: mergeSection(current.writing, patch?.writing),
    ai: mergeSection(current.ai, patch?.ai),
    updatedAt: new Date().toISOString(),
  })
  await writeJsonAtomic(settingsFile(), next)
  return next
}