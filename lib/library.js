import { existsSync } from 'node:fs'
import { mkdir, stat, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { AppError } from './errors.js'
import { isInside, normalizeUserPath } from './paths.js'
import { DEFAULT_LIBRARY_ROOT, dshHome } from './settings.js'

/**
 * 把用户输入解析成写作库根目录，并做最基本的边界检查。
 * 不创建目录；创建/可写验证在 validateLibraryRoot 里。
 */
export function resolveLibraryRoot(value) {
  const raw = typeof value === 'string' && value.trim() ? value : DEFAULT_LIBRARY_ROOT
  const root = normalizeUserPath(raw)
  if (!root) throw new AppError('INVALID_PATH', '请选择一个有效的文件夹。')

  const parsed = path.parse(root)
  if (parsed.root === root) {
    throw new AppError('ROOT_IS_DRIVE', '不能把磁盘根目录直接作为写作库。')
  }
  if (isInside(dshHome(), root)) {
    throw new AppError('ROOT_INSIDE_DSH_HOME', '写作库不能放在 DSH 的配置目录里。')
  }
  return root
}

/**
 * 创建（如需要）并验证目录可写。返回规范化后的根目录。
 */
export async function validateLibraryRoot(value) {
  const root = resolveLibraryRoot(value)
  const created = !existsSync(root)

  try {
    await mkdir(root, { recursive: true })
    const info = await stat(root)
    if (!info.isDirectory()) {
      throw new AppError('NOT_A_DIRECTORY', '这个路径不是文件夹。')
    }
  } catch (error) {
    if (error instanceof AppError) throw error
    throw new AppError('DIR_NOT_READY', `无法创建或访问文件夹：${error.message}`, 400)
  }

  const probe = path.join(root, '.writing-desk-write-test')
  try {
    await writeFile(probe, 'ok', 'utf8')
    await unlink(probe)
  } catch (error) {
    throw new AppError('DIR_NOT_WRITABLE', `文件夹不可写：${error.message}`, 403)
  }

  return { ok: true, root, created, writable: true }
}

/** 写入一个可见的测试文件，证明整条读写链路可用。 */
export async function writeConnectionTest(value) {
  const { root } = await validateLibraryRoot(value)
  const stamp = new Date()
  const name = `写作台连接测试-${stamp.getFullYear()}${String(stamp.getMonth() + 1).padStart(2, '0')}${String(stamp.getDate()).padStart(2, '0')}-${String(stamp.getHours()).padStart(2, '0')}${String(stamp.getMinutes()).padStart(2, '0')}${String(stamp.getSeconds()).padStart(2, '0')}.txt`
  const file = path.join(root, name)
  const content = [
    '写作台连接测试成功。',
    `时间：${stamp.toISOString()}`,
    `目录：${root}`,
    '',
    '这个文件由写作台插件写入，用于验证保存位置可用；可以直接删除。',
    '',
  ].join('\n')
  await writeFile(file, content, 'utf8')
  return { ok: true, root, file }
}