import path from 'node:path'
import { ensureDir, nowIso, readJson, writeJson } from './fsjson.js'
import { enqueue } from './queue.js'
import { dayKey } from './wordcount.js'

export const GLOBAL_STATS_FILE = '_stats.json'

function emptyGlobal() {
  return { schemaVersion: 1, days: {}, updatedAt: nowIso() }
}

function emptyCollectionStats() {
  return { schemaVersion: 1, days: {}, total: 0, updatedAt: nowIso() }
}

function normalizeDays(value) {
  const days = {}
  if (!value || typeof value !== 'object' || Array.isArray(value)) return days
  for (const [key, entry] of Object.entries(value)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) continue
    if (typeof entry === 'number') {
      days[key] = { words: Math.max(0, Math.round(entry)), byCollection: {} }
      continue
    }
    if (!entry || typeof entry !== 'object') continue
    const words = Math.max(0, Math.round(Number(entry.words) || 0))
    const byCollection = {}
    if (entry.byCollection && typeof entry.byCollection === 'object') {
      for (const [collectionId, count] of Object.entries(entry.byCollection)) {
        const n = Math.max(0, Math.round(Number(count) || 0))
        if (n > 0) byCollection[collectionId] = n
      }
    }
    days[key] = { words, byCollection }
  }
  return days
}

export async function readGlobalStats(root) {
  const raw = await readJson(path.join(root, GLOBAL_STATS_FILE), emptyGlobal())
  return { schemaVersion: 1, days: normalizeDays(raw.days), updatedAt: raw.updatedAt || '' }
}

export async function writeGlobalStats(root, stats) {
  const next = { schemaVersion: 1, days: normalizeDays(stats.days), updatedAt: nowIso() }
  await writeJson(path.join(root, GLOBAL_STATS_FILE), next)
  return next
}

export async function readCollectionStats(dir) {
  const raw = await readJson(path.join(dir, 'stats.json'), emptyCollectionStats())
  const days = {}
  if (raw.days && typeof raw.days === 'object') {
    for (const [key, value] of Object.entries(raw.days)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) continue
      days[key] = Math.max(0, Math.round(Number(value) || 0))
    }
  }
  return {
    schemaVersion: 1,
    days,
    total: Math.max(0, Math.round(Number(raw.total) || 0)),
    updatedAt: raw.updatedAt || '',
  }
}

export async function writeCollectionStats(dir, stats) {
  const next = {
    schemaVersion: 1,
    days: stats.days || {},
    total: Math.max(0, Math.round(Number(stats.total) || 0)),
    updatedAt: nowIso(),
  }
  await ensureDir(dir)
  await writeJson(path.join(dir, 'stats.json'), next)
  return next
}

/**
 * 记录“今天写了多少字”（正向增量）。同时更新集合统计与根目录聚合。
 * 不同作品集合可能同时保存，这里按根目录串行化，避免全局统计互相覆盖。
 */
export function addDailyWords(root, dir, collectionId, delta, dayStartHour = 0) {
  return enqueue(root, () => addDailyWordsUnlocked(root, dir, collectionId, delta, dayStartHour))
}

async function addDailyWordsUnlocked(root, dir, collectionId, delta, dayStartHour) {
  const amount = Math.max(0, Math.round(Number(delta) || 0))
  if (amount <= 0) return null

  const day = dayKey(new Date(), dayStartHour)
  const collectionStats = await readCollectionStats(dir)
  collectionStats.days[day] = (collectionStats.days[day] || 0) + amount
  await writeCollectionStats(dir, collectionStats)

  const globalStats = await readGlobalStats(root)
  const entry = globalStats.days[day] || { words: 0, byCollection: {} }
  entry.words += amount
  entry.byCollection[collectionId] = (entry.byCollection[collectionId] || 0) + amount
  globalStats.days[day] = entry
  await writeGlobalStats(root, globalStats)

  return { day, amount, total: entry.words }
}

export function addDays(key, delta) {
  const [year, month, day] = String(key).split('-').map(Number)
  const date = new Date(year, month - 1, day)
  date.setDate(date.getDate() + delta)
  return dayKey(date)
}

export function calcStreak(days, referenceDay) {
  const today = referenceDay || dayKey(new Date())
  let cursor = days[today] && days[today].words > 0 ? today : addDays(today, -1)
  let count = 0
  while (days[cursor] && days[cursor].words > 0 && count < 3660) {
    count += 1
    cursor = addDays(cursor, -1)
  }
  return count
}

export function sumRange(days, endDay, length) {
  let total = 0
  let cursor = endDay
  for (let i = 0; i < length; i += 1) {
    total += days[cursor]?.words || 0
    cursor = addDays(cursor, -1)
  }
  return total
}

export function daysInYear(days, year) {
  const out = {}
  for (const [key, value] of Object.entries(days)) {
    if (key.startsWith(`${year}-`)) out[key] = value
  }
  return out
}