import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../api'
import { useApp } from '../app-context'
import {
  IconArrowRight,
  IconCheck,
  IconCopy,
  IconEdit,
  IconLoader,
  IconPlus,
  IconSparkles,
  IconTrash,
  IconVoices,
} from '../icons'
import type { ChapterMeta, Collection, VoiceExtractResponse, VoiceProfile } from '../types'
import { formatNumber, relativeTime } from '../utils'
import { Modal } from '../components/Modal'

type ExtractTab = 'paste' | 'file' | 'link' | 'chapters'

export function VoicesPage() {
  const { collections, notify, refreshOverview } = useApp()
  const [profiles, setProfiles] = useState<VoiceProfile[]>([])
  const [selectedId, setSelectedId] = useState('')
  const [name, setName] = useState('')
  const [markdown, setMarkdown] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [extractOpen, setExtractOpen] = useState(false)
  const dirtyRef = useRef(false)
  const selectedIdRef = useRef(selectedId)
  const latestRef = useRef({ selectedId, name, markdown, dirty })
  const savePromiseRef = useRef<Promise<void> | null>(null)
  const saveFailedRef = useRef(false)

  useEffect(() => {
    selectedIdRef.current = selectedId
  }, [selectedId])

  useEffect(() => {
    latestRef.current = { selectedId, name, markdown, dirty }
  }, [selectedId, name, markdown, dirty])

  // 离开页面时把最后一段未落盘的编辑写回，避免 1.2 秒防抖窗口内切页丢字。
  useEffect(() => {
    return () => {
      void (async () => {
        if (savePromiseRef.current) await savePromiseRef.current.catch(() => {})
        const latest = latestRef.current
        if (!latest.dirty || !latest.selectedId) return
        await api
          .saveVoice(latest.selectedId, {
            name: latest.name.trim() || '未命名语气',
            markdown: latest.markdown,
          })
          .catch(() => {})
      })()
    }
  }, [])

  const selected = useMemo(() => profiles.find((item) => item.id === selectedId) || null, [profiles, selectedId])

  const refresh = useCallback(async (preferId?: string) => {
    const result = await api.listVoices()
    setProfiles(result.profiles)
    setSelectedId((current) => {
      if (preferId && result.profiles.some((item) => item.id === preferId)) return preferId
      if (current && result.profiles.some((item) => item.id === current)) return current
      return result.default?.id || result.profiles[0]?.id || ''
    })
    // 概况页的「语气档案」卡片读的是 overview，增删/改默认后立刻同步一次，
    // 这样切回概况时看到的数字不会还是旧的。
    void refreshOverview()
  }, [refreshOverview])

  useEffect(() => {
    refresh()
      .catch((cause) => notify(cause instanceof Error ? cause.message : String(cause), 'bad'))
      .finally(() => setLoading(false))
  }, [notify, refresh])

  useEffect(() => {
    if (!selectedId) return
    let cancelled = false
    api
      .getVoice(selectedId)
      .then((result) => {
        if (cancelled) return
        setName(result.profile.name)
        setMarkdown(result.markdown)
        setDirty(false)
        dirtyRef.current = false
      })
      .catch((cause) => {
        if (!cancelled) notify(cause instanceof Error ? cause.message : String(cause), 'bad')
      })
    return () => {
      cancelled = true
    }
  }, [selectedId, notify])

  useEffect(() => {
    if (!dirty || !selectedId) return
    const timer = window.setTimeout(() => {
      void save(true)
    }, 1200)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name, markdown, dirty, selectedId])

  function changeName(value: string) {
    setName(value)
    setDirty(true)
    dirtyRef.current = true
  }

  function changeMarkdown(value: string) {
    setMarkdown(value)
    setDirty(true)
    dirtyRef.current = true
  }

  async function save(silent = false) {
    if (!selectedId) return
    if (savePromiseRef.current) {
      await savePromiseRef.current
      if (dirtyRef.current && !saveFailedRef.current) await save(silent)
      return
    }
    const id = selectedId
    const payload = { name: name.trim() || '未命名语气', markdown }
    const task = (async () => {
      setSaving(true)
      saveFailedRef.current = false
      try {
        const result = await api.saveVoice(id, payload)
        if (selectedIdRef.current === id) {
          setDirty(false)
          dirtyRef.current = false
          if (result.profile.name !== name) setName(result.profile.name)
        }
        await refresh()
        if (!silent && selectedIdRef.current === id) notify('语气档案已保存', 'ok')
      } catch (cause) {
        saveFailedRef.current = true
        if (selectedIdRef.current === id) {
          notify(cause instanceof Error ? cause.message : String(cause), 'bad')
        }
      } finally {
        setSaving(false)
      }
    })()
    savePromiseRef.current = task
    try {
      await task
    } finally {
      if (savePromiseRef.current === task) savePromiseRef.current = null
    }
  }

  async function selectProfile(id: string) {
    if (id === selectedId) return
    if (dirtyRef.current) await save(true)
    setSelectedId(id)
  }

  async function createBlank() {
    if (dirtyRef.current) await save(true)
    try {
      const today = new Date().toISOString().slice(0, 10)
      const result = await api.createVoice({
        name: '未命名语气',
        markdown: `# 语气档案：未命名语气\n更新：${today}\n\n## 一句话\n\n## 句法\n\n## 用词\n\n## 标点与节奏\n\n## 对话\n\n## 叙事视角\n\n## 意象与偏好\n\n## 避免\n\n## 原句样例\n`,
      })
      await refresh(result.profile.id)
      notify('已新建空白档案', 'ok')
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : String(cause), 'bad')
    }
  }

  async function copySelected() {
    if (!selectedId) return
    if (dirtyRef.current) await save(true)
    try {
      const result = await api.duplicateVoice(selectedId)
      await refresh(result.profile.id)
      notify('已复制档案', 'ok')
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : String(cause), 'bad')
    }
  }

  async function removeSelected() {
    if (!selectedId) return
    if (!window.confirm(`删除「${name || '这份档案'}」？\n\n文件会移到 _voices/.trash，不会立刻永久删除。`)) return
    try {
      await api.deleteVoice(selectedId)
      setDirty(false)
      dirtyRef.current = false
      await refresh()
      notify('已删除档案', 'ok')
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : String(cause), 'bad')
    }
  }

  async function makeDefault() {
    if (!selectedId) return
    try {
      await api.setDefaultVoice(selectedId)
      await refresh(selectedId)
      notify('已设为默认档案', 'ok')
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : String(cause), 'bad')
    }
  }

  if (loading) {
    return (
      <div className="page voices-page">
        <div className="voices-loading">
          <IconLoader size={18} /> 正在读取语气档案…
        </div>
      </div>
    )
  }

  return (
    <div className="page voices-page">
      <div className="page-head">
        <div>
          <h1>语气档案</h1>
          <p>把你写过的文章沉淀成一份可复用的写作风格说明。</p>
        </div>
        <div className="page-head-actions">
          <button className="wd-btn secondary" type="button" onClick={() => void createBlank()}>
            <IconPlus size={15} />
            新建空白
          </button>
          <button className="wd-btn primary" type="button" onClick={() => setExtractOpen(true)}>
            <IconSparkles size={15} />
            从文章提取
          </button>
        </div>
      </div>

      {profiles.length === 0 ? (
        <section className="wd-card voices-empty">
          <div className="voices-empty-art">
            <IconVoices size={34} />
          </div>
          <h2>还没有语气档案</h2>
          <p>
            语气档案描述你的句法、用词、标点、对话和节奏。续写时它会被当作约束，
            而不是让模型自由发挥。
          </p>
          <div className="wd-row">
            <button className="wd-btn primary" type="button" onClick={() => setExtractOpen(true)}>
              <IconSparkles size={15} />
              从文章提取
            </button>
            <button className="wd-btn secondary" type="button" onClick={() => void createBlank()}>
              先建一份空白
            </button>
          </div>
        </section>
      ) : (
        <div className="voices-layout">
          <aside className="voice-list">
            {profiles.map((profile) => (
              <button
                key={profile.id}
                type="button"
                className={`voice-list-item${profile.id === selectedId ? ' is-active' : ''}`}
                onClick={() => void selectProfile(profile.id)}
              >
                <span className="voice-list-name">
                  {profile.name}
                  {profile.isDefault && <span className="voice-default">默认</span>}
                </span>
                <span className="voice-list-summary">{profile.summary || '还没有内容'}</span>
                <span className="voice-list-meta">
                  {profile.sourceCount ? `${profile.sourceCount} 篇 · ` : ''}
                  {formatNumber(profile.wordCount)} 字 · {relativeTime(profile.updatedAt)}
                </span>
              </button>
            ))}
          </aside>

          <section className="voice-editor wd-card">
            <div className="voice-editor-head">
              <div className="voice-title-wrap">
                <span className="wd-eyebrow">语气档案</span>
                <input
                  className="voice-title-input"
                  value={name}
                  placeholder="给这份档案起个名字"
                  onChange={(event) => changeName(event.target.value)}
                />
                <div className="voice-meta">
                  {selected?.isDefault ? <span className="wd-pill">默认</span> : null}
                  <span>{formatNumber(selected?.wordCount || 0)} 字</span>
                  <span>{selected?.sourceCount ? `来源 ${selected.sourceCount} 篇` : '手工维护'}</span>
                  <span>{saving ? '保存中…' : dirty ? '未保存' : '已保存'}</span>
                </div>
              </div>
              <div className="voice-actions">
                <button className="wd-btn tiny ghost" type="button" onClick={() => void makeDefault()} disabled={selected?.isDefault}>
                  <IconCheck size={14} />
                  设为默认
                </button>
                <button className="wd-btn tiny ghost" type="button" onClick={() => void copySelected()}>
                  <IconCopy size={14} />
                  复制
                </button>
                <button className="wd-btn tiny ghost" type="button" onClick={() => void removeSelected()}>
                  <IconTrash size={14} />
                  删除
                </button>
                <button className="wd-btn tiny primary" type="button" onClick={() => void save(false)} disabled={saving || !dirty}>
                  {saving ? <IconLoader size={14} /> : <IconEdit size={14} />}
                  保存
                </button>
              </div>
            </div>

            <textarea
              className="voice-markdown"
              value={markdown}
              spellCheck={false}
              onChange={(event) => changeMarkdown(event.target.value)}
              placeholder="# 语气档案：…&#10;&#10;## 一句话&#10;## 句法&#10;## 用词…"
            />
            <div className="voice-foot">
              <span>Markdown 文件保存在写作库的 _voices/ 下，可被 AI 与主对话读取。</span>
              <button className="wd-text-btn" type="button" onClick={() => setExtractOpen(true)}>
                用新样本重建
                <IconArrowRight size={14} />
              </button>
            </div>
          </section>
        </div>
      )}

      <ExtractVoiceModal
        open={extractOpen}
        collections={collections}
        onClose={() => setExtractOpen(false)}
        onCreated={async (profile) => {
          if (dirtyRef.current) await save(true)
          await refresh(profile.id)
          setExtractOpen(false)
          notify(`已保存「${profile.name}」`, 'ok')
        }}
      />
    </div>
  )
}

interface ExtractVoiceModalProps {
  open: boolean
  collections: Collection[]
  onClose: () => void
  onCreated: (profile: VoiceProfile) => Promise<void>
}

function ExtractVoiceModal({ open, collections, onClose, onCreated }: ExtractVoiceModalProps) {
  const { notify } = useApp()
  const [tab, setTab] = useState<ExtractTab>('paste')
  const [name, setName] = useState('')
  const [text, setText] = useState('')
  const [url, setUrl] = useState('')
  const [fileName, setFileName] = useState('')
  const [fileData, setFileData] = useState('')
  const [collectionId, setCollectionId] = useState(collections[0]?.id || '')
  const [chapters, setChapters] = useState<ChapterMeta[]>([])
  const [selectedChapters, setSelectedChapters] = useState<string[]>([])
  const [result, setResult] = useState<VoiceExtractResponse | null>(null)
  const [busy, setBusy] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open) return
    setError('')
    setResult(null)
    if (!collectionId && collections[0]?.id) setCollectionId(collections[0].id)
  }, [open, collectionId, collections])

  useEffect(() => {
    if (!open || !collectionId) return
    let cancelled = false
    api
      .listChapters(collectionId)
      .then((data) => {
        if (!cancelled) {
          setChapters(data.chapters)
          setSelectedChapters(data.chapters[0] ? [data.chapters[0].id] : [])
        }
      })
      .catch(() => {
        if (!cancelled) setChapters([])
      })
    return () => {
      cancelled = true
    }
  }, [open, collectionId])

  async function readFile(file: File) {
    setFileName(file.name)
    const data = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => {
        const value = String(reader.result || '')
        resolve(value.includes(',') ? value.slice(value.indexOf(',') + 1) : '')
      }
      reader.onerror = () => reject(new Error('读取文件失败'))
      reader.readAsDataURL(file)
    })
    setFileData(data)
  }

  function buildSamples(): Array<Record<string, unknown>> {
    if (tab === 'paste') return [{ kind: 'text', text: text.trim(), label: '粘贴文本' }]
    if (tab === 'link') return [{ kind: 'url', url: url.trim(), label: '链接样本' }]
    if (tab === 'file') return [{ kind: 'file', name: fileName, data: fileData, label: fileName }]
    return [{ kind: 'chapters', collectionId, chapterIds: selectedChapters, label: '写作台章节' }]
  }

  async function analyze() {
    if (busy) return
    setBusy(true)
    setError('')
    setResult(null)
    try {
      const response = await api.extractVoice({ name: name.trim() || '未命名语气', samples: buildSamples() })
      setResult(response)
      if (response.warnings.length) notify(response.warnings.join('；'), 'info')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }

  async function saveDraft() {
    if (!result || saving) return
    setSaving(true)
    try {
      const created = await api.createVoice({
        name: result.draft.name,
        markdown: result.draft.markdown,
        sourceCount: result.draft.sourceCount,
      })
      await onCreated(created.profile)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setSaving(false)
    }
  }

  const canAnalyze =
    (tab === 'paste' && text.trim().length > 0) ||
    (tab === 'link' && url.trim().length > 0) ||
    (tab === 'file' && Boolean(fileData)) ||
    (tab === 'chapters' && Boolean(collectionId) && selectedChapters.length > 0)

  return (
    <Modal
      open={open}
      title="从文章提取语气档案"
      onClose={onClose}
      width={760}
      footer={
        <>
          <span className="modal-foot-note">
            {result ? (result.engine === 'llm' ? `模型分析完成${result.model ? ` · ${result.model}` : ''}` : result.note || '本地统计版') : '样本默认只留在本地。'}
          </span>
          <div className="modal-foot-actions">
            <button className="wd-btn ghost" type="button" onClick={onClose}>
              取消
            </button>
            <button className="wd-btn secondary" type="button" onClick={() => void analyze()} disabled={busy || !canAnalyze}>
              {busy ? <IconLoader size={15} /> : <IconSparkles size={15} />}
              开始分析
            </button>
            <button className="wd-btn primary" type="button" onClick={() => void saveDraft()} disabled={!result || saving}>
              {saving ? <IconLoader size={15} /> : null}
              保存为档案
            </button>
          </div>
        </>
      }
    >
      <div className="extract-form">
        <label className="wd-field">
          <span>档案名称</span>
          <input type="text" value={name} placeholder="例如：冷峻悬疑 / 温柔日常" onChange={(event) => setName(event.target.value)} />
        </label>

        <div className="extract-tabs" role="tablist">
          {(
            [
              ['paste', '粘贴文本'],
              ['file', '上传文档'],
              ['link', '链接'],
              ['chapters', '从我的作品'],
            ] as Array<[ExtractTab, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              className={tab === id ? 'is-active' : ''}
              onClick={() => setTab(id)}
            >
              {label}
            </button>
          ))}
        </div>

        {tab === 'paste' && (
          <textarea
            className="extract-textarea"
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder="粘贴几段你写过的文章，建议 1000 字以上。多篇之间空一行。"
          />
        )}

        {tab === 'file' && (
          <div className="extract-file">
            <input
              type="file"
              accept=".txt,.md,.markdown,.docx"
              onChange={(event) => {
                const file = event.target.files?.[0]
                if (file) void readFile(file)
              }}
            />
            <span>{fileName ? `已选择：${fileName}` : '支持 .txt / .md / .docx，单文件不超过 10MB'}</span>
          </div>
        )}

        {tab === 'link' && (
          <label className="wd-field">
            <span>文章链接</span>
            <input type="url" value={url} placeholder="https://…" onChange={(event) => setUrl(event.target.value)} />
          </label>
        )}

        {tab === 'chapters' && (
          <div className="extract-chapters">
            {collections.length === 0 ? (
              <p className="wd-muted">还没有作品集合。先在「我的作品」里建一本。</p>
            ) : (
              <>
                <label className="wd-field">
                  <span>作品</span>
                  <select value={collectionId} onChange={(event) => setCollectionId(event.target.value)}>
                    {collections.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="extract-chapter-list">
                  {chapters.map((chapter) => (
                    <label key={chapter.id} className="extract-chapter">
                      <input
                        type="checkbox"
                        checked={selectedChapters.includes(chapter.id)}
                        onChange={(event) => {
                          setSelectedChapters((current) =>
                            event.target.checked ? [...current, chapter.id] : current.filter((id) => id !== chapter.id),
                          )
                        }}
                      />
                      <span>{chapter.title}</span>
                      <small>{chapter.words} 字</small>
                    </label>
                  ))}
                  {chapters.length === 0 && <p className="wd-muted">这本还没有章节。</p>}
                </div>
              </>
            )}
          </div>
        )}

        {error && <p className="wd-message is-bad">{error}</p>}

        {result && (
          <div className="extract-result">
            <div className="extract-result-head">
              <span className={`wd-pill${result.engine === 'local' ? ' quiet' : ''}`}>
                {result.engine === 'llm' ? '模型分析' : '本地统计版'}
              </span>
              <span>{result.note || '可编辑后保存'}</span>
            </div>
            <textarea
              className="voice-markdown preview"
              value={result.draft.markdown}
              onChange={(event) => setResult({ ...result, draft: { ...result.draft, markdown: event.target.value } })}
            />
          </div>
        )}
      </div>
    </Modal>
  )
}