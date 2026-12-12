import http from 'node:http'
import { createHandler } from '../lib/server.js'

const port = Number(process.env.PORT || 5174)

function mockContext() {
  const route = { provider: 'mock', model: 'mock-writer' }
  return {
    get(name) {
      if (name === 'agentDefaultModel') {
        return { currentSelection: () => route }
      }
      if (name === 'llm') {
        return {
          listProviders: () => [
            { id: 'mock', name: 'Mock 模型' },
            { id: 'local', name: '本地模型' },
          ],
          async listModels(provider) {
            return provider === 'mock'
              ? [{ provider: 'mock', id: 'mock-writer', name: 'Mock Writer' }]
              : [{ provider: 'local', id: 'local-writer', name: '本地 Qwen' }]
          },
          async *stream({ prompt, messages }) {
            const promptText =
              prompt ||
              (Array.isArray(messages)
                ? messages
                    .flatMap((message) => (Array.isArray(message.content) ? message.content : []))
                    .map((block) => block.text || '')
                    .join('\n')
                : '')
            let text
            if (String(promptText).includes('提炼本章章纲')) {
              text = '- 沈砚在雨夜进入停尸房。\n- 尸体手里攥着一枚旧打火机。\n- 打火机上刻着旧案相关者的名字。'
            } else if (String(promptText).includes('【检查任务】')) {
              const isForeshadow = String(promptText).includes('结合【全书伏笔】清单与本章正文')
              text = JSON.stringify({
                score: 72,
                summary: isForeshadow ? '本章没有明显推进旧伏笔，但埋下了一个新物件。' : '整体成立，个别句子可以更具体。',
                issues: [
                  {
                    severity: 'warn',
                    excerpt: '雨声更密了。',
                    problem: '这句只交代环境，没有推进人物处境。',
                    advice: '改成人物能感知的具体动作，例如“雨点把铁皮棚敲得更响，他不得不提高声音”。',
                  },
                  {
                    severity: 'info',
                    excerpt: '',
                    problem: '本章结尾还可以再留一个未解释的细节。',
                    advice: '让打火机上的名字出现，但先不解释。',
                  },
                ],
                resolved: [],
                new: isForeshadow
                  ? [{ title: '旧打火机', detail: '尸体手中刻着旧案相关者名字的打火机。', evidence: '白布下面露出一只手，手里攥着一枚旧打火机。' }]
                  : [],
              })
            } else if (String(promptText).includes('检查正文')) {
              text = JSON.stringify({
                score: 78,
                summary: '本章目标清楚，冲突具体；结尾钩子还可以再留一个未解问题。',
                items: [
                  { key: '本章目标', status: 'pass', comment: '法医在雨夜发现尸体，目标明确。' },
                  { key: '核心冲突', status: 'pass', comment: '雨夜出现异常尸体，与主角的旧案形成冲突。' },
                  { key: '转折', status: 'warn', comment: '目前只有发现，还没有改变人物处境的转折。' },
                  { key: '结尾钩子', status: 'pass', comment: '“又是雨夜”留下了旧案线索。' },
                  { key: '伏笔', status: 'warn', comment: '打火机还没有回收。' },
                ],
                suggestions: ['让尸体身上出现与旧案相同的物件。', '结尾再加一句未解释的细节。'],
              })
            } else if (String(promptText).includes('【润色要求】')) {
              const rawPrompt = String(promptText)
              const pickBlock = (label) => {
                const match = new RegExp(`【${label}】\\n([\\s\\S]*?)(?:\\n\\n【|$)`).exec(rawPrompt)
                return match ? match[1].trim() : ''
              }
              const source =
                pickBlock('选中段落') || pickBlock('本次润色片段') || pickBlock('本章正文')
              text = source ? `【润色】${source}` : '【润色】（没有可润色的正文）'
            } else if (String(promptText).includes('写作风格')) {              text = JSON.stringify({
                summary: '短句为主，冷感来自事实密度；对话克制。',
                syntax: '以短句和逗号推进，少用长定语。',
                diction: '偏具体名词与动作，少形容词。',
                punctuation: '句号密集，偶尔用破折号停顿。',
                dialogue: '对话短，常以动作代替回答。',
                pov: '第三人称限知，紧贴主角。',
                imagery: '雨、铁皮棚、旧伤、冷光。',
                taboos: '避免直接解释人物情绪。',
                samples: ['雨是从傍晚开始下的。', '他没有带伞。'],
              })
            } else {
              text = [
                '雨声更密了。沈砚把风衣的领口竖起来，走进停尸房。',
                '',
                '白布下面露出一只手，指节发青，手里攥着一枚旧打火机。',
                '',
                '他停住脚步。那枚打火机的侧面，刻着一个他很多年没有听人提起的名字。',
              ].join('\n')
            }
            for (const chunk of text.match(/[\s\S]{1,10}/g) || []) {
              await new Promise((resolve) => setTimeout(resolve, 18))
              yield { type: 'text-delta', text: chunk }
            }
            yield { type: 'finish', reason: { kind: 'stop' } }
          },
        }
      }
      return undefined
    },
  }
}

const ctx = process.env.MOCK_AI === '1' ? mockContext() : {}
const server = http.createServer(createHandler(ctx))

server.listen(port, '127.0.0.1', () => {
  console.log(`写作台本地预览：http://127.0.0.1:${port}/writing-desk/`)
  console.log(process.env.MOCK_AI === '1' ? '已启用 mock AI。' : '未启用 mock AI（AI 接口会返回不可用）。')
  console.log('这个服务只用于开发预览；在 DSH 内由 webServer 提供同一路由。')
})

function shutdown() {
  server.close(() => process.exit(0))
}

process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
