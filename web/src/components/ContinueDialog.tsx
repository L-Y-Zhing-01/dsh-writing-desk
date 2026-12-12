import { useEffect, useRef, useState } from 'react'
import { streamAi } from '../api'
import { IconClose, IconLoader, IconSparkles } from '../icons'
import type { ChapterDetail, Collection } from '../types'
import { countWords, formatNumber } from '../utils'
import { Modal } from './Modal'

interface ContinueDialogProps {
  open: boolean
  collection: Collection
  chapter: ChapterDetail
  countPunctuation?: boolean
  onClose: () => void
  onBeforeGenerate: () => Promise<void>
  onInsert: (text: string) => void | Promise<void>
}

export function ContinueDialog({
  open,
  collection,
  chapter,
  countPunctuation = false,
  onClose,
  onBeforeGenerate,
  onInsert,
}: ContinueDialogProps) {
  const currentWords = countWords(chapter.content, { countPunctuation })
  const [targetWords, setTargetWords] = useState(3000)
  const [instruction, setInstruction] = useState('')
  const [generated, setGenerated] = useState('')
  const [generating, setGenerating] = useState(false)
  const [error, setError] = useState('')
  const [meta, setMeta] = useState<{ model?: string; remaining?: number } | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  // 关闭弹窗时中止请求，避免后台继续生成、继续占用模型。
  useEffect(() => {
    if (open) return
    abortRef.current?.abort()
    abortRef.current = null
    setGenerating(false)
  }, [open])

  useEffect(() => {
    return () => {
      abortRef.current?.abort()
      abortRef.current = null
    }
  }, [])

  useEffect(() => {
    if (!open) return
    setTargetWords(Math.max(1000, currentWords + 1200))
    setInstruction('')
    setGenerated('')
    setError('')
    setMeta(null)
  }, [open, chapter.id, currentWords])

  async function generate() {
    if (generating) return
    setGenerating(true)
    setGenerated('')
    setError('')
    setMeta(null)
    const controller = new AbortController()
    abortRef.current = controller
    try {
      await onBeforeGenerate()
      await streamAi(
        {
          task: 'continue',
          collectionId: collection.id,
          chapterId: chapter.id,
          targetWords,
          instruction,
        },
        {
          onMeta: (value) => setMeta({ model: value.model, remaining: value.remaining }),
          onDelta: (text) => setGenerated((prev) => prev + text),
          onDone: (payload) => setGenerated(payload.text || ''),
        },
        controller.signal,
      )
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setGenerating(false)
      abortRef.current = null
    }
  }

  function stop() {
    abortRef.current?.abort()
    abortRef.current = null
    setGenerating(false)
  }

  const remaining = Math.max(0, targetWords - currentWords)

  return (
    <Modal
      open={open}
      title={`续写本章 · ${chapter.title || '未命名'}`}
      onClose={() => {
        if (generating) stop()
        onClose()
      }}
      width={820}
      footer={
        <>
          <span className="modal-foot-note">
            {generating ? '正在生成，可随时停止。' : meta?.model ? `模型：${meta.model}` : '生成结果先预览，确认后再插入正文。'}
          </span>
          <div className="modal-foot-actions">
            <button className="wd-btn ghost" type="button" onClick={onClose} disabled={generating}>
              取消
            </button>
            <button className="wd-btn primary" type="button" onClick={() => void onInsert(generated)} disabled={!generated.trim() || generating}>
              插入正文末尾
            </button>
          </div>
        </>
      }
    >
      <div className="continue-dialog">
        <div className="continue-facts">
          <div>
            <span>本章已写</span>
            <strong>{formatNumber(currentWords)} 字</strong>
          </div>
          <div>
            <span>目标总字数</span>
            <input
              type="number"
              min={maxTargetFloor(currentWords)}
              max={12000}
              step={100}
              value={targetWords}
              onChange={(event) => setTargetWords(Number(event.target.value))}
            />
          </div>
          <div>
            <span>预计续写</span>
            <strong>{formatNumber(remaining)} 字</strong>
          </div>
        </div>

        <p className="wd-hint">
          上下文会带上：上一章章纲与结尾、本章章纲、本章已写内容。续写会按“本章总字数”约束，而不是单纯凑一段长度。
        </p>

        <label className="wd-field">
          <span>续写方向（可选）</span>
          <textarea
            rows={2}
            value={instruction}
            onChange={(event) => setInstruction(event.target.value)}
            placeholder="例如：让沈砚发现打火机，但先不解释来源。"
          />
        </label>

        <div className={`continue-preview${generating ? ' is-generating' : ''}`}>
          {generated ? (
            <div className="generated-text">{generated}</div>
          ) : (
            <p>{generating ? '正在生成…' : '生成结果会出现在这里。'}</p>
          )}
        </div>

        {error && <p className="wd-message is-bad">{error}</p>}

        <div className="continue-actions">
          {generating ? (
            <button className="wd-btn secondary" type="button" onClick={stop}>
              <IconClose size={15} />
              停止
            </button>
          ) : (
            <button className="wd-btn primary" type="button" onClick={() => void generate()}>
              <IconSparkles size={15} />
              开始续写
            </button>
          )}
          <button className="wd-btn ghost" type="button" onClick={() => setGenerated('')} disabled={!generated || generating}>
            清空
          </button>
          {generating && (
            <span className="continue-generating">
              <IconLoader size={14} /> 生成中…
            </span>
          )}
        </div>
      </div>
    </Modal>
  )
}

function maxTargetFloor(currentWords: number) {
  return Math.max(500, currentWords + 200)
}