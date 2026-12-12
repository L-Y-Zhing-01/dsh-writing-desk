import { existsSync } from 'node:fs'
import { scanCollections } from './collections.js'
import { nowIso } from './fsjson.js'
import { readSettings } from './settings.js'
import { calcStreak, daysInYear, readGlobalStats, sumRange } from './stats.js'
import { readVoiceIndex } from './voices.js'
import { dayKey } from './wordcount.js'

export async function getOverview(root, options = {}) {
  const settings = await readSettings()
  const year = Number(options.year) || new Date().getFullYear()
  const today = dayKey(new Date(), settings.writing.dayStartHour)

  if (!root || !existsSync(root)) {
    return {
      needsSetup: true,
      year,
      today,
      todayWords: 0,
      weekWords: 0,
      monthWords: 0,
      streak: 0,
      counts: { total: 0, serial: 0, completed: 0, chapters: 0, words: 0 },
      recent: [],
      calendar: { year, days: {} },
      voices: { count: 0, defaultName: '' },
      goal: settings.writing.dailyGoal,
      generatedAt: nowIso(),
    }
  }

  const { collections, warnings } = await scanCollections(root)
  const stats = await readGlobalStats(root)
  const { profiles: voices } = await readVoiceIndex(root)
  const defaultVoice = voices.find((item) => item.isDefault) || null

  const counts = {
    total: collections.length,
    serial: collections.filter((item) => item.status !== 'completed').length,
    completed: collections.filter((item) => item.status === 'completed').length,
    chapters: collections.reduce((sum, item) => sum + (item.chapterCount || 0), 0),
    words: collections.reduce((sum, item) => sum + (item.totalWords || 0), 0),
  }

  const recent = collections.slice(0, 5).map((item) => ({
    id: item.id,
    name: item.name,
    status: item.status,
    genre: item.genre,
    totalWords: item.totalWords,
    chapterCount: item.chapterCount,
    lastChapterTitle: item.lastChapterTitle,
    updatedAt: item.updatedAt,
  }))

  const monthKey = today.slice(0, 7)
  const monthWords = Object.entries(stats.days)
    .filter(([key]) => key.startsWith(monthKey))
    .reduce((sum, [, entry]) => sum + (entry.words || 0), 0)

  return {
    needsSetup: false,
    year,
    today,
    todayWords: stats.days[today]?.words || 0,
    weekWords: sumRange(stats.days, today, 7),
    monthWords,
    streak: calcStreak(stats.days, today),
    counts,
    recent,
    calendar: { year, days: daysInYear(stats.days, year) },
    voices: { count: voices.length, defaultName: defaultVoice?.name || '' },
    goal: settings.writing.dailyGoal,
    warnings,
    generatedAt: nowIso(),
  }
}