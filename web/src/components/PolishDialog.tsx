import { useEffect, useRef, useState } from 'react'
import { api } from '../api'
import { IconLoader, IconSparkles } from '../icons'
import { Modal } from './Modal'

export type PolishMode = 'chapter' | 'selection'

interface PolishDialogProps {
  open: boolean
  mode: PolishMode
  /** 选中模式下要润色的原文。 */
  text?: string
  collectionId: string
  chapterId?: string
  onClose: () => void
  onApply: (text: string) => void | Promise<void>
  onNotify: (message: string, kind?: 'ok' | 'bad' | 'info') => void
}

export function PolishDialog({
  open,
  mode,
  text,
  collectionId,
  chapterId,
  onClose,
  onApply,
  onNotify,
}: PolishDialogProps) {
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState('')
  const [error, setError] = useState('')
  const [model, setModel] = useState('')
  const [note, setNote] = useState('')
  const requestRef = useRef(0)

  useEffect(() => {
    if (!open) return
    setResult('')
    setError('')
    setModel('')
    setNote('')
    void run()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  async function run() {
    const seq = requestRef.current + 1
    requestRef.current = seq
    setLoading(true)
    setError('')
    setResult('')
    setModel('')
    setNote('')
    try {
      const response = await api.aiPolish({
        collectionId,
        chapterId,
        mode,
        text: mode === 'selection' ? text || '' : undefined,
      })
      if (requestRef.current !== seq) return
      setResult(response.text)
      setModel(response.model)
      setNote(response.note || '')
    } catch (cause) {
      if (requestRef.current !== seq) return
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      if (requestRef.current === seq) setLoading(false)
    }
  }

  async function copy() {
    const value = result.trim()
    if (!value) return
    try {
      await navigator.clipboard.writeText(value)
      onNotify('已复制润色结果', 'ok')
    } catch {
      onNotify('复制失败，可以手动选中文本复制', 'bad')
    }
  }

  return (
    <Modal
      open={open}
      title={mode === 'selection' ? '润色选中段落' : '润色本章正文'}
      onClose={onClose}
      width={760}
      height={mode === 'selection' ? 460 : 620}
      resizable
      sizeKey={`polish-${mode}`}
      footer={
        <>
          <span className="modal-foot-note">
            {loading
              ? '正在润色…'
              : error
                ? '润色没有完成，可以重试。'
                : model
                  ? `模型：${model}${note ? ` · ${note}` : ''} · 先预览，确认后再替换`
                  : '先预览，确认后再替换'}
          </span>
          <div className="modal-foot-actions">
            <button className="wd-btn ghost" type="button" onClick={onClose}>
              取消
            </button>
            <button className="wd-btn secondary" type="button" onClick={() => void copy()} disabled={!result.trim()}>
              复制
            </button>
            <button
              className="wd-btn primary"
              type="button"
              onClick={() => void onApply(result)}
              disabled={!result.trim() || loading}
            >
              {mode === 'selection' ? '替换选中' : '替换正文'}
            </button>
          </div>
        </>
      }
    >
      <div className="polish-dialog">
        <p className="polish-hint">
          {mode === 'selection'
            ? '只润色选中的段落，其他正文不动。'
            : '润色整章：只调整措辞、语病与节奏，不增删情节。'}
        </p>
        {loading ? (
          <div className="polish-loading">
            <IconLoader size={16} />
            正在润色，通常需要几秒…
          </div>
        ) : error ? (
          <div className="polish-error">
            <p className="wd-message is-bad">{error}</p>
            <button className="wd-btn secondary" type="button" onClick={() => void run()}>
              <IconSparkles size={14} />
              重试
            </button>
          </div>
        ) : (
          <textarea
            className="polish-output"
            value={result}
            spellCheck={false}
            onChange={(event) => setResult(event.target.value)}
          />
        )}
      </div>
    </Modal>
  )
}