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

function promptOf(messages) {
  if (!Array.isArray(messages)) return ''
  return messages
    .flatMap((message) => (Array.isArray(message.content) ? message.content : []))
    .map((block) => block.text || '')
    .join('\n')
}

function pickBlock(prompt, label) {
  const match = new RegExp(`【${label}】\\n([\\s\\S]*?)(?:\\n\\n【|$)`).exec(prompt)
  return match ? match[1].trim() : ''
}

test('润色：整章分段、选中段落与原文保护', async (t) => {
  const home = await mkdtemp(path.join(os.tmpdir(), 'wd-home-'))
  const library = await mkdtemp(path.join(os.tmpdir(), 'wd-library-'))
  const previousHome = process.env.DSH_HOME
  process.env.DSH_HOME = home

  const streamed = []
  const ctx = {
    get(name) {
      if (name === 'agentDefaultModel') {
        return { currentSelection: () => ({ provider: 'mock', model: 'm1' }) }
      }
      if (name === 'llm') {
        return {
          listProviders: () => [{ id: 'mock', name: 'Mock Provider' }],
          listModels: async () => [{ provider: 'mock', id: 'm1', name: 'Mock One' }],
          async *stream({ messages }) {
            const prompt = promptOf(messages)
            const chunk =
              pickBlock(prompt, '本次润色片段') ||
              pickBlock(prompt, '选中段落') ||
              pickBlock(prompt, '本章正文')
            streamed.push(chunk)
            yield { type: 'text-delta', text: `【润】${chunk}` }
            yield { type: 'finish', reason: { kind: 'stop' } }
          },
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
  const collection = await call(base, 'POST', '/collections', { name: '润色测试' })
  const collectionId = collection.data.collection.id
  const chapter = await call(base, 'POST', `/collections/${collectionId}/chapters`, { title: '雨夜' })
  const chapterId = chapter.data.chapter.id

  const paragraph = '雨声更密了，铁皮棚被敲得发响。'.repeat(45)
  const content = Array.from({ length: 5 }, (_, index) => `${index + 1}、${paragraph}`).join('\n\n')
  await call(base, 'PUT', `/collections/${collectionId}/chapters/${chapterId}`, { content })

  const whole = await call(base, 'POST', '/ai/polish', { collectionId, chapterId, mode: 'chapter' })
  assert.equal(whole.status, 200)
  assert.equal(whole.data.mode, 'chapter')
  assert.ok(whole.data.note.includes('段'))
  assert.equal(streamed.length >= 2, true)
  assert.equal((whole.data.text.match(/【润】/g) || []).length, streamed.length)
  assert.equal(whole.data.text.split(/\n{2,}/).length, 5)

  const selection = await call(base, 'POST', '/ai/polish', {
    collectionId,
    chapterId,
    mode: 'selection',
    text: '雨声更密了。',
  })
  assert.equal(selection.status, 200)
  assert.equal(selection.data.text, '【润】雨声更密了。')

  const tooLong = await call(base, 'POST', '/ai/polish', {
    collectionId,
    chapterId,
    mode: 'selection',
    text: '雨'.repeat(4001),
  })
  assert.equal(tooLong.status, 413)
})
