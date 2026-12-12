/**
 * 字数统计：前后端共用同一份纯函数（前端构建时内联同一算法）。
 *
 * 默认口径（中文写作常用）：
 *   - 汉字 / 假名 / 谚文：逐字计 1
 *   - 拉丁字母、数字连续串：计 1 个词
 *   - 标点、空白、Emoji：不计
 *
 * 可选口径：
 *   - countPunctuation = true：去掉空白后的 Unicode 码点数（含标点）
 */

const HAN = /\p{Script=Han}/gu
const KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/gu
const HANGUL = /\p{Script=Hangul}/gu
const LATIN_WORD = /[A-Za-z0-9]+(?:['’\-][A-Za-z0-9]+)*/g

export function normalizeText(text) {
  return String(text ?? '').replace(/\r\n?/g, '\n')
}

export function countChars(text) {
  return Array.from(normalizeText(text).replace(/\s+/gu, '')).length
}

export function countWords(text, options = {}) {
  const value = normalizeText(text)
  if (options.countPunctuation === true) return countChars(value)

  const han = value.match(HAN)?.length ?? 0
  const kana = value.match(KANA)?.length ?? 0
  const hangul = value.match(HANGUL)?.length ?? 0
  const latin = value.match(LATIN_WORD)?.length ?? 0
  return han + kana + hangul + latin
}

function pad2(value) {
  return String(value).padStart(2, '0')
}

/**
 * 统计归属日：dayStartHour=0 表示自然日；=4 表示凌晨 4 点前算前一天。
 */
export function dayKey(date = new Date(), dayStartHour = 0) {
  const shifted = new Date(date.getTime() - Number(dayStartHour || 0) * 3600 * 1000)
  return `${shifted.getFullYear()}-${pad2(shifted.getMonth() + 1)}-${pad2(shifted.getDate())}`
}
