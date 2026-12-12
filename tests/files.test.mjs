import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import { mkdir, mkdtemp, readdir, rm } from 'node:fs/promises'
import { test } from 'node:test'
import { writeAtomic } from '../lib/atomic.js'
import { addDailyWords, readCollectionStats, readGlobalStats } from '../lib/stats.js'
import { dayKey } from '../lib/wordcount.js'

test('并发记录每日字数时，全局统计不丢增量', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'wd-stats-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const dirA = path.join(root, 'A')
  const dirB = path.join(root, 'B')
  await mkdir(dirA, { recursive: true })
  await mkdir(dirB, { recursive: true })

  await Promise.all([
    ...Array.from({ length: 10 }, () => addDailyWords(root, dirA, 'col-a', 10, 0)),
    ...Array.from({ length: 10 }, () => addDailyWords(root, dirB, 'col-b', 20, 0)),
  ])

  const day = dayKey(new Date(), 0)
  const global = await readGlobalStats(root)
  assert.equal(global.days[day].words, 300)
  assert.equal(global.days[day].byCollection['col-a'], 100)
  assert.equal(global.days[day].byCollection['col-b'], 200)

  const statsA = await readCollectionStats(dirA)
  assert.equal(statsA.days[day], 100)
})

test('原子写失败时不残留临时文件', async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'wd-atomic-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const target = path.join(dir, 'target')
  // 让 rename 的目标是一个目录，写入会失败；失败后目录里只能有 target。
  await mkdir(target)

  await assert.rejects(writeAtomic(target, '应该失败'))
  const entries = await readdir(dir)
  assert.deepEqual(entries, ['target'])
})
