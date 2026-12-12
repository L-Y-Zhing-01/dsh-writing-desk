import { useEffect, useState } from 'react'
import { api, ApiError } from '../api'
import { IconArrowRight, IconFolder, IconLoader, IconWarning } from '../icons'
import type { Settings, SettingsResponse } from '../types'

interface SetupPageProps {
  settings: Settings
  onDone: () => Promise<void>
}

type Message = { text: string; kind: 'info' | 'ok' | 'bad' }

export function SetupPage({ settings, onDone }: SetupPageProps) {
  const [root, setRoot] = useState(settings.libraryRoot)
  const [meta, setMeta] = useState<SettingsResponse | null>(null)
  const [busy, setBusy] = useState<'pick' | 'save' | 'test' | ''>('')
  const [message, setMessage] = useState<Message>({ text: '', kind: 'info' })
  const [testMessage, setTestMessage] = useState<Message>({ text: '', kind: 'info' })
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    api
      .getSettings()
      .then((response) => {
        if (!cancelled) {
          setMeta(response)
          if (!root) setRoot(response.settings.libraryRoot)
        }
      })
      .catch((cause) => {
        if (!cancelled) setError(cause instanceof Error ? cause.message : String(cause))
      })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const defaultRoot = meta?.defaultRoot || ''

  async function pick() {
    if (busy) return
    setBusy('pick')
    setMessage({ text: '正在打开文件夹选择器…', kind: 'info' })
    try {
      const result = await api.pickFolder()
      if (result.path) {
        setRoot(result.path)
        setMessage({ text: '已选择文件夹，点「保存并验证」写入设置。', kind: 'info' })
      } else if (result.cancelled) {
        setMessage({ text: '已取消选择。', kind: 'info' })
      } else {
        setMessage({ text: '当前环境没有系统文件夹选择器，请直接输入路径。', kind: 'bad' })
      }
    } catch (cause) {
      setMessage({ text: cause instanceof Error ? cause.message : String(cause), kind: 'bad' })
    } finally {
      setBusy('')
    }
  }

  async function save() {
    if (busy) return
    const path = root.trim()
    if (!path) {
      setMessage({ text: '请先选择或输入写作库文件夹。', kind: 'bad' })
      return
    }
    setBusy('save')
    setMessage({ text: '正在保存并验证…', kind: 'info' })
    try {
      const result = await api.saveSettings({ libraryRoot: path })
      setRoot(result.settings.libraryRoot)
      setMessage({
        text: `已保存：${result.validation?.root || result.settings.libraryRoot}${result.validation?.created ? '（已创建）' : ''}，目录可写。`,
        kind: 'ok',
      })
      await onDone()
    } catch (cause) {
      setMessage({ text: cause instanceof Error ? cause.message : String(cause), kind: 'bad' })
    } finally {
      setBusy('')
    }
  }

  async function testWrite() {
    if (busy) return
    const path = root.trim()
    if (!path) {
      setTestMessage({ text: '请先填写写作库位置。', kind: 'bad' })
      return
    }
    setBusy('test')
    setTestMessage({ text: '正在写入测试文件…', kind: 'info' })
    try {
      const result = await api.testWrite(path)
      setTestMessage({ text: `写入成功：${result.file}`, kind: 'ok' })
    } catch (cause) {
      setTestMessage({ text: cause instanceof Error ? cause.message : String(cause), kind: 'bad' })
    } finally {
      setBusy('')
    }
  }

  return (
    <div className="setup">
      <header className="setup-topbar">
        <div className="wd-brand">
          <span className="wd-mark">写</span>
          <div className="wd-brand-text">
            <strong>写作台</strong>
            <span>本地写作工作台 · DSH 插件</span>
          </div>
        </div>
        <span className="setup-status">
          <span className="setup-dot" />
          {error ? '连接失败' : '已连接 Host'}
        </span>
      </header>

      <main className="setup-main">
        <section className="setup-hero">
          <div className="setup-copy">
            <span className="setup-eyebrow">开始之前</span>
            <h1>
              先选一个文件夹，
              <br />
              把故事放在自己手里。
            </h1>
            <p>
              写作台按作品集合保存为普通文件夹：大纲、章节、角色、设定、伏笔和统计都在里面。
              你可以随时备份、迁移，或用别的编辑器打开。
            </p>
            <div className="setup-tags">
              <span>本地文件</span>
              <span>一个作品一个文件夹</span>
              <span>可备份 / 可迁移</span>
            </div>
          </div>
          <div className="setup-art" aria-hidden="true">
            <div className="setup-paper">
              <i className="w60" />
              <i className="w90" />
              <i className="w75" />
              <i className="w85" />
              <i className="w50" />
              <b>写作台</b>
            </div>
            <div className="setup-arrow">
              <span>保存到</span>
            </div>
            <div className="setup-folder">
              <i />
              <strong>我的写作库</strong>
              <span>长夜将明 / 山海食堂 / …</span>
            </div>
          </div>
        </section>

        <section className="setup-grid">
          <article className="wd-card setup-card">
            <div className="wd-card-head">
              <h2>写作库位置</h2>
              <span className="wd-pill">必填</span>
            </div>
            <p className="wd-muted">
              每个作品集合会保存为这个文件夹下的一个子文件夹。第一次使用建议新建一个空文件夹。
            </p>
            <label className="wd-field">
              <span>文件夹路径</span>
              <input
                type="text"
                spellCheck={false}
                value={root}
                placeholder={defaultRoot ? `建议：${defaultRoot}` : '例如 H:\\写作台'}
                onChange={(event) => setRoot(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') void save()
                }}
              />
            </label>
            <div className="wd-row">
              <button className="wd-btn secondary" type="button" onClick={() => void pick()} disabled={Boolean(busy)}>
                {busy === 'pick' ? <IconLoader size={15} /> : <IconFolder size={15} />}
                选择文件夹
              </button>
              <button className="wd-btn primary" type="button" onClick={() => void save()} disabled={Boolean(busy)}>
                {busy === 'save' ? <IconLoader size={15} /> : <IconArrowRight size={15} />}
                保存并验证
              </button>
            </div>
            {message.text && <p className={`wd-message is-${message.kind}`}>{message.text}</p>}
          </article>

          <article className="wd-card setup-card">
            <div className="wd-card-head">
              <h2>连接检查</h2>
              <span className="wd-pill quiet">v{meta?.version || '0.3.0'}</span>
            </div>
            <dl className="wd-kv">
              <div>
                <dt>Host 接口</dt>
                <dd className="mono">/writing-desk/api/ping</dd>
              </div>
              <div>
                <dt>设置文件</dt>
                <dd className="mono" title={meta?.paths.settingsFile}>
                  {meta?.paths.settingsFile || '—'}
                </dd>
              </div>
              <div>
                <dt>当前状态</dt>
                <dd>{root ? '已填写，待验证' : '尚未设置'}</dd>
              </div>
            </dl>
            <button className="wd-btn ghost" type="button" onClick={() => void testWrite()} disabled={Boolean(busy)}>
              {busy === 'test' ? <IconLoader size={15} /> : <IconWarning size={15} />}
              写入测试文件
            </button>
            {testMessage.text && <p className={`wd-message is-${testMessage.kind}`}>{testMessage.text}</p>}
            {error && <p className="wd-message is-bad">{error}</p>}
          </article>
        </section>

        <section className="wd-card setup-note">
          <strong>数据放在哪？</strong>
          <span>
            写作库根目录由你选择；插件自己的设置保存在 <code>~/.dsh/plugin-data/writing-desk/settings.json</code>。
            正文与资料默认只在本机。
          </span>
        </section>
      </main>
    </div>
  )
}