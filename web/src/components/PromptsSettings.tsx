import { useEffect, useMemo, useState } from 'react'
import { api } from '../api'
import { useApp } from '../app-context'
import { IconCheck, IconLoader, IconUndo } from '../icons'
import type { PromptEntry, PromptScope } from '../types'

interface PromptsSettingsProps {
  onSaved: () => Promise<void> | void
}

const SCOPE_LABEL: Record<PromptScope, string> = {
  system: '系统提示',
  context: '资料拼接模板',
  task: '任务提示词',
}

const SCOPE_HINT: Record<PromptScope, string> = {
  system: '每次调用模型都会带上。基础系统提示会拼接在每个任务的系统提示前面。',
  context: '把作品资料拼进提示词时用的外壳，{{…}} 是会被替换的内容。',
  task: '具体任务的提示词主体，决定模型怎么干活。',
}

const SCOPE_ORDER: PromptScope[] = ['system', 'context', 'task']

export function PromptsSettings({ onSaved }: PromptsSettingsProps) {
  const { notify } = useApp()
  const [prompts, setPrompts] = useState<PromptEntry[]>([])
  const [edits, setEdits] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    let cancelled = false
    api
      .getPrompts()
      .then((result) => {
        if (cancelled) return
        setPrompts(result.prompts)
        setEdits({})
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

  const grouped = useMemo(() => {
    const map = new Map<PromptScope, PromptEntry[]>()
    for (const scope of SCOPE_ORDER) map.set(scope, [])
    for (const entry of prompts) {
      const list = map.get(entry.scope)
      if (list) list.push(entry)
      else map.set(entry.scope, [entry])
    }
    return SCOPE_ORDER.map((scope) => [scope, map.get(scope) || []] as const).filter(([, list]) => list.length > 0)
  }, [prompts])

  const dirty = Object.keys(edits).length > 0

  function textOf(entry: PromptEntry): string {
    return Object.prototype.hasOwnProperty.call(edits, entry.id) ? edits[entry.id] : entry.text
  }

  function isCustom(entry: PromptEntry): boolean {
    const current = textOf(entry)
    return current.trim() !== entry.default.trim()
  }

  function change(entry: PromptEntry, value: string) {
    setSaved(false)
    setEdits((current) => ({ ...current, [entry.id]: value }))
  }

  function resetOne(entry: PromptEntry) {
    setSaved(false)
    setEdits((current) => {
      const next = { ...current }
      delete next[entry.id]
      return next
    })
    setPrompts((current) =>
      current.map((item) => (item.id === entry.id ? { ...item, text: item.default, isCustom: false } : item)),
    )
  }

  async function save() {
    if (saving) return
    setSaving(true)
    setError('')
    setSaved(false)
    try {
      // 以服务器上的默认值为基准，只有偏离默认的才作为覆盖提交。
      const overrides: Record<string, string> = {}
      for (const entry of prompts) {
        const value = textOf(entry)
        if (value.trim() && value !== entry.default) overrides[entry.id] = value
      }
      const result = await api.savePrompts(overrides)
      setPrompts(result.prompts)
      setEdits({})
      setSaved(true)
      notify('提示词已保存', 'ok')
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
        <IconLoader size={16} /> 正在读取提示词…
      </div>
    )
  }

  return (
    <div className="prompts-settings">
      <div className="skills-settings-intro">
        <strong>AI 提示词</strong>
        <p>
          这里列出所有发给模型的系统提示词与模板。改动后保存即可生效；留空或点「恢复默认」回到内置版本。
          模板里的 <code>{'{{变量}}'}</code> 会被实际内容替换，删掉它对应的内容就不会注入。
        </p>
      </div>

      {grouped.map(([scope, list]) => (
        <section className="prompt-group" key={scope}>
          <div className="prompt-group-head">
            <h3>{SCOPE_LABEL[scope]}</h3>
            <p>{SCOPE_HINT[scope]}</p>
          </div>
          {list.map((entry) => {
            const value = textOf(entry)
            const custom = isCustom(entry)
            return (
              <details className="prompt-editor" key={entry.id}>
                <summary>
                  <span>{entry.label}</span>
                  {custom ? <span className="wd-pill">已修改</span> : null}
                  <span className="skill-model-hint">{entry.variables.length ? `变量：${entry.variables.join('、')}` : '无变量'}</span>
                </summary>
                <div className="prompt-editor-body">
                  <p className="wd-hint">{entry.description}</p>
                  <textarea
                    rows={Math.min(14, Math.max(4, Math.ceil(value.length / 60)))}
                    value={value}
                    spellCheck={false}
                    onChange={(event) => change(entry, event.target.value)}
                  />
                  <div className="skill-editor-actions">
                    <button
                      className="wd-btn tiny ghost"
                      type="button"
                      onClick={() => resetOne(entry)}
                      disabled={!custom}
                    >
                      <IconUndo size={13} />
                      恢复默认
                    </button>
                    <span className="wd-hint">{value.length} 字符</span>
                  </div>
                </div>
              </details>
            )
          })}
        </section>
      ))}

      {error && <p className="wd-message is-bad">{error}</p>}
      {saved && (
        <p className="wd-message is-ok">
          <IconCheck size={13} /> 已保存，下一次调用 AI 就会使用新的提示词。
        </p>
      )}

      <div className="settings-actions">
        <button className="wd-btn primary" type="button" onClick={() => void save()} disabled={saving}>
          {saving ? <IconLoader size={15} /> : null}
          保存提示词
        </button>
        {dirty ? <span className="wd-hint">有未保存的修改</span> : null}
      </div>
    </div>
  )
}
