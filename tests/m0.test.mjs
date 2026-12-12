import assert from 'node:assert/strict'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { test } from 'node:test'
import { createHandler } from '../lib/server.js'

function listen(server) {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
}

function close(server) {
  return new Promise((resolve) => server.close(resolve))
}

test('M0：Host API、静态页与写作库读写', async (t) => {
  const home = await mkdtemp(path.join(os.tmpdir(), 'wd-home-'))
  const library = await mkdtemp(path.join(os.tmpdir(), 'wd-library-'))
  const previousHome = process.env.DSH_HOME
  process.env.DSH_HOME = home

  const ctx = {
    get(name) {
      if (name !== 'directoryPicker') return undefined
      return {
        capability() {
          return { kind: 'native', pick: async () => library }
        },
      }
    },
  }

  const server = http.createServer(createHandler(ctx))
  await listen(server)
  const port = server.address().port
  const base = `http://127.0.0.1:${port}`

  t.after(async () => {
    await close(server)
    await rm(home, { recursive: true, force: true })
    await rm(library, { recursive: true, force: true })
    if (previousHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previousHome
  })

  await t.test('ping 返回版本与就绪状态', async () => {
    const response = await fetch(`${base}/writing-desk/api/ping`)
    assert.equal(response.status, 200)
    const body = await response.json()
    assert.equal(body.ok, true)
    assert.equal(body.name, 'writing-desk')
    assert.equal(body.base, '/writing-desk')
    assert.ok(body.version)
  })

  await t.test('静态页可访问且包含写作台', async () => {
    const response = await fetch(`${base}/writing-desk/`)
    assert.equal(response.status, 200)
    assert.match(response.headers.get('content-type') || '', /text\/html/)
    const html = await response.text()
    assert.match(html, /写作台/)
    assert.match(html, /id="root"/)
  })

  await t.test('默认设置包含插件数据目录', async () => {
    const response = await fetch(`${base}/writing-desk/api/settings`)
    assert.equal(response.status, 200)
    const body = await response.json()
    assert.equal(body.settings.libraryRoot, '')
    assert.ok(body.paths.settingsFile.startsWith(home))
    assert.ok(body.defaultRoot)
  })

  await t.test('保存根目录会创建并验证可写', async () => {
    const response = await fetch(`${base}/writing-desk/api/settings`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ libraryRoot: library }),
    })
    assert.equal(response.status, 200)
    const body = await response.json()
    assert.equal(body.validation.ok, true)
    assert.equal(body.settings.libraryRoot, path.resolve(library))

    const settingsFile = path.join(home, 'plugin-data', 'writing-desk', 'settings.json')
    const saved = JSON.parse(await readFile(settingsFile, 'utf8'))
    assert.equal(saved.libraryRoot, path.resolve(library))
    assert.equal(saved.schemaVersion, 1)
  })

  await t.test('写入连接测试文件', async () => {
    const response = await fetch(`${base}/writing-desk/api/library/test-write`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ path: library }),
    })
    assert.equal(response.status, 200)
    const body = await response.json()
    assert.equal(body.ok, true)
    assert.ok(body.file.includes('写作台连接测试'))
    const info = await stat(body.file)
    assert.equal(info.isFile(), true)
    const content = await readFile(body.file, 'utf8')
    assert.match(content, /写作台连接测试成功/)
  })

  await t.test('目录选择器返回所选路径', async () => {
    const response = await fetch(`${base}/writing-desk/api/library/pick`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    })
    assert.equal(response.status, 200)
    const body = await response.json()
    assert.equal(body.kind, 'native')
    assert.equal(body.path, library)
  })

  await t.test('拒绝磁盘根目录', async () => {
    const driveRoot = path.parse(library).root
    const response = await fetch(`${base}/writing-desk/api/library/validate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ path: driveRoot }),
    })
    assert.equal(response.status, 400)
    const body = await response.json()
    assert.equal(body.error.code, 'ROOT_IS_DRIVE')
  })

  await t.test('拒绝跨源 POST', async () => {
    const response = await fetch(`${base}/writing-desk/api/library/validate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'http://evil.test' },
      body: JSON.stringify({ path: library }),
    })
    assert.equal(response.status, 403)
    const body = await response.json()
    assert.equal(body.error.code, 'BAD_ORIGIN')
  })

  await t.test('拒绝路径穿越', async () => {
    const response = await fetch(`${base}/writing-desk/%2e%2e%5cpackage.json`)
    assert.equal(response.status, 403)
  })
})