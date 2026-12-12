import { useMemo, useRef, useState } from 'react'
import { api } from '../api'
import { useApp } from '../app-context'
import { IconArrowRight, IconCheck, IconEdit, IconFolder, IconLoader, IconPlus, IconTrash, IconUndo } from '../icons'
import { COVER_ACCEPT, MAX_COVER_BYTES, MAX_COVER_LABEL, formatWords, relativeTime } from '../utils'
import type { Collection, CollectionStatus } from '../types'
import { Modal } from '../components/Modal'
import { OutlineModal } from '../components/OutlineModal'

type Filter = 'all' | CollectionStatus

/** 把文件读成 base64（不带 data: 前缀）。 */
function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const value = String(reader.result || '')
      const at = value.indexOf(',')
      resolve(at >= 0 ? value.slice(at + 1) : value)
    }
    reader.onerror = () => reject(new Error('读取图片失败'))
    reader.readAsDataURL(file)
  })
}

export function WorksPage() {
  const { collections, refreshAll, openCollection, notify } = useApp()
  const [filter, setFilter] = useState<Filter>('all')
  const [dialog, setDialog] = useState<'create' | 'rename' | null>(null)
  const [target, setTarget] = useState<Collection | null>(null)
  const [name, setName] = useState('')
  const [genre, setGenre] = useState('')
  const [targetWords, setTargetWords] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [outlineTarget, setOutlineTarget] = useState<Collection | null>(null)
  const [coverTarget, setCoverTarget] = useState<Collection | null>(null)
  const [coverBusy, setCoverBusy] = useState(false)
  const [coverError, setCoverError] = useState('')
  const coverInputRef = useRef<HTMLInputElement | null>(null)

  const filtered = useMemo(() => {
    return collections.filter((item) => filter === 'all' || item.status === filter)
  }, [collections, filter])

  function openCreate() {
    setDialog('create')
    setTarget(null)
    setName('')
    setGenre('')
    setTargetWords('')
    setError('')
  }

  function openRename(collection: Collection) {
    setDialog('rename')
    setTarget(collection)
    setName(collection.name)
    setGenre(collection.genre)
    setTargetWords(collection.targetWords ? String(collection.targetWords) : '')
    setError('')
  }

  async function submit() {
    if (busy) return
    const trimmed = name.trim()
    if (!trimmed) {
      setError('请给作品集合起一个名字。')
      return
    }
    setBusy(true)
    setError('')
    try {
      if (dialog === 'create') {
        const result = await api.createCollection({
          name: trimmed,
          genre: genre.trim() || undefined,
          targetWords: Number(targetWords) || undefined,
        })
        await refreshAll()
        notify(`已创建「${result.collection.name}」`, 'ok')
        setDialog(null)
        openCollection(result.collection.id)
      } else if (target) {
        const patch: Partial<Collection> = { name: trimmed }
        await api.updateCollection(target.id, patch)
        await refreshAll()
        notify('已重命名', 'ok')
        setDialog(null)
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }

  async function toggleStatus(collection: Collection) {
    const next: CollectionStatus = collection.status === 'completed' ? 'serial' : 'completed'
    try {
      await api.updateCollection(collection.id, { status: next })
      await refreshAll()
      notify(next === 'completed' ? '已标记完结' : '已改回连载中', 'ok')
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : String(cause), 'bad')
    }
  }

  async function remove(collection: Collection) {
    if (!window.confirm(`删除「${collection.name}」？\n\n作品文件夹会移到写作库的 _trash 回收站，不会立刻永久删除。`)) return
    try {
      await api.deleteCollection(collection.id)
      await refreshAll()
      notify('已移到回收站', 'ok')
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : String(cause), 'bad')
    }
  }

  async function uploadCover(file: File) {
    if (!coverTarget || coverBusy) return
    if (file.size > MAX_COVER_BYTES) {
      setCoverError(`封面不能超过 ${MAX_COVER_LABEL}`)
      return
    }
    setCoverBusy(true)
    setCoverError('')
    try {
      const data = await readFileAsBase64(file)
      const result = await api.uploadCover(coverTarget.id, { data, mime: file.type })
      await refreshAll()
      setCoverTarget(result.collection)
      notify('封面已更新', 'ok')
    } catch (cause) {
      setCoverError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setCoverBusy(false)
      if (coverInputRef.current) coverInputRef.current.value = ''
    }
  }

  async function dropCover() {
    if (!coverTarget || coverBusy) return
    setCoverBusy(true)
    setCoverError('')
    try {
      const result = await api.clearCover(coverTarget.id)
      await refreshAll()
      setCoverTarget(result.collection)
      notify('已恢复默认封面', 'ok')
    } catch (cause) {
      setCoverError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setCoverBusy(false)
    }
  }

  return (
    <div className="page works-page">
      <div className="page-head">
        <div>
          <h1>我的作品</h1>
          <p>一个作品集合就是一个文件夹。按最近编辑时间排列。</p>
        </div>
        <button className="wd-btn primary" type="button" onClick={openCreate}>
          <IconPlus size={15} />
          新建集合
        </button>
      </div>

      <div className="works-toolbar">
        <div className="segmented" role="tablist" aria-label="作品筛选">
          {(
            [
              ['all', `全部 ${collections.length}`],
              ['serial', `连载中 ${collections.filter((item) => item.status === 'serial').length}`],
              ['completed', `已完结 ${collections.filter((item) => item.status === 'completed').length}`],
            ] as Array<[Filter, string]>
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              className={filter === value ? 'is-active' : ''}
              onClick={() => setFilter(value)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="works-empty wd-card">
          <div className="works-empty-icon">
            <IconFolder size={28} />
          </div>
          <h2>{collections.length === 0 ? '还没有作品' : '这个筛选下没有作品'}</h2>
          <p>{collections.length === 0 ? '建一本新书，写下第一章。' : '换个筛选，或新建一本。'}</p>
          <button className="wd-btn primary" type="button" onClick={openCreate}>
            <IconPlus size={15} />
            新建作品集合
          </button>
        </div>
      ) : (
        <div className="works-grid">
          {filtered.map((collection, index) => (
            <article
              key={collection.id}
              className={`work-card cover-${index % 6}`}
              onClick={() => setOutlineTarget(collection)}
            >
              <div className={`work-cover${collection.cover ? ' has-image' : ''}`}>
                {collection.cover ? (
                  <img
                    className="work-cover-img"
                    src={api.coverUrl(collection.id, collection.updatedAt)}
                    alt={`${collection.name} 的封面`}
                    loading="lazy"
                  />
                ) : (
                  <span className="work-cover-title" aria-hidden="true">
                    {collection.name.slice(0, 6)}
                  </span>
                )}
                <span className="work-cover-genre">{collection.genre || '未设题材'}</span>
                <span className={`status-pill is-${collection.status}`}>
                  {collection.status === 'completed' ? '已完结' : '连载中'}
                </span>
              </div>
              <div className="work-body">
                <h2 title={collection.name}>{collection.name}</h2>
                <p className="work-sub">
                  {collection.chapterCount > 0
                    ? `${collection.chapterCount} 章 · ${collection.lastChapterTitle ? `写到「${collection.lastChapterTitle}」` : '最近编辑'}`
                    : '还没有章节'}
                </p>
                <div className="work-stats">
                  <span>{formatWords(collection.totalWords)}</span>
                  <span>{relativeTime(collection.updatedAt)}</span>
                </div>
                <div className="work-actions" onClick={(event) => event.stopPropagation()}>
                  <button className="wd-btn tiny secondary" type="button" onClick={() => setOutlineTarget(collection)}>
                    大纲
                  </button>
                  <button className="wd-btn tiny primary" type="button" onClick={() => openCollection(collection.id)}>
                    进入
                    <IconArrowRight size={13} />
                  </button>
                  <button
                    className="wd-icon-btn tiny"
                    type="button"
                    onClick={() => {
                      setCoverError('')
                      setCoverTarget(collection)
                    }}
                    aria-label="封面"
                    title={collection.cover ? '更换或清除封面' : '上传封面'}
                  >
                    <IconFolder size={15} />
                  </button>
                  <button className="wd-icon-btn tiny" type="button" onClick={() => openRename(collection)} aria-label="重命名">
                    <IconEdit size={15} />
                  </button>
                  <button
                    className="wd-icon-btn tiny"
                    type="button"
                    onClick={() => void toggleStatus(collection)}
                    aria-label={collection.status === 'completed' ? '改回连载中' : '标记完结'}
                    title={collection.status === 'completed' ? '改回连载中' : '标记完结'}
                  >
                    {collection.status === 'completed' ? <IconUndo size={15} /> : <IconCheck size={15} />}
                  </button>
                  <button className="wd-icon-btn tiny danger" type="button" onClick={() => void remove(collection)} aria-label="删除">
                    <IconTrash size={15} />
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      <Modal
        open={dialog !== null}
        title={dialog === 'create' ? '新建作品集合' : '重命名作品集合'}
        onClose={() => setDialog(null)}
        width={520}
        footer={
          <>
            <span className="modal-foot-note">名称会同时作为文件夹名；非法字符会自动清理。</span>
            <div className="modal-foot-actions">
              <button className="wd-btn ghost" type="button" onClick={() => setDialog(null)}>
                取消
              </button>
              <button className="wd-btn primary" type="button" onClick={() => void submit()} disabled={busy}>
                {busy ? <IconLoader size={15} /> : null}
                {dialog === 'create' ? '创建并开始写' : '保存'}
              </button>
            </div>
          </>
        }
      >
        <div className="form-stack">
          <label className="wd-field">
            <span>作品名称</span>
            <input
              autoFocus
              type="text"
              value={name}
              maxLength={60}
              placeholder="例如：长夜将明"
              onChange={(event) => setName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') void submit()
              }}
            />
          </label>
          {dialog === 'create' && (
            <>
              <label className="wd-field">
                <span>题材（可选）</span>
                <input
                  type="text"
                  value={genre}
                  maxLength={40}
                  placeholder="悬疑 / 科幻 / 古言…"
                  onChange={(event) => setGenre(event.target.value)}
                />
              </label>
              <label className="wd-field">
                <span>目标字数（可选）</span>
                <input
                  type="number"
                  min={0}
                  step={10000}
                  value={targetWords}
                  placeholder="800000"
                  onChange={(event) => setTargetWords(event.target.value)}
                />
              </label>
            </>
          )}
          {error && <p className="wd-message is-bad">{error}</p>}
        </div>
      </Modal>

      <OutlineModal collection={outlineTarget} onClose={() => setOutlineTarget(null)} />

      <Modal
        open={Boolean(coverTarget)}
        title={coverTarget ? `封面 · ${coverTarget.name}` : '封面'}
        onClose={() => setCoverTarget(null)}
        width={520}
        footer={
          <>
            <span className="modal-foot-note">支持 PNG / JPEG / WebP / GIF，不超过 8MB。</span>
            <div className="modal-foot-actions">
              {coverTarget?.cover ? (
                <button className="wd-btn ghost" type="button" onClick={() => void dropCover()} disabled={coverBusy}>
                  恢复默认封面
                </button>
              ) : null}
              <button className="wd-btn ghost" type="button" onClick={() => setCoverTarget(null)}>
                关闭
              </button>
              <button
                className="wd-btn primary"
                type="button"
                onClick={() => coverInputRef.current?.click()}
                disabled={coverBusy}
              >
                {coverBusy ? <IconLoader size={15} /> : <IconFolder size={15} />}
                {coverTarget?.cover ? '更换图片' : '上传图片'}
              </button>
            </div>
          </>
        }
      >
        <div className="cover-editor">
          <div className={`cover-preview${coverTarget?.cover ? ' has-image' : ''}`}>
            {coverTarget?.cover ? (
              <img src={api.coverUrl(coverTarget.id, coverTarget.updatedAt)} alt="当前封面预览" />
            ) : (
              <div className="cover-preview-fallback">
                <strong>{coverTarget?.name || '未命名'}</strong>
                <span>默认封面 · 按作品名生成</span>
              </div>
            )}
          </div>
          <div className="cover-editor-side">
            <p className="wd-hint">
              {coverTarget?.cover
                ? '当前使用你上传的封面。清除后会回到按作品名生成的默认封面。'
                : '还没有上传封面，现在显示的是内置默认封面。'}
            </p>
            <p className="wd-hint">封面保存在作品文件夹的 cover/ 下，可随写作库一起备份。</p>
            {coverError && <p className="wd-message is-bad">{coverError}</p>}
          </div>
          <input
            ref={coverInputRef}
            type="file"
            accept={COVER_ACCEPT}
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0]
              if (file) void uploadCover(file)
            }}
          />
        </div>
      </Modal>
    </div>
  )
}