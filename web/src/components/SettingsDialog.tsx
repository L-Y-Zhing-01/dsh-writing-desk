import { useState } from 'react'
import { api } from '../api'
import { useApp } from '../app-context'
import { IconFolder, IconLoader, IconSave } from '../icons'
import type { EditorPrefs, Settings, WritingPrefs } from '../types'
import { PromptsSettings } from './PromptsSettings'
import { SkillsSettings } from './SkillsSettings'

interface SettingsDialogProps {
  onSaved: () => Promise<void>
  onClose: () => void
}

type SettingsTab = 'basic' | 'skills' | 'prompts'

export function SettingsDialog({ onSaved, onClose }: SettingsDialogProps) {
  const { settings, notify } = useApp()
  const [root, setRoot] = useState(settings.libraryRoot)
  const [editor, setEditor] = useState<EditorPrefs>({ ...settings.editor })
  const [writing, setWriting] = useState<WritingPrefs>({ ...settings.writing })
  const [busy, setBusy] = useState(false)
  const [picking, setPicking] = useState(false)
  const [pickNote, setPickNote] = useState('')
  const [error, setError] = useState('')
  const [tab, setTab] = useState<SettingsTab>('basic')

  function patchEditor(patch: Partial<EditorPrefs>) {
    setEditor((current) => ({ ...current, ...patch }))
  }

  function patchWriting(patch: Partial<WritingPrefs>) {
    setWriting((current) => ({ ...current, ...patch }))
  }

  async function pickFolder() {
    if (picking) return
    setPicking(true)
    setPickNote('')
    try {
      const result = await api.pickFolder()
      if (result.path) {
        setRoot(result.path)
        setPickNote(`已选择：${result.path}，保存后生效。`)
      } else if (result.cancelled) {
        setPickNote('已取消选择。')
      } else {
        setPickNote('当前环境没有系统文件夹选择器，请直接输入路径。')
      }
    } catch (cause) {
      setPickNote(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setPicking(false)
    }
  }

  async function save() {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await api.saveSettings({ libraryRoot: root, editor, writing } as Partial<Settings>)
      notify('设置已保存', 'ok')
      await onSaved()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="settings-form">
      <div className="settings-tabs" role="tablist" aria-label="设置分类">
        <button type="button" role="tab" aria-selected={tab === 'basic'} className={tab === 'basic' ? 'is-active' : ''} onClick={() => setTab('basic')}>
          基础设置
        </button>
        <button type="button" role="tab" aria-selected={tab === 'skills'} className={tab === 'skills' ? 'is-active' : ''} onClick={() => setTab('skills')}>
          审核技能与模型
        </button>
        <button type="button" role="tab" aria-selected={tab === 'prompts'} className={tab === 'prompts' ? 'is-active' : ''} onClick={() => setTab('prompts')}>
          AI 提示词
        </button>
      </div>

      <div className={`settings-basic${tab === 'basic' ? '' : ' is-hidden'}`}>
      <section className="settings-section">
        <h3>保存位置</h3>
        <label className="wd-field">
          <span>写作库根目录</span>
          <div className="inline-field">
            <input
              type="text"
              value={root}
              spellCheck={false}
              placeholder="选择一个文件夹，或直接输入路径"
              onChange={(event) => setRoot(event.target.value)}
            />
            <button className="wd-btn secondary" type="button" onClick={() => void pickFolder()} disabled={picking}>
              {picking ? <IconLoader size={15} /> : <IconFolder size={15} />}
              浏览…
            </button>
          </div>
        </label>
        {pickNote && <p className="wd-hint">{pickNote}</p>}
        <p className="wd-hint">更改位置只切换根目录，不会自动移动旧数据；建议先备份。</p>
      </section>

      <section className="settings-section">
        <h3>编辑器</h3>
        <div className="settings-grid">
          <label className="wd-field">
            <span>字号（pt）</span>
            <input
              type="number"
              min={10}
              max={24}
              step={0.5}
              value={editor.fontSizePt}
              onChange={(event) => patchEditor({ fontSizePt: Number(event.target.value) })}
            />
          </label>
          <label className="wd-field">
            <span>行距</span>
            <input
              type="number"
              min={0.8}
              max={2.5}
              step={0.05}
              value={editor.lineHeight}
              onChange={(event) => patchEditor({ lineHeight: Number(event.target.value) })}
            />
          </label>
          <label className="wd-field">
            <span>段间距（em）</span>
            <input
              type="number"
              min={0}
              max={4}
              step={0.25}
              value={editor.paragraphSpacingEm}
              onChange={(event) => patchEditor({ paragraphSpacingEm: Number(event.target.value) })}
            />
          </label>
          <label className="wd-field">
            <span>版心宽度（em）</span>
            <input
              type="number"
              min={28}
              max={80}
              step={1}
              value={editor.measureEm}
              onChange={(event) => patchEditor({ measureEm: Number(event.target.value) })}
            />
          </label>
          <label className="wd-field">
            <span>字体</span>
            <select value={editor.fontFamily} onChange={(event) => patchEditor({ fontFamily: event.target.value as EditorPrefs['fontFamily'] })}>
              <option value="songti">宋体</option>
              <option value="heiti">黑体</option>
              <option value="kaiti">楷体</option>
              <option value="custom">系统默认</option>
            </select>
          </label>
          <label className="wd-field">
            <span>主题</span>
            <select value={editor.theme} onChange={(event) => patchEditor({ theme: event.target.value as EditorPrefs['theme'] })}>
              <option value="auto">跟随 DSH</option>
              <option value="light">浅色</option>
              <option value="dark">深色</option>
              <option value="sepia">护眼</option>
            </select>
          </label>
        </div>
      </section>

      <section className="settings-section">
        <h3>写作</h3>
        <div className="settings-grid">
          <label className="wd-field">
            <span>每日目标（字）</span>
            <input
              type="number"
              min={0}
              max={100000}
              step={100}
              value={writing.dailyGoal}
              onChange={(event) => patchWriting({ dailyGoal: Number(event.target.value) })}
            />
          </label>
          <label className="wd-field">
            <span>写作日切换（点）</span>
            <input
              type="number"
              min={0}
              max={12}
              step={1}
              value={writing.dayStartHour}
              onChange={(event) => patchWriting({ dayStartHour: Number(event.target.value) })}
            />
          </label>
          <label className="wd-check settings-check">
            <input
              type="checkbox"
              checked={writing.countPunctuation}
              onChange={(event) => patchWriting({ countPunctuation: event.target.checked })}
            />
            <span>字数包含标点（默认不含）</span>
          </label>
        </div>
      </section>

      {error && <p className="wd-message is-bad">{error}</p>}

      <div className="settings-actions">
        <button className="wd-btn ghost" type="button" onClick={onClose}>
          取消
        </button>
        <button className="wd-btn primary" type="button" onClick={() => void save()} disabled={busy}>
          {busy ? <IconLoader size={15} /> : <IconSave size={15} />}
          保存设置
        </button>
      </div>
      </div>

      <div className={`settings-skills-panel${tab === 'skills' ? '' : ' is-hidden'}`}>
        <SkillsSettings onSaved={onSaved} />
      </div>

      <div className={`settings-skills-panel${tab === 'prompts' ? '' : ' is-hidden'}`}>
        <PromptsSettings onSaved={onSaved} />
      </div>
    </div>
  )
}
