import { findCollection, readOutline } from './collections.js'
import { getChapter, readChapterFiles, readChapterIndex } from './chapters.js'
import { readCanon } from './canon.js'
import { AppError } from './errors.js'
import { readDefaultVoiceMarkdown, readVoiceMarkdown } from './voices.js'
import { analyzeText, buildLocalMarkdown } from './voice-analysis.js'
import { countWords } from './wordcount.js'
import { readSettings } from './settings.js'
import { buildSystemPrompt, promptResolver, renderTemplate } from './prompts.js'
import {
  CHECK_SKILL_IDS,
  DEFAULT_REVIEW_SKILLS,
  effectiveReviewSkills,
  resolveGlobalSelection,
  resolveReviewSelection,
} from './review-skills.js'

export function parseJsonLoose(raw) {
  if (typeof raw !== 'string') return undefined
  let text = raw.trim()
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i)
  if (fenced) text = fenced[1].trim()
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) return undefined
  try {
    return JSON.parse(text.slice(start, end + 1))
  } catch {
    return undefined
  }
}

function routeOf(ctx, preferred) {
  if (preferred && typeof preferred.provider === 'string' && typeof preferred.model === 'string' && preferred.provider && preferred.model) {
    return { provider: preferred.provider, model: preferred.model }
  }
  const model = typeof ctx?.get === 'function' ? ctx.get('agentDefaultModel') : undefined
  try {
    const selection = model?.currentSelection?.()
    if (selection && typeof selection.provider === 'string' && typeof selection.model === 'string') {
      return { provider: selection.provider, model: selection.model }
    }
  } catch {
    /* fall through */
  }
  return null
}

export function createAiEngine(ctx, preferred) {
  const llm = typeof ctx?.get === 'function' ? ctx.get('llm') : undefined
  const route = routeOf(ctx, preferred)

  function available() {
    return Boolean(llm && route && typeof llm.stream === 'function')
  }

  async function* stream({ system, prompt, maxTokens = 3000, temperature = 0.8, signal }) {
    if (!llm || typeof llm.stream !== 'function') {
      throw new AppError('LLM_UNAVAILABLE', '当前环境没有可用的模型服务', 501)
    }
    if (!route) throw new AppError('MODEL_UNAVAILABLE', '没有读到 DSH 的默认模型', 501)

    let sawDelta = false
    let fallback = ''
    for await (const chunk of llm.stream({
      provider: route.provider,
      model: route.model,
      system,
      maxTokens,
      temperature,
      messages: [{ role: 'user', content: [{ type: 'text', text: prompt }] }],
      ...(signal ? { signal } : {}),
    })) {
      if (chunk?.type === 'text-delta' && chunk.text) {
        sawDelta = true
        yield chunk.text
      } else if (chunk?.type === 'block-end' && chunk.block?.type === 'text' && !sawDelta) {
        fallback += chunk.block.text
      } else if (chunk?.type === 'finish' && chunk.reason) {
        if (chunk.reason.kind === 'error' || chunk.reason.kind === 'aborted') {
          throw new AppError('LLM_FAILED', chunk.reason.failure?.message || `模型返回 ${chunk.reason.kind}`, 502)
        }
      }
    }
    if (!sawDelta && fallback) yield fallback
  }

  async function complete({ system, prompt, maxTokens = 3000, temperature = 0.8, signal }) {
    let text = ''
    for await (const delta of stream({ system, prompt, maxTokens, temperature, signal })) {
      text += delta
    }
    if (!text.trim()) throw new AppError('LLM_EMPTY', '模型没有返回内容', 502)
    return text
  }

  return { available, route, stream, complete }
}

function clip(text, max, promptFor) {
  const value = String(text || '').trim()
  if (value.length <= max) return value
  const marker = promptFor ? promptFor('block.truncated') : '\n…（已截断）'
  return `${value.slice(0, max)}${marker}`
}

export async function loadWritingContext(root, { collectionId, chapterId }) {
  if (!collectionId) throw new AppError('COLLECTION_REQUIRED', '请先选择作品集合')
  const { collection, dir } = await findCollection(root, collectionId)
  const outline = await readOutline(root, collectionId)
  const index = await readChapterIndex(dir)
  const position = index.chapters.findIndex((item) => item.id === chapterId)
  const current = chapterId ? await getChapter(root, collectionId, chapterId) : null
  const previousMeta = position > 0 ? index.chapters[position - 1] : null
  const previousFiles = previousMeta ? await readChapterFiles(dir, index, previousMeta.id) : null
  const previousText = previousFiles?.content || ''
  const previousOutline = previousFiles?.outline || ''

  const characters = await readCanon(root, collectionId, 'characters')
  const world = await readCanon(root, collectionId, 'world')
  const foreshadow = await readCanon(root, collectionId, 'foreshadow')

  let voice = null
  if (collection.voiceId) voice = await readVoiceMarkdown(root, collection.voiceId)
  if (!voice) voice = (await readDefaultVoiceMarkdown(root))?.markdown || null

  return {
    collection,
    outline,
    chapter: current?.chapter || null,
    chapterIndex: index.chapters,
    position,
    previous: previousMeta ? { meta: previousMeta, text: previousText, outline: previousOutline } : null,
    characters: characters.data.items || [],
    world: world.data.items || [],
    foreshadow: foreshadow.data.items || [],
    voice,
  }
}

function foreshadowLine(item, promptFor) {
  const status = item.status === 'paid' ? '已回收' : item.status === 'planted' ? '已埋未回收' : '待埋'
  const refs = [
    item.plantedChapterId ? `埋于 ${item.plantedChapterId}` : '',
    item.payoffChapterId ? `收于 ${item.payoffChapterId}` : '',
    Array.isArray(item.chapterIds) && item.chapterIds.length ? `关联 ${item.chapterIds.join(',')}` : '',
  ]
    .filter(Boolean)
    .join('；')
  return `- id=${item.id || ''}｜${item.title || '伏笔'}｜${status}${refs ? `｜${refs}` : ''}｜${clip(item.detail || '', 120, promptFor)}`
}

function contextBlocks(context, promptFor) {
  const blocks = []
  blocks.push(
    renderTemplate(promptFor('block.collection'), {
      name: context.collection.name,
      genre: context.collection.genre ? `（${context.collection.genre}）` : '',
    }),
  )
  if (context.collection.logline) {
    blocks.push(renderTemplate(promptFor('block.logline'), { logline: context.collection.logline }))
  }
  if (context.outline) {
    blocks.push(renderTemplate(promptFor('block.outline'), { outline: clip(context.outline, 2500, promptFor) }))
  }
  if (context.chapter?.outline) {
    blocks.push(
      renderTemplate(promptFor('block.chapterOutline'), {
        outline: clip(context.chapter.outline, 1800, promptFor),
      }),
    )
  } else {
    blocks.push(promptFor('block.chapterOutlineEmpty'))
  }
  if (context.chapter?.content) {
    blocks.push(
      renderTemplate(promptFor('block.chapterBody'), {
        content: clip(context.chapter.content.slice(-2400), 2400, promptFor),
      }),
    )
  }
  if (context.previous?.outline) {
    blocks.push(
      renderTemplate(promptFor('block.previousOutline'), {
        outline: clip(context.previous.outline, 1200, promptFor),
      }),
    )
  }
  if (context.previous?.text) {
    blocks.push(
      renderTemplate(promptFor('block.previousBody'), {
        content: clip(context.previous.text.slice(-1600), 1600, promptFor),
      }),
    )
  }
  if (context.characters.length) {
    blocks.push(
      renderTemplate(promptFor('block.characters'), {
        list: context.characters
          .slice(0, 14)
          .map((item) => {
            const meta = [
              item.role || '角色',
              item.group ? `分组：${item.group}` : '',
              item.goal ? `目标：${item.goal}` : '',
              item.skills ? `技能：${item.skills}` : '',
            ]
              .filter(Boolean)
              .join('，')
            return `${item.name || '未命名'}（${meta}）：${clip(item.personality || item.background || '', 140, promptFor)}`
          })
          .join('\n'),
      }),
    )
  }
  if (context.world.length) {
    blocks.push(
      renderTemplate(promptFor('block.world'), {
        list: context.world
          .slice(0, 12)
          .map((item) => {
            const meta = [item.category || '设定', item.group ? `分组：${item.group}` : ''].filter(Boolean).join('，')
            return `${item.title || '设定'}（${meta}）：${clip(item.content || '', 160, promptFor)}`
          })
          .join('\n'),
      }),
    )
  }
  if (context.foreshadow.length) {
    blocks.push(
      renderTemplate(promptFor('block.foreshadow'), {
        list: context.foreshadow
          .slice(0, 30)
          .map((item) => foreshadowLine(item, promptFor))
          .join('\n'),
      }),
    )
  }
  if (context.voice) {
    blocks.push(renderTemplate(promptFor('block.voice'), { voice: clip(context.voice, 2600, promptFor) }))
  }
  return blocks.join('\n\n')
}

function reviewPrompt(command, context, skill, promptFor) {
  const content = context.chapter?.content || ''
  const template = promptFor('review.prompt')
  const body = renderTemplate(template, {
    context: contextBlocks(context, promptFor),
    content: clip(content, 9000, promptFor),
    instruction: skill.instruction,
  })
  const extra = renderTemplate(
    command === 'foreshadow' ? promptFor('review.foreshadowExtra') : promptFor('review.plainExtra'),
    {},
  )
  // 顺序沿用原实现：JSON 骨架 → 附加要求 → issues 条数限制。
  return [body, extra, promptFor('review.issuesRule')].filter(Boolean).join('\n\n')
}

function normalizeReview(parsed) {
  const issues = Array.isArray(parsed?.issues)
    ? parsed.issues
        .slice(0, 8)
        .map((item) => ({
          severity: item.severity === 'error' || item.severity === 'info' ? item.severity : 'warn',
          excerpt: clip(item.excerpt || '', 120),
          problem: String(item.problem || '').trim(),
          advice: String(item.advice || '').trim(),
        }))
        .filter((item) => item.problem || item.advice)
    : []
  const resolved = Array.isArray(parsed?.resolved)
    ? parsed.resolved
        .slice(0, 12)
        .map((item) => ({ id: String(item.id || ''), evidence: clip(item.evidence || '', 120) }))
        .filter((item) => item.id)
    : []
  const fresh = Array.isArray(parsed?.new)
    ? parsed.new
        .slice(0, 6)
        .map((item) => ({
          title: clip(item.title || '', 40),
          detail: clip(item.detail || '', 160),
          evidence: clip(item.evidence || '', 120),
        }))
        .filter((item) => item.title)
    : []
  return {
    score: Math.min(100, Math.max(0, Math.round(Number(parsed?.score) || 0))),
    summary: String(parsed?.summary || '').trim(),
    issues,
    resolved,
    new: fresh,
  }
}

function localReview(command, context, words, skill) {
  const content = context.chapter?.content || ''
  const outline = context.chapter?.outline || ''
  const issues = []
  const resolved = []
  const fresh = []

  if (command === 'voice') {
    if (!context.voice) {
      issues.push({ severity: 'warn', excerpt: '', problem: '还没有可用的语气档案。', advice: '先在「语气档案」里从自己的文章提取一份，再执行语气检查。' })
    } else {
      const stats = analyzeText(content)
      if (stats.avgSentence > 30) {
        issues.push({ severity: 'warn', excerpt: '', problem: `平均句长约 ${stats.avgSentence} 字，长句偏多。`, advice: '挑几句拆开，或把部分从句改成独立短句。' })
      }
      if (stats.dialogueRatio < 5 && content.length > 600) {
        issues.push({ severity: 'info', excerpt: '', problem: '这一章几乎没有对话。', advice: '如果语气档案偏克制，可以保留；否则用一句对话打破纯叙述。' })
      }
    }
  }

  if (command === 'outline') {
    if (!outline) {
      issues.push({ severity: 'error', excerpt: '', problem: '本章还没有章纲。', advice: '先补章纲，或在章纲区用「从正文提取」生成后再校对。' })
    }
    if (words < 200) {
      issues.push({ severity: 'warn', excerpt: '', problem: `正文只有 ${words} 字，章纲里的转折和钩子可能还没展开。`, advice: '先把本章目标写完整，再检查是否覆盖章纲。' })
    }
    if (outline && content) {
      const terms = outline
        .split(/[，。；、\n]/)
        .map((item) => item.trim())
        .filter((item) => item.length >= 2 && item.length <= 12)
        .slice(0, 6)
      const missing = terms.filter((term) => !content.includes(term))
      if (missing.length >= 2) {
        issues.push({
          severity: 'warn',
          excerpt: '',
          problem: `章纲里的这些点在正文中没有对应：${missing.join('、')}`,
          advice: '确认是正文漏写，还是实际写作时改了思路；若改了，回来更新章纲。',
        })
      }
    }
  }

  if (command === 'continuity') {
    const named = context.characters.filter((item) => item.name)
    if (named.length === 0) {
      issues.push({ severity: 'info', excerpt: '', problem: '还没有登记角色资料。', advice: '至少把本章出场角色加入右列「角色」，后续才能检查一致性。' })
    } else {
      const absent = named.filter((item) => !content.includes(item.name))
      if (absent.length === named.length) {
        issues.push({ severity: 'info', excerpt: '', problem: '本章正文没有出现已登记角色的姓名。', advice: '如果是代称或群像，可以忽略；否则检查是否有角色被写丢。' })
      }
    }
  }

  if (command === 'deai') {
    const patterns = [
      { re: /他知道[，,]/g, text: '“他知道，”式解释' },
      { re: /她明白[，,]/g, text: '“她明白，”式解释' },
      { re: /仿佛整个世界/g, text: '空泛的“整个世界”比喻' },
      { re: /不禁/g, text: '“不禁”这类陈词' },
      { re: /缓缓/g, text: '“缓缓”这类动作套话' },
      { re: /心中五味杂陈/g, text: '总结式情绪' },
      { re: /这一刻[，,]/g, text: '“这一刻”式煽情' },
    ]
    for (const item of patterns) {
      const match = content.match(item.re)
      if (match) {
        issues.push({
          severity: 'warn',
          excerpt: '',
          problem: `发现 ${match.length} 处${item.text}。`,
          advice: '改成具体动作、可观察的细节，或直接删掉解释。',
        })
      }
    }
  }

  if (command === 'foreshadow') {
    const open = context.foreshadow.filter((item) => item.status !== 'paid')
    for (const item of open) {
      if (item.title && content.includes(item.title)) {
        resolved.push({ id: item.id, evidence: `正文出现「${item.title}」` })
      }
    }
    if (open.length === 0) {
      issues.push({ severity: 'info', excerpt: '', problem: '资料里没有未回收伏笔。', advice: '如果本章埋了新伏笔，记得在右列「伏笔」登记并关联本章。' })
    } else if (resolved.length === 0) {
      issues.push({
        severity: 'info',
        excerpt: '',
        problem: `还有 ${open.length} 条未回收伏笔，本章没有明显推进。`,
        advice: '挑一条与本章情境最近的，用一个动作或一句对话轻轻带一下。',
      })
    }
  }

  const score = Math.max(20, 100 - issues.filter((item) => item.severity === 'error').length * 35 - issues.filter((item) => item.severity === 'warn').length * 15)
  return {
    score,
    summary: `${skill.label}：本地规则检查，只做结构与关键词判断，不能替代编辑审读。`,
    issues,
    resolved,
    new: fresh,
  }
}

export async function reviewChapter(root, ctx, body) {
  const command = typeof body?.command === 'string' ? body.command : ''
  if (!CHECK_SKILL_IDS.includes(command)) throw new AppError('UNKNOWN_COMMAND', '未知的检查命令')
  const settings = await readSettings()
  const promptFor = promptResolver(settings)
  const skill = effectiveReviewSkills(settings).find((item) => item.id === command)
  if (!skill) throw new AppError('UNKNOWN_COMMAND', '未知的检查命令')
  const selection = resolveReviewSelection(settings, command)
  const context = await loadWritingContext(root, body)
  const words = countWords(context.chapter?.content || '', {
    countPunctuation: settings.writing.countPunctuation,
  })
  const local = localReview(command, context, words, skill)
  const engine = createAiEngine(ctx, selection)

  if (!engine.available()) {
    return { command, skillLabel: skill.label, engine: 'local', model: '', result: local, note: '模型不可用，返回本地规则检查。' }
  }

  try {
    const raw = await engine.complete({
      system: buildSystemPrompt(promptFor, 'system.review'),
      prompt: reviewPrompt(command, context, skill, promptFor),
      maxTokens: 2000,
      temperature: 0.35,
    })
    const parsed = parseJsonLoose(raw)
    if (!parsed) {
      return {
        command,
        skillLabel: skill.label,
        engine: 'local',
        model: engine.route?.model || '',
        result: local,
        note: '模型输出无法解析，返回本地规则检查。',
      }
    }
    return { command, skillLabel: skill.label, engine: 'llm', model: engine.route?.model || '', result: normalizeReview(parsed), note: '' }
  } catch (error) {
    return {
      command,
      skillLabel: skill.label,
      engine: 'local',
      model: engine.route?.model || '',
      result: local,
      note: `模型检查失败：${error.message}`,
    }
  }
}

function stripFence(raw) {
  const value = String(raw || '').trim()
  const fenced = value.match(/^```[a-z]*\s*\n([\s\S]*?)\n```$/i)
  return (fenced ? fenced[1] : value).trim()
}

function polishPrompt(mode, context, skill, target, promptFor) {
  const chapterText = context.chapter?.content || ''
  if (mode === 'selection') {
    return renderTemplate(promptFor('polish.selectionPrompt'), {
      context: contextBlocks(context, promptFor),
      chapter: clip(chapterText, 9000, promptFor),
      target: clip(target, 5000, promptFor),
      instruction: skill.instruction,
    })
  }
  return renderTemplate(promptFor('polish.chapterPrompt'), {
    context: contextBlocks(context, promptFor),
    chapter: clip(chapterText, 12000, promptFor),
    instruction: skill.instruction,
  })
}

function polishChunkPrompt(context, skill, chunk, promptFor) {
  return renderTemplate(promptFor('polish.chunkPrompt'), {
    context: contextBlocks(context, promptFor),
    chunk: clip(chunk, 4000, promptFor),
    instruction: skill.instruction,
  })
}

/** 只按段落边界切，保证合并回来时空行结构不变。正文一段一行。 */
function splitChapterForPolish(text, max = 2400) {
  const paragraphs = String(text)
    .split(/\n+/)
    .map((item) => item.trim())
    .filter(Boolean)
  if (paragraphs.length <= 1) return [String(text).trim()]
  const chunks = []
  let current = ''
  for (const paragraph of paragraphs) {
    if (!current) current = paragraph
    else if (current.length + 2 + paragraph.length <= max) current = `${current}\n\n${paragraph}`
    else {
      chunks.push(current)
      current = paragraph
    }
  }
  if (current) chunks.push(current)
  return chunks
}

/** 润色：mode=chapter 润色整章，mode=selection 只润色选中的段落。 */
export async function polishText(root, ctx, body) {
  const mode = body?.mode === 'selection' ? 'selection' : 'chapter'
  const settings = await readSettings()
  const promptFor = promptResolver(settings)
  const skill = effectiveReviewSkills(settings).find((item) => item.id === 'polish')
  if (!skill) throw new AppError('UNKNOWN_COMMAND', '润色技能不可用')
  const context = await loadWritingContext(root, body)
  const chapterText = context.chapter?.content || ''
  const target = mode === 'selection' ? String(body?.text ?? '').trim() : chapterText.trim()
  if (!target) {
    throw new AppError('EMPTY_TEXT', mode === 'selection' ? '请先选中要润色的段落' : '这一章还没有正文')
  }
  if (mode === 'selection' && target.length > 4000) {
    throw new AppError('TEXT_TOO_LONG', '选中的内容太长，请分段润色', 413)
  }

  const engine = createAiEngine(ctx, resolveReviewSelection(settings, 'polish'))
  if (!engine.available()) {
    throw new AppError('LLM_UNAVAILABLE', '润色需要可用的模型，请先在「设置 → 审核技能与模型」里配置模型。', 501)
  }

  const system = buildSystemPrompt(promptFor, 'system.polish')
  const chunks = mode === 'chapter' ? splitChapterForPolish(target) : [target]
  if (chunks.length === 1) {
    const raw = await engine.complete({
      system,
      prompt: polishPrompt(mode, context, skill, target, promptFor),
      maxTokens:
        mode === 'selection'
          ? Math.min(6000, Math.max(800, target.length * 2))
          : Math.min(4000, Math.max(1200, Math.round(target.length * 1.8))),
      temperature: 0.45,
    })
    const text = stripFence(raw)
    if (!text) throw new AppError('LLM_EMPTY', '模型没有返回润色结果', 502)
    return { mode, text, skillLabel: skill.label, engine: 'llm', model: engine.route?.model || '', note: '' }
  }

  const parts = []
  for (const chunk of chunks) {
    const raw = await engine.complete({
      system,
      prompt: polishChunkPrompt(context, skill, chunk, promptFor),
      maxTokens: Math.min(4000, Math.max(900, Math.round(chunk.length * 1.8))),
      temperature: 0.45,
    })
    const text = stripFence(raw)
    if (!text) throw new AppError('LLM_EMPTY', '模型没有返回润色结果', 502)
    parts.push(text)
  }
  return {
    mode,
    text: parts.join('\n\n'),
    skillLabel: skill.label,
    engine: 'llm',
    model: engine.route?.model || '',
    note: `分 ${chunks.length} 段润色`,
  }
}

export async function buildContinueRequest(root, body) {
  const context = await loadWritingContext(root, body)
  const settings = await readSettings()
  const promptFor = promptResolver(settings)
  const skill = effectiveReviewSkills(settings).find((item) => item.id === 'continue')
  const currentWords = countWords(context.chapter?.content || '', {
    countPunctuation: settings.writing.countPunctuation,
  })
  const targetWords = Math.min(12000, Math.max(500, Number(body.targetWords) || 3000))
  const remaining = Math.max(200, targetWords - currentWords)
  const direction = String(body.instruction || '').trim()
  const finishKey =
    currentWords >= targetWords
      ? 'continue.finishReached'
      : currentWords === 0
        ? 'continue.finishEmpty'
        : 'continue.finishMiddle'
  // 收束说明与输出格式要求原文是同一段里的两句话，这里合并回一段以保持语义。
  const finishNote = [promptFor(finishKey).trim(), promptFor('continue.outputRule').trim()]
    .filter(Boolean)
    .join(' ')

  const budget = renderTemplate(promptFor('continue.budget'), {
    targetWords,
    currentWords,
    remaining,
  })
  const directionBlock = direction
    ? renderTemplate(promptFor('continue.directionGiven'), {
        direction: clip(direction, 800, promptFor),
      })
    : promptFor('continue.directionDefault')

  const prompt = renderTemplate(promptFor('continue.prompt'), {
    context: contextBlocks(context, promptFor),
    budget,
    direction: directionBlock,
    instruction: skill?.instruction ? `【续写要求】${skill.instruction}` : '',
    finishNote,
  })
    .replace(/\n{3,}/g, '\n\n')
    .trim()

  return {
    system: buildSystemPrompt(promptFor, 'system.continue'),
    prompt,
    maxTokens: Math.min(7000, Math.max(800, Math.round(remaining * 1.7))),
    temperature: 0.85,
    contextChars: prompt.length,
    targetWords,
    currentWords,
    remaining,
    context,
  }
}

function localOutline(content) {
  const paragraphs = String(content || '')
    .split(/\n+/g)
    .map((item) => item.trim())
    .filter(Boolean)
  const points = []
  for (const paragraph of paragraphs) {
    const first = paragraph.split(/[。！？!?…]/)[0]?.trim()
    if (first && first.length > 2) points.push(`- ${first}。`)
    if (points.length >= 6) break
  }
  return points.length ? points.join('\n') : '- （正文为空，无法提取）'
}

export async function extractOutline(root, ctx, body) {
  const context = await loadWritingContext(root, body)
  const content = context.chapter?.content || ''
  if (!content.trim()) throw new AppError('EMPTY_CHAPTER', '这一章还没有正文，无法提取章纲')
  const settings = await readSettings()
  const promptFor = promptResolver(settings)
  const engine = createAiEngine(ctx, resolveGlobalSelection(settings))
  const local = localOutline(content)

  if (!engine.available()) {
    return { outline: local, engine: 'local', model: '', note: '模型不可用，返回按段落首句提取的本地版。' }
  }

  try {
    const outline = await engine.complete({
      system: buildSystemPrompt(promptFor, 'system.outline'),
      prompt: renderTemplate(promptFor('outline.prompt'), {
        content: clip(content, 9000, promptFor),
      }),
      maxTokens: 1200,
      temperature: 0.4,
    })
    return { outline: outline.trim(), engine: 'llm', model: engine.route?.model || '', note: '' }
  } catch (error) {
    return { outline: local, engine: 'local', model: engine.route?.model || '', note: `模型提取失败：${error.message}` }
  }
}

function renderVoiceMarkdown(name, data, stats, sourceCount) {
  const today = new Date().toISOString().slice(0, 10)
  const section = (title, key, fallback) => {
    const value = data?.[key]
    const text = typeof value === 'string' ? value.trim() : ''
    return `## ${title}\n${text || fallback}\n`
  }
  return [
    `# 语气档案：${name || '未命名语气'}`,
    `更新：${today} · 来源：${sourceCount} 篇（共 ${stats.chars} 字）`,
    '',
    section('一句话', 'summary', '（模型未给出，保留本地统计版）'),
    section('句法', 'syntax', `平均句长 ${stats.avgSentence} 字。`),
    section('用词', 'diction', '（模型未给出）'),
    section('标点与节奏', 'punctuation', '（模型未给出）'),
    section('对话', 'dialogue', `含对话段落约 ${stats.dialogueRatio}%。`),
    section('叙事视角', 'pov', '（模型未给出）'),
    section('意象与偏好', 'imagery', '（模型未给出）'),
    section('避免', 'taboos', '避免套话、排比堆砌与过度解释。'),
    '## 原句样例',
    ...(Array.isArray(data?.samples) && data.samples.length
      ? data.samples.slice(0, 4).map((item) => `> ${String(item)}`)
      : stats.longSamples.map((item) => `> ${item}`)),
    '',
  ].join('\n')
}

export async function analyzeVoiceSamples(ctx, { texts, labels, name }) {
  const joined = texts.join('\n\n---\n\n')
  const stats = analyzeText(joined)
  const local = buildLocalMarkdown(name, stats)
  const settings = await readSettings()
  const promptFor = promptResolver(settings)
  const engine = createAiEngine(ctx, resolveGlobalSelection(settings))
  if (!engine.available()) {
    return { markdown: local, engine: 'local', note: '模型不可用，生成的是本地统计版。' }
  }

  const samples = texts
    .map((text, index) =>
      renderTemplate(promptFor('voice.sampleBlock'), {
        index: index + 1,
        label: labels[index] || '未命名',
        text: clip(text, 7000, promptFor),
      }),
    )
    .join('\n\n')
  const statsBlock = renderTemplate(promptFor('voice.statsBlock'), {
    avgSentence: stats.avgSentence,
    medianSentence: stats.medianSentence,
    paragraphs: stats.paragraphs,
    dialogueRatio: stats.dialogueRatio,
    punctuation: JSON.stringify(stats.punctuation),
  })
  const prompt = renderTemplate(promptFor('voice.prompt'), { samples, stats: statsBlock })

  try {
    const raw = await engine.complete({
      system: buildSystemPrompt(promptFor, 'system.voice'),
      prompt,
      maxTokens: 2200,
      temperature: 0.5,
    })
    const parsed = parseJsonLoose(raw)
    if (!parsed) {
      return { markdown: local, engine: 'local', note: '模型输出无法解析，返回本地统计版。' }
    }
    return {
      markdown: renderVoiceMarkdown(name, parsed, stats, texts.length),
      engine: 'llm',
      model: engine.route?.model || '',
      note: '',
    }
  } catch (error) {
    return { markdown: local, engine: 'local', note: `模型分析失败：${error.message}` }
  }
}