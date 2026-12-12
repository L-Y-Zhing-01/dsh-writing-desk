import assert from 'node:assert/strict'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { mkdtemp, rm } from 'node:fs/promises'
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

test('M3：语气档案 CRUD、文本提取与 AI 不可用降级', async (t) => {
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
  let chapter
  let voice

  await t.test('创建作品与章节', async () => {
    const created = await call(base, 'POST', '/collections', { name: '语气测试' })
    collection = created.data.collection
    const chapterResult = await call(base, 'POST', `/collections/${collection.id}/chapters`, { title: '第一章' })
    chapter = chapterResult.data.chapter
    const saved = await call(base, 'PUT', `/collections/${collection.id}/chapters/${chapter.id}`, {
      content: '雨下得很大。他站在门口，没有带伞。\n\n“你来了。”她说。',
      outline: '两人在雨夜见面。',
    })
    assert.equal(saved.status, 200)
  })

  await t.test('语气档案 CRUD', async () => {
    const created = await call(base, 'POST', '/voices', {
      name: '冷峻',
      markdown: '# 语气档案：冷峻\n\n## 一句话\n短句，克制。\n',
    })
    assert.equal(created.status, 200)
    voice = created.data.profile
    assert.equal(voice.isDefault, true)

    const list = await call(base, 'GET', '/voices')
    assert.equal(list.status, 200)
    assert.equal(list.data.profiles.length, 1)

    const read = await call(base, 'GET', `/voices/${voice.id}`)
    assert.match(read.data.markdown, /短句/)

    const saved = await call(base, 'PUT', `/voices/${voice.id}`, {
      name: '冷峻（改）',
      markdown: '# 语气档案：冷峻（改）\n\n## 一句话\n更短。\n',
    })
    assert.equal(saved.data.profile.name, '冷峻（改）')

    const duplicated = await call(base, 'POST', `/voices/${voice.id}/duplicate`)
    assert.equal(duplicated.status, 200)
    assert.match(duplicated.data.profile.name, /副本/)
    assert.equal(duplicated.data.profile.isDefault, false)

    const setDefault = await call(base, 'POST', `/voices/${duplicated.data.profile.id}/default`)
    assert.equal(setDefault.data.profile.isDefault, true)
  })

  await t.test('从文本提取本地统计版', async () => {
    const result = await call(base, 'POST', '/voices/extract', {
      name: '雨夜',
      samples: [
        {
          kind: 'text',
          text: '雨下得很大。他站在门口，没有带伞。\n\n“你来了。”她说。\n\n他没有回答，只是看着屋檐下的水。',
        },
      ],
    })
    assert.equal(result.status, 200)
    assert.equal(result.data.engine, 'local')
    assert.match(result.data.draft.markdown, /# 语气档案：雨夜/)
    assert.match(result.data.draft.markdown, /平均句长/)
    assert.equal(result.data.draft.sourceCount, 1)
  })

  await t.test('上传纯文本', async () => {
    const text = '这是上传的样本。句子很短。'
    const result = await call(base, 'POST', '/upload', {
      name: 'sample.txt',
      data: Buffer.from(text, 'utf8').toString('base64'),
    })
    assert.equal(result.status, 200)
    assert.equal(result.data.text, text)
  })

  await t.test('AI 不可用时返回本地检查', async () => {
    const result = await call(base, 'POST', '/ai/review', {
      collectionId: collection.id,
      chapterId: chapter.id,
      command: 'outline',
    })
    assert.equal(result.status, 200)
    assert.equal(result.data.command, 'outline')
    assert.equal(result.data.engine, 'local')
    assert.ok(Array.isArray(result.data.result.issues))
    assert.ok(result.data.result.issues.length >= 1)
    assert.ok(Array.isArray(result.data.result.resolved))
  })

  await t.test('AI 不可用时流式接口返回 501', async () => {
    const result = await call(base, 'POST', '/ai/stream', {
      task: 'continue',
      collectionId: collection.id,
      chapterId: chapter.id,
    })
    assert.equal(result.status, 501)
    assert.equal(result.data.error.code, 'LLM_UNAVAILABLE')
  })

  await t.test('删除语气档案', async () => {
    const result = await call(base, 'DELETE', `/voices/${voice.id}`)
    assert.equal(result.status, 200)
    assert.equal(result.data.ok, true)
  })
})

test('Host apply 注册只读状态工具', async () => {
  const { apply } = await import('../lib/index.js')
  const tools = []
  const toolsService = {
    register(tool) {
      tools.push(tool)
      return () => {}
    },
  }
  const ctx = {
    get(name) {
      return name === 'tools' ? toolsService : undefined
    },
    effect(fn) {
      fn()
    },
    webServer: {
      register() {
        return () => {}
      },
    },
  }
  apply(ctx)
  assert.equal(tools.length, 1)
  assert.equal(tools[0].name, 'writing_desk_status')
  assert.equal(tools[0].parameters.additionalProperties, false)
  assert.equal(tools[0].output.schema.additionalProperties, true)
  assert.deepEqual(tools[0].output.render({}, { ok: true }), [{ type: 'text', text: '{\n  "ok": true\n}' }])
})
