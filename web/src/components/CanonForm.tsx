import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { CanonItem, CanonOptions, ChapterMeta } from '../types'

export type { CanonOptions }

export type CanonKind = 'characters' | 'world' | 'foreshadow'

/** 没有候选时的空值；作为初始 state 使用，避免每处各写一份字面量。 */
export const EMPTY_CANON_OPTIONS: CanonOptions = { groups: [], roles: [], categories: [] }

/**
 * 一组候选值，渲染成 `<datalist>` 供输入框联想。
 * 没有候选时不渲染，避免产出空的 datalist 占位。
 */
function DataList({ id, values }: { id: string; values: string[] }) {
  if (values.length === 0) return null
  return (
    <datalist id={id}>
      {values.map((value) => (
        <option key={value} value={value} />
      ))}
    </datalist>
  )
}

interface FieldProps {
  label: string
  hint?: string
  /** 让这个字段吃掉卡片剩余高度（用于内容/说明这类长文本）。 */
  grow?: boolean
  children: ReactNode
}

/** 统一的字段外壳：标题一行，控件铺满整列。 */
function Field({ label, hint, grow = false, children }: FieldProps) {
  return (
    <label className={`wd-field${grow ? ' is-grow' : ''}`}>
      <span className="wd-field-label">
        {label}
        {hint ? <em>{hint}</em> : null}
      </span>
      {children}
    </label>
  )
}

interface AutoTextAreaProps {
  value: string
  onChange: (value: string) => void
  minRows?: number
  maxRows?: number
  placeholder?: string
  ariaLabel?: string
  /** 铺满所在字段的剩余高度，不再按内容长高。 */
  fill?: boolean
}

/**
 * 自动换行、按内容长高的多行输入。
 * 超过 maxRows 时出现“展开 / 收起”，展开后不再截断高度。
 */
function AutoTextArea({
  value,
  onChange,
  minRows = 2,
  maxRows = 5,
  placeholder,
  ariaLabel,
  fill = false,
}: AutoTextAreaProps) {
  const ref = useRef<HTMLTextAreaElement | null>(null)
  const [expanded, setExpanded] = useState(false)
  const [overflowing, setOverflowing] = useState(false)
  const [widthTick, setWidthTick] = useState(0)

  useLayoutEffect(() => {
    if (fill) return
    const el = ref.current
    if (!el) return
    const style = window.getComputedStyle(el)
    const parsedLineHeight = Number.parseFloat(style.lineHeight)
    const lineHeight = Number.isFinite(parsedLineHeight) ? parsedLineHeight : 20
    const chrome =
      (Number.parseFloat(style.paddingTop) || 0) +
      (Number.parseFloat(style.paddingBottom) || 0) +
      (Number.parseFloat(style.borderTopWidth) || 0) +
      (Number.parseFloat(style.borderBottomWidth) || 0)
    const min = minRows * lineHeight + chrome
    const max = maxRows * lineHeight + chrome
    el.style.height = 'auto'
    const needed = Math.max(el.scrollHeight, min)
    const next = expanded ? needed : Math.min(needed, max)
    el.style.height = `${Math.round(next)}px`
    el.style.overflowY = needed > max + 1 && !expanded ? 'auto' : 'hidden'
    setOverflowing(needed > max + 1)
  }, [value, expanded, minRows, maxRows, widthTick])

  // 卡片（弹窗）被拖动缩放时重新量一次高度。
  useEffect(() => {
    if (fill) return
    const el = ref.current
    if (!el || typeof ResizeObserver === 'undefined') return
    let lastWidth = el.clientWidth
    const observer = new ResizeObserver(() => {
      if (Math.abs(el.clientWidth - lastWidth) < 0.5) return
      lastWidth = el.clientWidth
      setWidthTick((tick) => tick + 1)
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [fill])

  return (
    <div className={`wd-auto${fill ? ' is-fill' : ''}${expanded ? ' is-expanded' : ''}`}>
      <textarea
        ref={ref}
        rows={fill ? undefined : minRows}
        value={value}
        placeholder={placeholder}
        aria-label={ariaLabel}
        onChange={(event) => onChange(event.target.value)}
      />
      {!fill && overflowing ? (
        <button
          className="wd-auto-toggle"
          type="button"
          aria-expanded={expanded}
          onClick={(event) => {
            event.preventDefault()
            setExpanded((current) => !current)
          }}
        >
          {expanded ? '收起' : '展开'}
        </button>
      ) : null}
    </div>
  )
}

interface CanonFieldsProps {
  kind: CanonKind
  draft: CanonItem
  patch: (next: Partial<CanonItem>) => void
  chapters?: ChapterMeta[]
  /**
   * 下拉候选（分组 / 定位 / 分类）。
   * 由调用方从磁盘读取后传入，新建和编辑共用同一份，避免两边候选不一致。
   */
  options?: CanonOptions
  /** 姓名输入框右侧的附加按钮（例如“取名”）。 */
  nameAddon?: ReactNode
}

/** 角色 / 设定 / 伏笔共用的编辑字段。 */
export function CanonFields({
  kind,
  draft,
  patch,
  chapters = [],
  options = EMPTY_CANON_OPTIONS,
  nameAddon,
}: CanonFieldsProps) {
  const { groups, roles, categories } = options
  const groupOptions = <DataList id="canon-group-options" values={groups} />
  const roleOptions = <DataList id="canon-role-options" values={roles} />
  const categoryOptions = <DataList id="canon-category-options" values={categories} />

  if (kind === 'characters') {
    return (
      <>
        <div className="wd-field-grid cols-3">
          <Field label="姓名">
            <div className="inline-field">
              <input
                autoFocus
                type="text"
                value={draft.name || ''}
                onChange={(event) => patch({ name: event.target.value })}
              />
              {nameAddon}
            </div>
          </Field>
          <Field label="定位">
            <input
              type="text"
              list={roles.length > 0 ? 'canon-role-options' : undefined}
              placeholder="主角 / 配角 / 反派…"
              value={draft.role || ''}
              onChange={(event) => patch({ role: event.target.value })}
            />
          </Field>
          <Field label="分组" hint="可新建">
            <input
              type="text"
              list={groups.length > 0 ? 'canon-group-options' : undefined}
              placeholder="主角团 / 警方"
              value={draft.group || ''}
              onChange={(event) => patch({ group: event.target.value })}
            />
          </Field>
        </div>
        {roleOptions}
        {groupOptions}
        <div className="wd-field-grid cols-2">
          <Field label="目标">
            <AutoTextArea
              minRows={2}
              maxRows={3}
              placeholder="这个角色想要什么"
              value={draft.goal || ''}
              onChange={(value) => patch({ goal: value })}
            />
          </Field>
          <Field label="技能" hint="顿号分隔">
            <AutoTextArea
              minRows={2}
              maxRows={3}
              placeholder="法医病理、痕迹鉴定"
              value={draft.skills || ''}
              onChange={(value) => patch({ skills: value })}
            />
          </Field>
        </div>
        <Field label="性格与口吻">
          <AutoTextArea
            minRows={3}
            maxRows={6}
            value={draft.personality || ''}
            onChange={(value) => patch({ personality: value })}
          />
        </Field>
        <Field label="背景">
          <AutoTextArea
            minRows={3}
            maxRows={6}
            value={draft.background || ''}
            onChange={(value) => patch({ background: value })}
          />
        </Field>
        <Field label="备注">
          <AutoTextArea
            minRows={3}
            maxRows={6}
            value={draft.notes || ''}
            onChange={(value) => patch({ notes: value })}
          />
        </Field>
      </>
    )
  }

  if (kind === 'world') {
    return (
      <>
        <div className="wd-field-grid cols-3">
          <Field label="名称">
            <input
              autoFocus
              type="text"
              value={draft.title || ''}
              onChange={(event) => patch({ title: event.target.value })}
            />
          </Field>
          <Field label="分类">
            <input
              type="text"
              list={categories.length > 0 ? 'canon-category-options' : undefined}
              placeholder="地理 / 势力 / 规则…"
              value={draft.category || ''}
              onChange={(event) => patch({ category: event.target.value })}
            />
          </Field>
          <Field label="分组" hint="可新建">
            <input
              type="text"
              list={groups.length > 0 ? 'canon-group-options' : undefined}
              placeholder="地理 / 势力 / 核心规则"
              value={draft.group || ''}
              onChange={(event) => patch({ group: event.target.value })}
            />
          </Field>
        </div>
        {categoryOptions}
        {groupOptions}
        <Field label="内容" grow>
          <AutoTextArea
            fill
            minRows={6}
            maxRows={9}
            value={draft.content || ''}
            onChange={(value) => patch({ content: value })}
          />
        </Field>
      </>
    )
  }

  const chapterOptions = chapters.map((chapter, index) => (
    <option key={chapter.id} value={chapter.id}>
      第 {index + 1} 章 {chapter.title || '未命名'}
    </option>
  ))

  function pickChapter(key: 'plantedChapterId' | 'payoffChapterId', id: string) {
    const chapterIds = [...new Set([...(draft.chapterIds || []), ...(id ? [id] : [])])]
    patch(key === 'plantedChapterId' ? { plantedChapterId: id, chapterIds } : { payoffChapterId: id, chapterIds })
  }

  return (
    <>
      <div className="wd-field-grid cols-2 uneven">
        <Field label="伏笔名称">
          <input
            autoFocus
            type="text"
            value={draft.title || ''}
            onChange={(event) => patch({ title: event.target.value })}
          />
        </Field>
        <Field label="状态">
          <select
            value={draft.status || 'pending'}
            onChange={(event) => patch({ status: event.target.value as CanonItem['status'] })}
          >
            <option value="pending">待埋</option>
            <option value="planted">已埋 · 未回收</option>
            <option value="paid">已回收</option>
          </select>
        </Field>
      </div>
      <div className="wd-field-grid cols-2">
        <Field label="埋设章节">
          <select
            value={draft.plantedChapterId || ''}
            onChange={(event) => pickChapter('plantedChapterId', event.target.value)}
          >
            <option value="">未关联</option>
            {chapterOptions}
          </select>
        </Field>
        <Field label="回收章节">
          <select
            value={draft.payoffChapterId || ''}
            onChange={(event) => pickChapter('payoffChapterId', event.target.value)}
          >
            <option value="">未回收</option>
            {chapterOptions}
          </select>
        </Field>
      </div>
      <Field label="说明" grow>
        <AutoTextArea
          fill
          minRows={5}
          maxRows={8}
          value={draft.detail || ''}
          onChange={(value) => patch({ detail: value })}
        />
      </Field>
    </>
  )
}