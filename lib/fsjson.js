import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { writeAtomic, writeJsonAtomic } from './atomic.js'
import { AppError } from './errors.js'

export function newId(prefix) {
  return `${prefix}_${randomUUID().replace(/-/g, '').slice(0, 12)}`
}

export async function ensureDir(dir) {
  await mkdir(dir, { recursive: true })
}

export async function readText(file, fallback = '') {
  try {
    return await readFile(file, 'utf8')
  } catch (error) {
    if (error?.code === 'ENOENT') return fallback
    throw new AppError('READ_FAILED', `读取文件失败：${error.message}`, 500)
  }
}

export async function readJson(file, fallback) {
  try {
    const text = await readFile(file, 'utf8')
    if (!text.trim()) return structuredClone(fallback)
    return JSON.parse(text)
  } catch (error) {
    if (error?.code === 'ENOENT') return structuredClone(fallback)
    if (error instanceof SyntaxError) {
      throw new AppError('DATA_CORRUPT', `文件内容损坏：${path.basename(file)}`, 500)
    }
    throw new AppError('READ_FAILED', `读取文件失败：${error.message}`, 500)
  }
}

export async function writeText(file, text) {
  await writeAtomic(file, String(text ?? ''))
}

export async function writeJson(file, value) {
  await writeJsonAtomic(file, value)
}

export function exists(file) {
  return existsSync(file)
}

export function nowIso() {
  return new Date().toISOString()
}