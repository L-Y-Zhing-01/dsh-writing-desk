import { mkdir, open, rename, unlink } from 'node:fs/promises'
import path from 'node:path'

/**
 * 原子写：同目录临时文件 → fsync → rename 覆盖。
 * Windows 下 Node 的 rename 会替换已存在的目标文件。
 */
export async function writeAtomic(file, data) {
  const dir = path.dirname(file)
  await mkdir(dir, { recursive: true })
  const tmp = path.join(
    dir,
    `.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  )

  let handle
  try {
    handle = await open(tmp, 'w')
    await handle.writeFile(data, 'utf8')
    await handle.sync()
    await handle.close()
    handle = undefined
    await rename(tmp, file)
  } catch (error) {
    // 写入或改名失败时清掉临时文件，避免留下 .tmp-* 垃圾。
    if (handle) await handle.close().catch(() => {})
    await unlink(tmp).catch(() => {})
    throw error
  }
}

export async function writeJsonAtomic(file, value) {
  await writeAtomic(file, `${JSON.stringify(value, null, 2)}\n`)
}