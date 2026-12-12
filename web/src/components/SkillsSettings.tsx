import { useEffect, useState } from 'react'
import { api } from '../api'
import { useApp } from '../app-context'
import { IconCheck, IconLoader } from '../icons'
import type { ModelPool, ReviewSkill, SkillsResponse } from '../types'

interface SkillsSettingsProps {
  onSaved: () => Promise<void> | void
}

function modelKey(model: { provider: string; model: string } | null | undefined): string {
  return model?.provider && model?.model ? `${model.provider}\u0000${model.model}` : ''
}

function parseModelKey(value: string): { provider: string; model: string } {
  if (!value) return { provider: '', model: '' }
  const [provider, model] = value.split('\u0000')
  return { provider: provider || '', model: model || '' }
}

export function SkillsSettings({ onSaved }: SkillsSettingsProps) {
  const { notify } = useApp()
  const [skills, setSkills] = useState<ReviewSkill[]>([])
  const [defaults, setDefaults] = useState<ReviewSkill[]>([])
  const [globalModel, setGlobalModel] = useState({ provider: '', model: '' })
  const [defaultModel, setDefaultModel] = useState<{ provider: string; model: string } | null>(null)
  const [providers, setProviders] = useState<ModelPool['providers']>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    let cancelled = false
    Promise.all([api.getSkills(), api.getModels()])
      .then(([skillResult, modelResult]) => {
        if (cancelled) return
        setSkills(skillResult.skills)
        setDefaults(skillResult.defaults)
        setGlobalModel(skillResult.globalModel || { provider: '', model: '' })
        setDefaultModel(skillResult.defaultModel)
        setProviders(modelResult.providers || [])
      })
      .catch((cause) => {
        if (!cancelled) setError(cause instanceof Error ? cause.message : String(cause))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  function updateSkill(id: string, patch: Partial<ReviewSkill>) {
    setSaved(false)
    setSkills((current) => current.map((item) => (item.id === id ? { ...item, ...patch } : item)))
  }

  function resetSkill(id: string) {
    const base = defaults.find((item) => item.id === id)
    if (!base) return
    setSaved(false)
    setSkills((current) => current.map((item) => (item.id === id ? { ...base, isCustom: false } : item)))
  }

  function modelLabel(providerId: string, modelId: string) {
    const provider = providers.find((item) => item.id === providerId)
    const model = provider?.models.find((item) => item.id === modelId)
    return provider ? `${provider.name} / ${model?.name || modelId}` : `${providerId} / ${modelId}`
  }

  function renderModelOptions(selected: string, followLabel: string) {
    return (
      <>
        <option value="">{followLabel}</option>
        {providers.map((provider) => (
          <optgroup key={provider.id} label={provider.name}>
            {provider.models.map((model) => (
              <option key={`${provider.id}\u0000${model.id}`} value={`${provider.id}\u0000${model.id}`}>
                {model.name}（{model.id}）
              </option>
            ))}
          </optgroup>
        ))}
      </>
    )
  }

  async function save() {
    if (saving) return
    if (skills.some((skill) => !skill.label.trim() || !skill.instruction.trim())) {
      setError('每个技能都需要名称和指令。')
      return
    }
    setSaving(true)
    setError('')
    setSaved(false)
    try {
      const result: SkillsResponse = await api.saveSkills({
        skills: skills.map((skill) => ({
          id: skill.id,
          label: skill.label,
          description: skill.description,
          instruction: skill.instruction,
          model: skill.model,
        })),
        globalModel,
      })
      setSkills(result.skills)
      setDefaults(result.defaults)
      setGlobalModel(result.globalModel)
      setDefaultModel(result.defaultModel)
      setSaved(true)
      notify('审核技能已保存', 'ok')
      await onSaved()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return (
      <div className="skills-settings-loading">
        <IconLoader size={16} /> 正在读取技能与模型池…
      </div>
    )
  }

  const defaultLabel = defaultModel ? `${defaultModel.provider} / ${defaultModel.model}` : '未配置默认模型'
  const globalLabel = globalModel.provider && globalModel.model ? modelLabel(globalModel.provider, globalModel.model) : `跟随 DSH 默认（${defaultLabel}）`

  const CHECK_IDS = ['voice', 'outline', 'continuity', 'deai', 'foreshadow']
  const checkSkills = skills.filter((skill) => CHECK_IDS.includes(skill.id))
  const writingSkills = skills.filter((skill) => !CHECK_IDS.includes(skill.id))

  function renderSkill(skill: ReviewSkill, open: boolean) {
    const selectedModel = modelKey(skill.model)
    return (
      <details className="skill-editor" key={skill.id} open={open}>
        <summary>
          <span>{skill.label}</span>
          {skill.isCustom && <span className="wd-pill">自定义</span>}
          <span className="skill-model-hint">
            {selectedModel ? modelLabel(skill.model.provider, skill.model.model) : '跟随全局'}
          </span>
        </summary>
        <div className="skill-editor-body">
          <div className="skill-editor-row">
            <label className="wd-field">
              <span>技能名称</span>
              <input
                type="text"
                value={skill.label}
                maxLength={40}
                onChange={(event) => updateSkill(skill.id, { label: event.target.value })}
              />
            </label>
            <label className="wd-field">
              <span>说明（按钮提示）</span>
              <input
                type="text"
                value={skill.description}
                maxLength={120}
                onChange={(event) => updateSkill(skill.id, { description: event.target.value })}
              />
            </label>
          </div>
          <label className="wd-field">
            <span>指令（发给模型的要求）</span>
            <textarea
              rows={4}
              value={skill.instruction}
              onChange={(event) => updateSkill(skill.id, { instruction: event.target.value })}
            />
          </label>
          <label className="wd-field">
            <span>使用模型</span>
            <select
              value={selectedModel}
              onChange={(event) => updateSkill(skill.id, { model: parseModelKey(event.target.value) })}
            >
              {renderModelOptions(selectedModel, `跟随全局（${globalLabel}）`)}
            </select>
          </label>
          <div className="skill-editor-actions">
            <button className="wd-btn tiny ghost" type="button" onClick={() => resetSkill(skill.id)}>
              恢复默认
            </button>
            <span className="wd-hint">默认技能不会被覆盖。</span>
          </div>
        </div>
      </details>
    )
  }

  return (
    <div className="skills-settings">
      <div className="skills-settings-intro">
        <strong>技能与模型</strong>
        <p>
          审核命令、润色和续写共用同一个技能列表。修改名称、说明或指令后保存，会另存为自定义版本；默认值仍保留在代码里，可随时“恢复默认”。
        </p>
      </div>

      <section className="skills-global-model">
        <div>
          <strong>全局模型</strong>
          <span>所有技能和续写/提取默认使用；单个技能可以覆盖。</span>
        </div>
        <select
          value={modelKey(globalModel)}
          onChange={(event) => {
            setSaved(false)
            setGlobalModel(parseModelKey(event.target.value))
          }}
        >
          {renderModelOptions(modelKey(globalModel), `跟随 DSH 默认（${defaultLabel}）`)}
        </select>
        <small>{globalLabel}</small>
      </section>

      <div className="skill-editor-list">
        <div className="skills-group-title">审核命令</div>
        {checkSkills.map((skill) => renderSkill(skill, false))}
        {writingSkills.length > 0 ? <div className="skills-group-title">写作动作（润色 / 续写）</div> : null}
        {writingSkills.map((skill) => renderSkill(skill, false))}
      </div>

      {error && <p className="wd-message is-bad">{error}</p>}
      {saved && (
        <p className="wd-message is-ok">
          <IconCheck size={13} /> 已保存，新的按钮名称和模型会在工作流中生效。
        </p>
      )}

      <div className="settings-actions">
        <button className="wd-btn primary" type="button" onClick={() => void save()} disabled={saving}>
          {saving ? <IconLoader size={15} /> : null}
          保存技能设置
        </button>
      </div>
    </div>
  )
}