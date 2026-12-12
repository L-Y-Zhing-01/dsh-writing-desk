import assert from 'node:assert/strict'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { test } from 'node:test'
import { createHandler } from '../lib/server.js'
import { stripEmptyLines } from '../lib/text.js'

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

test('stripEmptyLines 去掉空行与纯空白行，保留一行一段', () => {
  assert.equal(stripEmptyLines('第一段\n\n第二段'), '第一段\n第二段')
  assert.equal(stripEmptyLines('第一段\r\n\r\n第二段\r\n'), '第一段\n第二段')
  assert.equal(stripEmptyLines('\n\n  \n\t\n'), '')
  assert.equal(stripEmptyLines('  \n第一段\n　　\n   \n第二段\n'), '第一段\n第二段')
  assert.equal(stripEmptyLines('第一段\n第二段'), '第一段\n第二段')
  assert.equal(stripEmptyLines(''), '')
})

test('保存正文时删除空行：返回内容与磁盘文件一致', async (t) => {
  const home = await mkdtemp(path.join(os.tmpdir(), 'wd-body-home-'))
  const library = await mkdtemp(path.join(os.tmpdir(), 'wd-body-library-'))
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
  const createdCollection = await call(base, 'POST', '/collections', { name: '空行测试' })
  const collection = createdCollection.data.collection
  const createdChapter = await call(base, 'POST', `/collections/${collection.id}/chapters`, { title: '第一章' })
  const chapterId = createdChapter.data.chapter.id

  const raw = ['黄槐十六岁那年。', '', '父亲失踪了。', '   ', '\t', '他出门去找。', '', '', '天黑了。'].join('\n')
  const saved = await call(base, 'PUT', `/collections/${collection.id}/chapters/${chapterId}`, {
    content: raw,
    outline: '第一章：父亲失踪。',
  })
  assert.equal(saved.status, 200)
  assert.equal(saved.data.chapter.content, '黄槐十六岁那年。\n父亲失踪了。\n他出门去找。\n天黑了。')

  const loaded = await call(base, 'GET', `/collections/${collection.id}/chapters/${chapterId}`)
  assert.equal(loaded.status, 200)
  assert.equal(loaded.data.chapter.content, '黄槐十六岁那年。\n父亲失踪了。\n他出门去找。\n天黑了。')

  const chapterDir = path.join(library, '空行测试', 'chapters')
  const files = await readdir(chapterDir)
  const bodyFile = files.find((name) => name.endsWith('.md') && !name.endsWith('.outline.md'))
  const disk = await readFile(path.join(chapterDir, bodyFile), 'utf8')
  assert.equal(disk, '黄槐十六岁那年。\n父亲失踪了。\n他出门去找。\n天黑了。')
  assert.equal(/\n\s*\n/.test(disk), false)

  // 只更新章纲时，正文同样保持无空行，且内容不被覆盖。
  const outlineSaved = await call(base, 'PUT', `/collections/${collection.id}/chapters/${chapterId}`, {
    outline: '第一章：黄槐的父亲失踪。',
  })
  assert.equal(outlineSaved.status, 200)
  assert.equal(outlineSaved.data.chapter.outline, '第一章：黄槐的父亲失踪。')
  assert.equal(outlineSaved.data.chapter.content, '黄槐十六岁那年。\n父亲失踪了。\n他出门去找。\n天黑了。')

  const outlineFile = files.find((name) => name.endsWith('.outline.md'))
  const outlineDisk = await readFile(path.join(chapterDir, outlineFile), 'utf8')
  assert.equal(outlineDisk, '第一章：黄槐的父亲失踪。')

  // 覆盖已有空行内容的旧章节：再次保存后同样被压缩。
  const legacy = await call(base, 'PUT', `/collections/${collection.id}/chapters/${chapterId}`, {
    content: '旧内容第一段\n\n旧内容第二段\n\n\n',
  })
  assert.equal(legacy.status, 200)
  assert.equal(legacy.data.chapter.content, '旧内容第一段\n旧内容第二段')
})
