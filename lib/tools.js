import { readSettings } from './settings.js'
import { scanCollections } from './collections.js'
import { listVoices } from './voices.js'
import { getOverview } from './overview.js'
import { resolveLibraryRoot } from './library.js'

/**
 * 给主对话一个只读状态工具：让 Agent 知道写作台当前有哪些作品、多少字、语气档案。
 * 创建/修改仍由工作台 UI 完成，避免模型误改稿件。
 */
export const TOOLS = [
  {
    name: 'writing_desk_status',
    description:
      '读取写作台当前状态：写作库位置、作品数量、总字数、今日字数、连续打卡与语气档案数量。当用户询问写作台进度或需要决定续写哪一本时使用。只读。',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    output: {
      schema: {
        type: 'object',
        additionalProperties: true,
        properties: {
          libraryRoot: { type: 'string' },
          collections: { type: 'integer' },
          serial: { type: 'integer' },
          completed: { type: 'integer' },
          chapters: { type: 'integer' },
          totalWords: { type: 'integer' },
          todayWords: { type: 'integer' },
          streak: { type: 'integer' },
          voices: { type: 'integer' },
          defaultVoice: { type: 'string' },
        },
      },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }],
    },
    async execute() {
      const settings = await readSettings()
      if (!settings.libraryRoot) {
        return {
          libraryRoot: '',
          collections: 0,
          serial: 0,
          completed: 0,
          chapters: 0,
          totalWords: 0,
          todayWords: 0,
          streak: 0,
          voices: 0,
          defaultVoice: '',
        }
      }
      const root = resolveLibraryRoot(settings.libraryRoot)
      const { collections } = await scanCollections(root)
      const [overview, voices] = await Promise.all([getOverview(root), listVoices(root)])
      return {
        libraryRoot: root,
        collections: collections.length,
        serial: overview.counts.serial,
        completed: overview.counts.completed,
        chapters: overview.counts.chapters,
        totalWords: overview.counts.words,
        todayWords: overview.todayWords,
        streak: overview.streak,
        voices: voices.profiles.length,
        defaultVoice: voices.default?.name || '',
      }
    },
  },
]