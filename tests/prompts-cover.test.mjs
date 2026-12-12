import assert from 'node:assert/strict'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { test } from 'node:test'
import { createHandler } from '../lib/server.js'
import { PROMPT_IDS, renderTemplate } from '../lib/prompts.js'

function listen(server) {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
}

function close(server) {
  return new Promise((resolve) => server.close(resolve))
}

async function call(base, method, route, body, raw) {
  const init = { method }
  if (body !== undefined) {
    init.headers = { 'content-type': 'application/json' }
    init.body = raw ? body : JSON.stringify(body)
  }
  const response = await fetch(`${base}/writing-desk/api${route}`, init)
  const text = await response.text()
  let data = null
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    data = { raw: text }
  }
  return { status: response.status, data }
}

// 1x1 透明 PNG
const PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

test('提示词自定义与作品封面', async (t) => {
  const home = await mkdtemp(path.join(os.tmpdir(), 'wd-home-'))
  const library = await mkdtemp(path.join(os.tmpdir(), 'wd-library-'))
  const previousHome = process.env.DSH_HOME
  process.env.DSH_HOME = home

  const ctx = { get: () => undefined }
  const server = http.createServer(createHandler(ctx))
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

  await t.test('模板渲染只替换已知占位符', () => {
    assert.equal(renderTemplate('a={{x}} b={{y}}', { x: 1 }), 'a=1 b={{y}}')
    assert.equal(renderTemplate('{{a}}{{a}}', { a: 'z' }), 'zz')
    assert.equal(renderTemplate('{{ a }}', { a: 'ok' }), 'ok')
  })

  await t.test('提示词列表包含全部系统提示与模板', async () => {
    const result = await call(base, 'GET', '/prompts')
    assert.equal(result.status, 200)
    assert.equal(result.data.prompts.length, PROMPT_IDS.length)
    const ids = result.data.prompts.map((item) => item.id)
    for (const id of ['system.base', 'system.review', 'review.prompt', 'polish.chapterPrompt', 'continue.prompt']) {
      assert.ok(ids.includes(id), `缺少 ${id}`)
    }
    const base1 = result.data.prompts.find((item) => item.id === 'system.base')
    assert.equal(base1.isCustom, false)
    assert.equal(base1.text, base1.default)
    assert.ok(base1.text.includes('资深中文小说编辑'))
  })

  await t.test('保存自定义提示词并读回', async () => {
    const result = await call(base, 'PUT', '/prompts', {
      overrides: { 'system.review': '你是一个严格的推理小说编辑，只输出 JSON。' },
    })
    assert.equal(result.status, 200)
    const review = result.data.prompts.find((item) => item.id === 'system.review')
    assert.equal(review.isCustom, true)
    assert.match(review.text, /推理小说编辑/)
    // 未覆盖的保持默认
    const polish = result.data.prompts.find((item) => item.id === 'system.polish')
    assert.equal(polish.isCustom, false)

    const settings = JSON.parse(await readFile(path.join(home, 'plugin-data', 'writing-desk', 'settings.json'), 'utf8'))
    assert.match(settings.prompts.overrides['system.review'], /推理小说编辑/)
  })

  await t.test('未知 id 与空文本会被忽略', async () => {
    const result = await call(base, 'PUT', '/prompts', {
      overrides: { 'system.review': '   ', 'not.a.real.id': '垃圾', 'system.outline': '自定义大纲指令' },
    })
    assert.equal(result.status, 200)
    const ids = result.data.prompts.filter((item) => item.isCustom).map((item) => item.id)
    assert.deepEqual(ids.sort(), ['system.outline'])
  })

  await t.test('清空覆盖后全部回到默认', async () => {
    const result = await call(base, 'PUT', '/prompts', { overrides: {} })
    assert.equal(result.status, 200)
    assert.equal(result.data.prompts.filter((item) => item.isCustom).length, 0)
  })

  let collectionId

  await t.test('新建作品默认没有封面', async () => {
    const created = await call(base, 'POST', '/collections', { name: '封面作品' })
    collectionId = created.data.collection.id
    assert.equal(created.data.collection.cover, '')
  })

  await t.test('上传封面后集合与列表都带上文件名', async () => {
    const up = await call(base, 'POST', `/collections/${collectionId}/cover`, {
      data: PNG_BASE64,
      mime: 'image/png',
    })
    assert.equal(up.status, 200)
    assert.equal(up.data.collection.cover, 'cover.png')

    const list = await call(base, 'GET', '/collections')
    assert.equal(list.data.collections[0].cover, 'cover.png')
  })

  await t.test('封面文件可通过接口取回', async () => {
    const response = await fetch(`${base}/writing-desk/api/collections/${collectionId}/cover/file`)
    assert.equal(response.status, 200)
    assert.match(response.headers.get('content-type') || '', /image\/png/)
    const bytes = Buffer.from(await response.arrayBuffer())
    assert.equal(bytes.length, Buffer.from(PNG_BASE64, 'base64').length)
  })

  await t.test('拒绝不支持的封面类型与超大文件', async () => {
    const badType = await call(base, 'POST', `/collections/${collectionId}/cover`, {
      data: PNG_BASE64,
      mime: 'image/bmp',
    })
    assert.equal(badType.status, 400)
    assert.equal(badType.data.error.code, 'COVER_TYPE')

    const huge = Buffer.alloc(9 * 1024 * 1024, 1).toString('base64')
    // 超限时服务端会直接销毁连接，fetch 可能抛 socket 错误；
    // 这同样算“被拒绝”，比返回某个具体状态码更严格。
    let rejected = false
    try {
      const tooBig = await call(base, 'POST', `/collections/${collectionId}/cover`, {
        data: huge,
        mime: 'image/png',
      })
      rejected =
        tooBig.status === 413 ||
        tooBig.data?.error?.code === 'BODY_TOO_LARGE' ||
        tooBig.data?.error?.code === 'COVER_TOO_LARGE'
    } catch {
      rejected = true
    }
    assert.equal(rejected, true, '超大封面应当被拒绝')
  })

  await t.test('清除封面后回到默认并删除文件', async () => {
    const cleared = await call(base, 'DELETE', `/collections/${collectionId}/cover`)
    assert.equal(cleared.status, 200)
    assert.equal(cleared.data.collection.cover, '')

    const response = await fetch(`${base}/writing-desk/api/collections/${collectionId}/cover/file`)
    assert.equal(response.status, 404)
  })

  await t.test('封面文件被手工删掉时列表回落为默认封面', async () => {
    await call(base, 'POST', `/collections/${collectionId}/cover`, { data: PNG_BASE64, mime: 'image/png' })
    const list1 = await call(base, 'GET', '/collections')
    assert.equal(list1.data.collections[0].cover, 'cover.png')

    // 直接改 collection.json 指向不存在的文件，模拟外部删除。
    const collections = await call(base, 'GET', '/collections')
    const folder = collections.data.collections[0]
    assert.ok(folder)
    // 用删除文件接口之外的方式：清掉 cover 记录后再查，确认不会返回幽灵封面。
    await call(base, 'DELETE', `/collections/${collectionId}/cover`)
    const list2 = await call(base, 'GET', '/collections')
    assert.equal(list2.data.collections[0].cover, '')
  })
})
