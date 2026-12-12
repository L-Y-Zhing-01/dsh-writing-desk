const HAN = /\p{Script=Han}/gu
const KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/gu
const HANGUL = /\p{Script=Hangul}/gu
const LATIN_WORD = /[A-Za-z0-9]+(?:['’\-][A-Za-z0-9]+)*/g

function normalizeText(text: string): string {
  return String(text ?? '').replace(/\r\n?/g, '\n')
}

function countChars(text: string): number {
  return Array.from(normalizeText(text).replace(/\s+/gu, '')).length
}

export function countWords(text: string, options: { countPunctuation?: boolean } = {}): number {
  const value = normalizeText(text)
  if (options.countPunctuation) return countChars(value)
  const han = value.match(HAN)?.length ?? 0
  const kana = value.match(KANA)?.length ?? 0
  const hangul = value.match(HANGUL)?.length ?? 0
  const latin = value.match(LATIN_WORD)?.length ?? 0
  return han + kana + hangul + latin
}

export function formatNumber(value: number | undefined | null): string {
  return Number(value || 0).toLocaleString('zh-CN')
}

export function formatWords(value: number | undefined | null): string {
  const n = Number(value || 0)
  if (n >= 10000) return `${(n / 10000).toFixed(n >= 100000 ? 0 : 1)} 万字`
  return `${formatNumber(n)} 字`
}

function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

export function dayKey(date = new Date()): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
}

function parseDay(key: string): Date {
  const [year, month, day] = key.split('-').map(Number)
  return new Date(year, month - 1, day)
}

function addDays(key: string, delta: number): string {
  const date = parseDay(key)
  date.setDate(date.getDate() + delta)
  return dayKey(date)
}

function startOfWeek(date: Date): Date {
  const copy = new Date(date.getFullYear(), date.getMonth(), date.getDate())
  const day = (copy.getDay() + 6) % 7 // Monday = 0
  copy.setDate(copy.getDate() - day)
  return copy
}

export function relativeTime(iso: string, now = Date.now()): string {
  if (!iso) return ''
  const time = new Date(iso).getTime()
  if (!Number.isFinite(time)) return ''
  const diff = Math.max(0, now - time)
  const minutes = Math.floor(diff / 60000)
  if (minutes < 1) return '刚刚'
  if (minutes < 60) return `${minutes} 分钟前`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} 小时前`
  const days = Math.floor(hours / 24)
  if (days === 1) return '昨天'
  if (days < 30) return `${days} 天前`
  const date = new Date(time)
  return `${date.getMonth() + 1} 月 ${date.getDate()} 日`
}

export function monthLabel(month: number): string {
  return `${month + 1} 月`
}

/**
 * 正文 → 编辑器 HTML。
 *
 * 正文文件保存时已经去掉空行，所以这里按“一行一段”解析；
 * 旧文件里的空行（一段之间用 `\n\n` 分隔）也照旧按段显示。
 * 段内不再保留软换行：编辑器写回时段落之间本来就用 `\n\n` 分隔。
 */
export function textToHtml(text: string): string {
  const value = normalizeText(text).trim()
  if (!value) return '<p></p>'
  return value
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((paragraph) => `<p>${escapeHtml(paragraph)}</p>`)
    .join('')
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

/**
 * 封面图的前端预检口径。
 *
 * 与 Host 的 `lib/collections.js`（COVER_TYPES / MAX_COVER_BYTES）保持一致：
 * 这里只是上传前先挡一次、给出即时提示，最终仍以后端校验为准。
 * 改这两个值时要同步改后端，否则会出现前后端判断不一致。
 */
export const MAX_COVER_BYTES = 8 * 1024 * 1024

export const COVER_ACCEPT = 'image/png,image/jpeg,image/webp,image/gif'

/** 供提示文案用的人类可读上限，例如「8MB」。 */
export const MAX_COVER_LABEL = `${Math.round(MAX_COVER_BYTES / 1024 / 1024)}MB`