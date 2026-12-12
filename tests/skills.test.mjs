import assert from 'node:assert/strict'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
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

test('审核技能自定义与 DSH 模型池', async (t) => {
  const home = await mkdtemp(path.join(os.tmpdir(), 'wd-home-'))
  const library = await mkdtemp(path.join(os.tmpdir(), 'wd-library-'))
  const previousHome = process.env.DSH_HOME
  process.env.DSH_HOME = home

  const ctx = {
    get(name) {
      if (name === 'agentDefaultModel') {
        return { currentSelection: () => ({ provider: 'mock', model: 'm1' }) }
      }
      if (name === 'llm') {
        return {
          listProviders: () => [
            { id: 'mock', name: 'Mock Provider' },
            { id: 'local', name: '本地模型' },
          ],
          listModels: async (provider) =>
            provider === 'mock'
              ? [{ provider: 'mock', id: 'm1', name: 'Mock One' }]
              : [{ provider: 'local', id: 'l1', name: 'Local One' }],
        }
      }
      return undefined
    },
  }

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

  let defaults

  await t.test('模型池来自 DSH providers，含本地模型', async () => {
    const result = await call(base, 'GET', '/models')
    assert.equal(result.status, 200)
    assert.equal(result.data.providers.length, 2)
    const local = result.data.providers.find((item) => item.id === 'local')
    assert.equal(local.models[0].id, 'l1')
    assert.deepEqual(result.data.defaultModel, { provider: 'mock', model: 'm1' })
  })

  await t.test('默认 7 个技能与默认模型', async () => {
    const result = await call(base, 'GET', '/skills')
    assert.equal(result.status, 200)
    assert.equal(result.data.skills.length, 7)
    assert.equal(result.data.skills[0].id, 'voice')
    assert.equal(result.data.skills[0].label, '语气检查')
    assert.equal(result.data.skills[0].isCustom, false)
    const polish = result.data.skills.find((item) => item.id === 'polish')
    assert.ok(polish)
    assert.equal(polish.label, '润色本章')
    assert.equal(polish.isCustom, false)
    const continuation = result.data.skills.find((item) => item.id === 'continue')
    assert.ok(continuation)
    assert.equal(continuation.label, '续写本章')
    assert.ok(continuation.instruction.length > 10)
    assert.deepEqual(result.data.defaultModel, { provider: 'mock', model: 'm1' })
    defaults = result.data.defaults
  })

  await t.test('保存自定义名称、指令与技能模型，不影响默认值', async () => {
    const skills = defaults.map((skill) =>
      skill.id === 'voice'
        ? {
            ...skill,
            label: '我的语气检查',
            instruction: '自定义检查：只挑最像 AI 的句子。',
            model: { provider: 'local', model: 'l1' },
          }
        : skill,
    )
    const result = await call(base, 'PUT', '/skills', {
      skills,
      globalModel: { provider: 'mock', model: 'm1' },
    })
    assert.equal(result.status, 200)
    const voice = result.data.skills.find((item) => item.id === 'voice')
    assert.equal(voice.label, '我的语气检查')
    assert.equal(voice.isCustom, true)
    assert.deepEqual(voice.model, { provider: 'local', model: 'l1' })
    assert.deepEqual(result.data.globalModel, { provider: 'mock', model: 'm1' })

    const settings = JSON.parse(await readFile(path.join(home, 'plugin-data', 'writing-desk', 'settings.json'), 'utf8'))
    assert.equal(settings.reviewSkills.overrides.voice.label, '我的语气检查')
    assert.deepEqual(settings.reviewSkills.globalModel, { provider: 'mock', model: 'm1' })
  })

  await t.test('恢复默认会移除 override', async () => {
    const result = await call(base, 'PUT', '/skills', {
      skills: defaults,
      globalModel: { provider: '', model: '' },
    })
    assert.equal(result.status, 200)
    const voice = result.data.skills.find((item) => item.id === 'voice')
    assert.equal(voice.isCustom, false)
    assert.equal(voice.label, '语气检查')
    const settings = JSON.parse(await readFile(path.join(home, 'plugin-data', 'writing-desk', 'settings.json'), 'utf8'))
    assert.equal(Object.keys(settings.reviewSkills.overrides).length, 0)
  })

  await t.test('润色接口独立于审核命令，缺模型时给出提示', async () => {
    const collection = await call(base, 'POST', '/collections', { name: '润色测试' })
    const collectionId = collection.data.collection.id
    const chapter = await call(base, 'POST', `/collections/${collectionId}/chapters`, { title: '雨夜' })
    const chapterId = chapter.data.chapter.id
    await call(base, 'PUT', `/collections/${collectionId}/chapters/${chapterId}`, { content: '雨声更密了。' })

    const rejected = await call(base, 'POST', '/ai/review', { collectionId, chapterId, command: 'polish' })
    assert.equal(rejected.status, 400)
    const rejectedContinue = await call(base, 'POST', '/ai/review', {
      collectionId,
      chapterId,
      command: 'continue',
    })
    assert.equal(rejectedContinue.status, 400)

    const missing = await call(base, 'POST', '/ai/polish', { collectionId, chapterId, mode: 'chapter' })
    assert.equal(missing.status, 501)
    assert.match(missing.data.error.message, /模型/)

    const empty = await call(base, 'POST', '/ai/polish', {
      collectionId,
      chapterId,
      mode: 'selection',
      text: '   ',
    })
    assert.equal(empty.status, 400)
  })
})