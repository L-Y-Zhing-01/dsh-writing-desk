export const DEFAULT_REVIEW_SKILLS = [
  {
    id: 'voice',
    label: '语气检查',
    description: '对照语气档案检查句法、用词、标点与节奏。',
    instruction:
      '对照【语气档案】检查正文的句法、用词、标点与节奏。指出具体偏离的句子，并给出可执行的改写建议；不要笼统评价“文笔好/不好”。',
  },
  {
    id: 'outline',
    label: '章纲检查',
    description: '检查正文是否按本章章纲推进，指出缺失与跑偏。',
    instruction:
      '对照【本章章纲】检查正文是否完成了本章目标、核心冲突、转折与结尾钩子。指出缺失或跑偏的部分，并给出补写建议。',
  },
  {
    id: 'continuity',
    label: '角色一致性',
    description: '检查姓名、称呼、关系、性格与口吻是否一致。',
    instruction:
      '对照【角色】资料检查正文中的姓名、称呼、关系、性格与口吻是否一致。指出冲突之处，并给出修正建议；没有登场角色时明确说明。',
  },
  {
    id: 'deai',
    label: '去 AI 味',
    description: '找出套话、排比、总结式抒情和解释性 AI 腔。',
    instruction:
      '找出正文里的 AI 腔：套话、排比堆砌、总结式抒情、过度解释人物情绪、空泛比喻。逐条引用原句并给出更具体的改法。',
  },
  {
    id: 'foreshadow',
    label: '伏笔检查',
    description: '结合全书伏笔，判断本章回收、埋设与未回收情况。',
    instruction:
      '结合【全书伏笔】清单与本章正文，判断本章回收了哪些前面埋下的伏笔、本章是否埋下新伏笔、还有哪些未回收伏笔值得在本章推进。只依据正文证据，不要凭空猜测。',
  },
  {
    id: 'polish',
    label: '润色本章',
    description: '整章或选中段落润色，只改措辞与节奏。',
    instruction:
      '在不改变情节、人物关系和信息点的前提下润色文字：修正语病与重复，收紧冗词，让动词更具体、句子节奏更自然；保持原有语气、人称与叙事视角，不要写成另一篇。',
  },
  {
    id: 'continue',
    label: '续写本章',
    description: '承接上一章与本章章纲继续写正文。',
    instruction:
      '承接【上一章结尾】与【本章章纲】自然续写：保持人物口吻、称谓和叙事视角一致，推进本章目标，不要重复已写段落，也不要另起与章纲无关的新情节。',
  },
]

export const REVIEW_SKILL_IDS = DEFAULT_REVIEW_SKILLS.map((item) => item.id)

/** 走“检查/审核”流程的技能；润色和续写单独走文本改写接口。 */
export const CHECK_SKILL_IDS = DEFAULT_REVIEW_SKILLS.filter(
  (item) => item.id !== 'polish' && item.id !== 'continue',
).map((item) => item.id)

/** 写作动作类技能。 */
export function emptyModel() {
  return { provider: '', model: '' }
}

export function normalizeModel(value) {
  if (!value || typeof value !== 'object') return emptyModel()
  return {
    provider: typeof value.provider === 'string' ? value.provider.trim() : '',
    model: typeof value.model === 'string' ? value.model.trim() : '',
  }
}

export function hasModel(value) {
  const model = normalizeModel(value)
  return Boolean(model.provider && model.model)
}

function normalizeOverride(raw) {
  if (!raw || typeof raw !== 'object') return null
  const instruction = typeof raw.instruction === 'string' ? raw.instruction.trim() : ''
  return {
    label: typeof raw.label === 'string' ? raw.label.trim() : '',
    description: typeof raw.description === 'string' ? raw.description.trim() : '',
    instruction,
    model: normalizeModel(raw.model),
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : '',
  }
}

export function normalizeReviewSkills(raw) {
  const source = raw && typeof raw === 'object' ? raw : {}
  const overrides = {}
  if (source.overrides && typeof source.overrides === 'object' && !Array.isArray(source.overrides)) {
    for (const id of REVIEW_SKILL_IDS) {
      const value = normalizeOverride(source.overrides[id])
      if (value) overrides[id] = value
    }
  }
  return {
    schemaVersion: 1,
    globalModel: normalizeModel(source.globalModel),
    overrides,
  }
}

export function effectiveReviewSkills(settings) {
  const state = normalizeReviewSkills(settings?.reviewSkills)
  return DEFAULT_REVIEW_SKILLS.map((base) => {
    const override = state.overrides[base.id]
    return {
      ...base,
      label: override?.label || base.label,
      description: override?.description || base.description,
      instruction: override?.instruction || base.instruction,
      model: override?.model || emptyModel(),
      isCustom: Boolean(override),
      updatedAt: override?.updatedAt || '',
    }
  })
}

export function resolveReviewSelection(settings, skillId) {
  const state = normalizeReviewSkills(settings?.reviewSkills)
  const override = state.overrides[skillId]
  if (override && hasModel(override.model)) return override.model
  if (hasModel(state.globalModel)) return state.globalModel
  return null
}

export function resolveGlobalSelection(settings) {
  const state = normalizeReviewSkills(settings?.reviewSkills)
  return hasModel(state.globalModel) ? state.globalModel : null
}

/** 判断一条技能是否与默认值完全相同；相同则不需要保存 override。 */
export function isDefaultReviewSkill(skill) {
  const base = DEFAULT_REVIEW_SKILLS.find((item) => item.id === skill?.id)
  if (!base) return false
  return (
    String(skill.label || '') === base.label &&
    String(skill.description || '') === base.description &&
    String(skill.instruction || '') === base.instruction &&
    !hasModel(skill.model)
  )
}