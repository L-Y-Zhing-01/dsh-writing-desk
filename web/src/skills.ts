import type { ReviewCommand } from './types'

export interface ReviewCommandDefinition {
  id: ReviewCommand
  label: string
  short: string
  description: string
}

/**
 * 工作流里对正文执行审核的命令。不是给用户勾选的“技能”；
 * 每条命令点击后单独运行，返回问题与建议。
 */
export const REVIEW_COMMANDS: ReviewCommandDefinition[] = [
  {
    id: 'voice',
    label: '语气检查',
    short: '语气',
    description: '对照语气档案检查句法、用词、标点与节奏。',
  },
  {
    id: 'outline',
    label: '章纲检查',
    short: '章纲',
    description: '检查正文是否按本章章纲推进，指出缺失与跑偏。',
  },
  {
    id: 'continuity',
    label: '角色一致性',
    short: '角色',
    description: '检查姓名、称呼、关系、性格与口吻是否一致。',
  },
  {
    id: 'deai',
    label: '去 AI 味',
    short: '去 AI 味',
    description: '找出套话、排比、总结式抒情和解释性 AI 腔。',
  },
  {
    id: 'foreshadow',
    label: '伏笔检查',
    short: '伏笔',
    description: '结合全书伏笔，判断本章回收、埋设与未回收情况。',
  },
]