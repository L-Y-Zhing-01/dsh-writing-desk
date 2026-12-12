import os from 'node:os'
import path from 'node:path'

export function expandHome(value) {
  if (typeof value !== 'string') return value
  const text = value.trim()
  if (text === '~') return os.homedir()
  if (text.startsWith('~/') || text.startsWith('~\\')) {
    return path.join(os.homedir(), text.slice(2))
  }
  return text
}

export function normalizeUserPath(value) {
  if (typeof value !== 'string') return ''
  const expanded = expandHome(value)
  if (!expanded) return ''
  return path.resolve(expanded)
}

export function isInside(parent, child) {
  const rel = path.relative(parent, child)
  if (rel === '') return true
  const normalized = rel.toLowerCase()
  return normalized !== '..' && !normalized.startsWith(`..${path.sep}`) && !path.isAbsolute(rel)
}

const WIN_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i

/**
 * 把用户输入变成可用的文件夹名：
 * - 去掉 Windows 非法字符 / 控制字符
 * - 去掉结尾的点和空格
 * - 避开保留名
 * - 限制长度
 */
export function sanitizeName(input, fallback = '未命名') {
  let name = String(input ?? '')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '')
    .replace(/[. ]+$/g, '')
    .trim()
  if (!name) name = fallback
  if (WIN_RESERVED.test(name)) name = `_${name}`
  if (name.length > 60) name = name.slice(0, 60).trim()
  return name || fallback
}