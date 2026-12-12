import { useEffect, useRef, useState } from 'react'
import { api } from '../api'
import { useApp } from '../app-context'
import { IconArrowRight, IconLoader, IconSave } from '../icons'
import { formatWords, relativeTime } from '../utils'
import type { Collection } from '../types'
import { Modal } from './Modal'

interface OutlineModalProps {
  collection: Collection | null
  onClose: () => void
}

export function OutlineModal({ collection, onClose }: OutlineModalProps) {
  const { openCollection, refreshAll, notify } = useApp()
  const [outline, setOutline] = useState('')
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const dirtyRef = useRef(false)
  const latestRef = useRef('')
  const savePromiseRef = useRef<Promise<void> | null>(null)
  const saveFailedRef = useRef(false)

  useEffect(() => {
    if (!collection) return
    let cancelled = false
    setLoading(true)
    setError('')
    setStatus('')
    dirtyRef.current = false
    api
      .getOutline(collection.id)
      .then((result) => {
        if (cancelled) return
        setOutline(result.outline)
        latestRef.current = result.outline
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
  }, [collection?.id])

  useEffect(() => {
    if (!collection || !dirtyRef.current) return
    const timer = window.setTimeout(() => {
      void save(true)
    }, 900)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [outline, collection?.id])

  async function save(silent = false) {
    if (!collection) return
    if (savePromiseRef.current) {
      await savePromiseRef.current
      if (dirtyRef.current && !saveFailedRef.current) await save(silent)
      return
    }
    const id = collection.id
    const text = latestRef.current
    const task = (async () => {
      setSaving(true)
      setError('')
      saveFailedRef.current = false
      if (!silent) setStatus('正在保存…')
      try {
        const result = await api.saveOutline(id, text)
        if (latestRef.current === text) {
          dirtyRef.current = false
          setStatus(`已保存 ${new Date(result.updatedAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}`)
        } else {
          setStatus('未保存')
        }
        if (!silent) await refreshAll()
      } catch (cause) {
        saveFailedRef.current = true
        const message = cause instanceof Error ? cause.message : String(cause)
        setError(message)
        if (!silent) notify(message, 'bad')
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

  function change(value: string) {
    setOutline(value)
    latestRef.current = value
    dirtyRef.current = true
    setStatus('未保存')
  }

  async function close() {
    if (dirtyRef.current) await save(true)
    onClose()
  }

  if (!collection) return null

  return (
    <Modal
      open={Boolean(collection)}
      title={`${collection.name} · 集合大纲`}
      onClose={() => void close()}
      width={860}
      footer={
        <>
          <span className="modal-foot-note">
            {loading ? '正在读取…' : saving ? '正在保存…' : status || `${formatWords(collection.totalWords)} · ${collection.chapterCount} 章`}
          </span>
          <div className="modal-foot-actions">
            <button className="wd-btn ghost" type="button" onClick={() => void close()}>
              关闭
            </button>
            <button className="wd-btn primary" type="button" onClick={() => void save()} disabled={saving || loading}>
              {saving ? <IconLoader size={15} /> : <IconSave size={15} />}
              保存大纲
            </button>
            <button
              className="wd-btn secondary"
              type="button"
              onClick={() => {
                onClose()
                openCollection(collection.id, collection.lastChapterId || undefined)
              }}
            >
              进入工作流
              <IconArrowRight size={15} />
            </button>
          </div>
        </>
      }
    >
      <div className="outline-meta">
        <span className={`status-pill is-${collection.status}`}>{collection.status === 'completed' ? '已完结' : '连载中'}</span>
        <span>{collection.genre || '未设题材'}</span>
        <span>最近编辑 {relativeTime(collection.updatedAt)}</span>
        {collection.lastChapterTitle && <span>上次写到「{collection.lastChapterTitle}」</span>}
      </div>
      {loading ? (
        <div className="outline-loading">
          <IconLoader size={18} /> 正在读取大纲…
        </div>
      ) : (
        <textarea
          className="outline-textarea"
          value={outline}
          onChange={(event) => change(event.target.value)}
          placeholder="在这里写整本书的总纲：主线、分卷、关键转折、结局方向…"
          spellCheck={false}
        />
      )}
      {error && <p className="wd-message is-bad">{error}</p>}
      <p className="wd-hint">大纲是普通 Markdown 文件，随作品集合保存；关闭弹窗会自动保存。</p>
    </Modal>
  )
}