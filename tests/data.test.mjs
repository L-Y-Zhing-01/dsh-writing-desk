import assert from 'node:assert/strict'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { mkdtemp, readFile, readdir, rename, rm } from 'node:fs/promises'
import { test } from 'node:test'
import { createHandler } from '../lib/server.js'

function listen(server) {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
}

function close(server) {
  return new Promise((resolve) => server.close(resolve))
}

async function call(base, method, route, body) {
  const response = await fetch(`${base}/writing-desk/api${route}`, {
    method,
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await response.text()
  let data = null
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    data = { raw: text }
  }
  return { status: response.status, data }
}

test('M1/M2：集合、章节、统计、设定与冲突处理', async (t) => {
  const home = await mkdtemp(path.join(os.tmpdir(), 'wd-home-'))
  const library = await mkdtemp(path.join(os.tmpdir(), 'wd-library-'))
  const previousHome = process.env.DSH_HOME
  process.env.DSH_HOME = home

  const server = http.createServer(createHandler({}))
  await listen(server)
  const base = `http://127.0.0.1:${server.address().port}`

  t.after(async () => {
    await close(server)
    await rm(home, { recursive: true, force: true })
    await rm(library, { recursive: true, force: true })
    if (previousHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previousHome
  })

  await call(base, 'PUT', '/settings', { libraryRoot: library })

  let collection
  let firstChapter

  await t.test('新建作品集合', async () => {
    const result = await call(base, 'POST', '/collections', { name: '长夜将明', genre: '悬疑' })
    assert.equal(result.status, 200)
    collection = result.data.collection
    assert.ok(collection.id.startsWith('col_'))
    assert.equal(collection.name, '长夜将明')
    assert.equal(collection.status, 'serial')
    assert.equal(collection.chapterCount, 0)

    const list = await call(base, 'GET', '/collections')
    assert.equal(list.status, 200)
    assert.equal(list.data.collections.length, 1)
  })

  await t.test('集合大纲可读写', async () => {
    const saved = await call(base, 'PUT', `/collections/${collection.id}/outline`, {
      outline: '# 总纲\n\n- 第一章：雨夜',
    })
    assert.equal(saved.status, 200)
    const read = await call(base, 'GET', `/collections/${collection.id}/outline`)
    assert.equal(read.status, 200)
    assert.match(read.data.outline, /雨夜/)
  })

  await t.test('新建章节并写入正文，字数与统计正确', async () => {
    const created = await call(base, 'POST', `/collections/${collection.id}/chapters`, { title: '雨夜' })
    assert.equal(created.status, 200)
    firstChapter = created.data.chapter
    assert.equal(firstChapter.title, '雨夜')
    assert.equal(firstChapter.words, 0)

    const content = '雨'.repeat(1000)
    const saved = await call(base, 'PUT', `/collections/${collection.id}/chapters/${firstChapter.id}`, {
      title: '雨夜',
      content,
      outline: '本章：法医在雨夜发现尸体。',
      baseUpdatedAt: firstChapter.updatedAt,
    })
    assert.equal(saved.status, 200)
    assert.equal(saved.data.chapter.words, 1000)
    assert.equal(saved.data.dailyDelta, 1000)
    assert.equal(saved.data.collection.totalWords, 1000)

    const overview = await call(base, 'GET', '/overview')
    assert.equal(overview.status, 200)
    assert.equal(overview.data.counts.words, 1000)
    assert.equal(overview.data.todayWords, 1000)
    assert.equal(overview.data.counts.chapters, 1)
  })

  await t.test('旧版本保存返回 409', async () => {
    const stale = await call(base, 'PUT', `/collections/${collection.id}/chapters/${firstChapter.id}`, {
      content: '雨'.repeat(1100),
      baseUpdatedAt: firstChapter.updatedAt,
    })
    assert.equal(stale.status, 409)
    assert.equal(stale.data.error.code, 'CONFLICT')
  })

  await t.test('继续写作只累计正向增量', async () => {
    const loaded = await call(base, 'GET', `/collections/${collection.id}/chapters/${firstChapter.id}`)
    assert.equal(loaded.status, 200)
    const saved = await call(base, 'PUT', `/collections/${collection.id}/chapters/${firstChapter.id}`, {
      content: '雨'.repeat(1200),
      baseUpdatedAt: loaded.data.chapter.updatedAt,
    })
    assert.equal(saved.status, 200)
    assert.equal(saved.data.dailyDelta, 200)
    assert.equal(saved.data.collection.totalWords, 1200)

    const overview = await call(base, 'GET', '/overview')
    assert.equal(overview.data.todayWords, 1200)
  })

  await t.test('章节列表与重排', async () => {
    const second = await call(base, 'POST', `/collections/${collection.id}/chapters`, { title: '来客' })
    const third = await call(base, 'POST', `/collections/${collection.id}/chapters`, { title: '空屋' })
    assert.equal(second.status, 200)
    assert.equal(third.status, 200)

    const list = await call(base, 'GET', `/collections/${collection.id}/chapters`)
    assert.equal(list.status, 200)
    assert.deepEqual(list.data.chapters.map((item) => item.title), ['雨夜', '来客', '空屋'])

    const order = [third.data.chapter.id, firstChapter.id, second.data.chapter.id]
    const reordered = await call(base, 'PATCH', `/collections/${collection.id}/chapters/reorder`, { order })
    assert.equal(reordered.status, 200)
    assert.deepEqual(reordered.data.chapters.map((item) => item.title), ['空屋', '雨夜', '来客'])
  })

  await t.test('角色资料按集合保存', async () => {
    const saved = await call(base, 'PUT', `/collections/${collection.id}/canon/characters`, {
      items: [
        {
          name: '沈砚',
          role: '主角',
          group: '主角团',
          goal: '查明姐姐的旧案',
          skills: '法医病理、痕迹鉴定',
          personality: '克制',
        },
      ],
    })
    assert.equal(saved.status, 200)
    assert.equal(saved.data.data.items.length, 1)
    assert.ok(saved.data.data.items[0].id)

    const read = await call(base, 'GET', `/collections/${collection.id}/canon/characters`)
    assert.equal(read.status, 200)
    assert.equal(read.data.data.items[0].name, '沈砚')
    assert.equal(read.data.data.items[0].group, '主角团')
    assert.equal(read.data.data.items[0].goal, '查明姐姐的旧案')
    assert.equal(read.data.data.items[0].skills, '法医病理、痕迹鉴定')
  })

  await t.test('重命名集合同步文件夹', async () => {
    const renamed = await call(base, 'PATCH', `/collections/${collection.id}`, { name: '长夜将明·修订' })
    assert.equal(renamed.status, 200)
    assert.equal(renamed.data.collection.name, '长夜将明·修订')

    const folders = await import('node:fs/promises').then((fs) => fs.readdir(library))
    assert.ok(folders.includes('长夜将明·修订'))
    assert.ok(!folders.includes('长夜将明'))
  })

  await t.test('删除章节后总字数与统计修正', async () => {
    const before = await call(base, 'GET', `/collections/${collection.id}/chapters`)
    const target = before.data.chapters.find((item) => item.title === '雨夜')
    const removed = await call(base, 'DELETE', `/collections/${collection.id}/chapters/${target.id}`)
    assert.equal(removed.status, 200)
    assert.equal(removed.data.collection.totalWords, 0)

    const overview = await call(base, 'GET', '/overview')
    assert.equal(overview.data.counts.words, 0)
    assert.equal(overview.data.counts.chapters, 2)
  })

  await t.test('章节文件按章号+标题命名，改名与重排同步', async () => {
    const dir = path.join(library, '长夜将明·修订', 'chapters')
    const listNames = async () => (await readdir(dir)).filter((name) => name.endsWith('.md')).sort()

    const created = await call(base, 'POST', `/collections/${collection.id}/chapters`, { title: '临时章' })
    assert.equal(created.status, 200)
    const chapter = created.data.chapter
    let names = await listNames()
    assert.ok(names.includes('03 临时章.md'), names.join(' | '))
    assert.ok(names.includes('03 临时章.outline.md'), names.join(' | '))

    const renamed = await call(base, 'PATCH', `/collections/${collection.id}/chapters/${chapter.id}`, {
      title: '临时章·改',
    })
    assert.equal(renamed.status, 200)
    names = await listNames()
    assert.ok(names.includes('03 临时章·改.md'), names.join(' | '))
    assert.ok(!names.includes('03 临时章.md'), names.join(' | '))

    const list = await call(base, 'GET', `/collections/${collection.id}/chapters`)
    const others = list.data.chapters.filter((item) => item.id !== chapter.id).map((item) => item.id)
    const reordered = await call(base, 'PATCH', `/collections/${collection.id}/chapters/reorder`, {
      order: [chapter.id, ...others],
    })
    assert.equal(reordered.status, 200)
    names = await listNames()
    assert.ok(names.includes('01 临时章·改.md'), names.join(' | '))
    assert.ok(names.includes('02 空屋.md'), names.join(' | '))
    assert.ok(names.includes('03 来客.md'), names.join(' | '))

    // 老版本按章节 id 命名的文件，下次读取列表时自动迁移
    const target = list.data.chapters.find((item) => item.title === '空屋')
    const current = path.join(dir, '02 空屋.md')
    const legacy = path.join(dir, `${target.id}.md`)
    await rename(current, legacy)
    await call(base, 'GET', `/collections/${collection.id}/chapters`)
    names = await listNames()
    assert.ok(names.includes('02 空屋.md'), names.join(' | '))
    assert.ok(!names.includes(`${target.id}.md`), names.join(' | '))

    const removed = await call(base, 'DELETE', `/collections/${collection.id}/chapters/${chapter.id}`)
    assert.equal(removed.status, 200)
    names = await listNames()
    assert.ok(!names.includes('01 临时章·改.md'), names.join(' | '))
    assert.ok(names.includes('01 空屋.md'), names.join(' | '))
  })

  await t.test('删除集合进入回收站', async () => {
    const removed = await call(base, 'DELETE', `/collections/${collection.id}`)
    assert.equal(removed.status, 200)
    assert.equal(removed.data.ok, true)
    assert.match(removed.data.trash, /_trash/)

    const list = await call(base, 'GET', '/collections')
    assert.equal(list.data.collections.length, 0)
  })

  await t.test('设置文件与集合文件可读', async () => {
    const settings = JSON.parse(await readFile(path.join(home, 'plugin-data', 'writing-desk', 'settings.json'), 'utf8'))
    assert.equal(settings.libraryRoot, path.resolve(library))
  })
})
