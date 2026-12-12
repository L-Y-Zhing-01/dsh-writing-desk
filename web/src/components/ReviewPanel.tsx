import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { IconCheck, IconClose, IconSparkles, IconWarning } from '../icons'
import { REVIEW_COMMANDS } from '../skills'
import type { ReviewIssue, ReviewResponse } from '../types'

interface ReviewPanelProps {
  response: ReviewResponse
  appliedIds: string[]
  foreshadowTitles?: Record<string, string>
  applying?: boolean
  onClose: () => void
  onApplyResolved: (ids: string[]) => void
  onAdoptNew: (item: { title: string; detail: string; evidence: string }) => void
  onIssueClick?: (issue: ReviewIssue) => void
}

const SEVERITY_LABEL: Record<string, string> = {
  error: '必须处理',
  warn: '建议修改',
  info: '可以参考',
}

const PANEL_WIDTH = 400

function clampPanelPosition(x: number, y: number) {
  const width = Math.min(PANEL_WIDTH, Math.max(280, window.innerWidth - 16))
  return {
    x: Math.max(8, Math.min(x, Math.max(8, window.innerWidth - width - 8))),
    y: Math.max(58, Math.min(y, Math.max(58, window.innerHeight - 200))),
  }
}

export function ReviewPanel({
  response,
  appliedIds,
  foreshadowTitles,
  applying,
  onClose,
  onApplyResolved,
  onAdoptNew,
  onIssueClick,
}: ReviewPanelProps) {
  const command = REVIEW_COMMANDS.find((item) => item.id === response.command)
  const result = response.result
  const scoreClass = result.score >= 70 ? 'pass' : result.score >= 40 ? 'warn' : 'fail'
  const [position, setPosition] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('wd:review-pos') || 'null') as { x?: number; y?: number } | null
      if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) {
        return clampPanelPosition(Number(saved.x), Number(saved.y))
      }
    } catch {
      /* ignore */
    }
    return clampPanelPosition(window.innerWidth - PANEL_WIDTH - 36, 150)
  })
  const dragRef = useRef<{ dx: number; dy: number } | null>(null)

  useEffect(() => {
    localStorage.setItem('wd:review-pos', JSON.stringify(position))
  }, [position])

  function onDragStart(event: ReactPointerEvent<HTMLDivElement>) {
    if ((event.target as HTMLElement).closest('button')) return
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = { dx: event.clientX - position.x, dy: event.clientY - position.y }
  }

  function onDragMove(event: ReactPointerEvent<HTMLDivElement>) {
    if (!dragRef.current) return
    const next = clampPanelPosition(event.clientX - dragRef.current.dx, event.clientY - dragRef.current.dy)
    setPosition(next)
  }

  function onDragEnd(event: ReactPointerEvent<HTMLDivElement>) {
    if (!dragRef.current) return
    dragRef.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
  }

  return (
    <section
      className="review-panel is-floating"
      aria-label={command?.label || '审核结果'}
      style={{ left: position.x, top: position.y }}
    >
      <div
        className="review-head review-drag-handle"
        onPointerDown={onDragStart}
        onPointerMove={onDragMove}
        onPointerUp={onDragEnd}
        onPointerCancel={onDragEnd}
      >
        <div className="review-title">
          <span className={`review-score status-${scoreClass}`}>{result.score}</span>
          <div>
            <strong>{response.skillLabel || command?.label || '审核结果'}</strong>
            <span>
              {response.engine === 'llm' ? `模型审阅${response.model ? ` · ${response.model}` : ''}` : '本地规则审阅'}
              {' · 拖动标题移动'}
            </span>
          </div>
        </div>
        <button className="wd-icon-btn tiny" type="button" onClick={onClose} aria-label="关闭审核结果" onPointerDown={(event) => event.stopPropagation()}>
          <IconClose size={15} />
        </button>
      </div>

      <div className="review-body">
        {result.summary && <p className="review-summary">{result.summary}</p>}
        {response.note && <p className="review-note">{response.note}</p>}

        {result.issues.length === 0 ? (
          <div className="review-clean">
            <IconCheck size={16} />
            这一轮没有发现需要处理的问题。
          </div>
        ) : (
          <ul className="review-issues">
            {result.issues.map((issue, index) => (
              <li
                key={index}
                className={`review-issue severity-${issue.severity}${issue.excerpt ? ' is-clickable' : ''}`}
                onClick={() => issue.excerpt && onIssueClick?.(issue)}
                role={issue.excerpt ? 'button' : undefined}
                tabIndex={issue.excerpt ? 0 : undefined}
                onKeyDown={(event) => {
                  if (issue.excerpt && (event.key === 'Enter' || event.key === ' ')) {
                    event.preventDefault()
                    onIssueClick?.(issue)
                  }
                }}
                title={issue.excerpt ? '点击定位到正文中的这句话' : undefined}
              >
                <span className="review-severity">
                  {issue.severity === 'error' ? <IconClose size={13} /> : issue.severity === 'warn' ? <IconWarning size={13} /> : <IconSparkles size={13} />}
                  {SEVERITY_LABEL[issue.severity]}
                </span>
                <div className="review-issue-body">
                  {issue.excerpt && <blockquote>{issue.excerpt}</blockquote>}
                  {issue.problem && <p className="review-problem">{issue.problem}</p>}
                  {issue.advice && <p className="review-advice">{issue.advice}</p>}
                </div>
              </li>
            ))}
          </ul>
        )}

      {result.resolved.length > 0 && (
        <div className="review-subsection">
          <div className="review-subhead">
            <span>建议标记为已回收</span>
            <button
              className="wd-btn tiny secondary"
              type="button"
              onClick={() => onApplyResolved(result.resolved.map((item) => item.id))}
              disabled={applying}
            >
              全部标记
            </button>
          </div>
          {result.resolved.map((item) => (
            <div className="review-resolved" key={item.id}>
              <div>
                <strong>{foreshadowTitles?.[item.id] || item.id}</strong>
                {item.evidence && <span>{item.evidence}</span>}
              </div>
              <button
                className="wd-btn tiny ghost"
                type="button"
                onClick={() => onApplyResolved([item.id])}
                disabled={applying || appliedIds.includes(item.id)}
              >
                {appliedIds.includes(item.id) ? '已回收' : '标记回收'}
              </button>
            </div>
          ))}
        </div>
      )}

      {result.new.length > 0 && (
        <div className="review-subsection">
          <div className="review-subhead">
            <span>本章新埋伏笔</span>
          </div>
          {result.new.map((item, index) => (
            <div className="review-new" key={`${item.title}-${index}`}>
              <div>
                <strong>{item.title}</strong>
                {item.detail && <span>{item.detail}</span>}
                {item.evidence && <small>{item.evidence}</small>}
              </div>
              <button className="wd-btn tiny secondary" type="button" onClick={() => onAdoptNew(item)}>
                加入资料
              </button>
            </div>
          ))}
        </div>
      )}
      </div>
    </section>
  )
}