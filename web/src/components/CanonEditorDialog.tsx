import { useEffect, useMemo, useState } from 'react'
import { api } from '../api'
import { useApp } from '../app-context'
import { IconLoader } from '../icons'
import type { CanonItem, ChapterMeta, Collection } from '../types'
import { CanonFields, EMPTY_CANON_OPTIONS, type CanonKind, type CanonOptions } from './CanonForm'
import { Modal } from './Modal'

/**
 * 角色 / 设定 / 伏笔的统一新建与编辑弹窗。
 *
 * 在此之前，「正文右键新建角色」和「右侧资料栏新增角色」是两套各自实现的弹窗，
 * 字段顺序、默认值、取值按钮都不一样，同一个卡片被写了两遍。
 * 现在两者都走这里：只有一个 draft 状态、一套保存逻辑、一份默认值。
 */

export type CanonSectionKind = CanonKind

/** 正文右键菜单里的三种新建类型，映射到资料分区。 */
export type QuickCanonKind = 'character' | 'world' | 'foreshadow'

const SECTION_LABEL: Record<CanonSectionKind, string> = {
  characters: '角色',
  world: '设定',
  foreshadow: '伏笔',
}

/** 各分区的空白草稿。新建和编辑共用同一份起点定义，避免两边默认值漂移。 */
function emptyCanonDraft(kind: CanonSectionKind, activeChapterId = ''): CanonItem {
  if (kind === 'characters') {
    return { id: '', name: '', role: '配角', group: '', goal: '', skills: '', personality: '', background: '', notes: '' }
  }
  if (kind === 'world') {
    return { id: '', title: '', category: '规则', group: '', content: '' }
  }
  return {
    id: '',
    title: '',
    detail: '',
    status: 'planted',
    plantedChapterId: activeChapterId,
    chapterIds: activeChapterId ? [activeChapterId] : [],
  }
}

/**
 * 从选中文字构造初始草稿：短文本当名字，长文本当描述。
 * 这是「右键新建」唯一的智能补全入口。
 */
function draftFromSelection(
  kind: CanonSectionKind,
  text: string,
  options: { activeChapterId?: string; fallbackName?: string } = {},
): CanonItem {
  const base = emptyCanonDraft(kind, options.activeChapterId || '')
  const value = String(text || '').trim()
  if (!value) {
    if (kind === 'characters' && options.fallbackName) return { ...base, name: options.fallbackName }
    return base
  }

  if (kind === 'characters') {
    const isName = value.length <= 12
    return {
      ...base,
      name: isName ? value : options.fallbackName || '',
      personality: isName ? '' : value,
    }
  }
  if (kind === 'world') {
    const isName = value.length <= 20
    return {
      ...base,
      title: isName ? value : value.slice(0, 20),
      content: isName ? '' : value,
    }
  }
  return {
    ...base,
    title: value.slice(0, 20),
    detail: value,
  }
}

export interface CanonEditorState {
  mode: 'new' | 'edit'
  kind: CanonSectionKind
  /** 编辑已有条目时传入；新建时留空。 */
  item?: CanonItem
  /** 右键新建时的选中文字。 */
  selection?: string
  /** 额外预填（例如从审稿结果采纳的新伏笔）。 */
  prefill?: Partial<CanonItem>
}

interface CanonEditorDialogProps {
  open: boolean
  state: CanonEditorState | null
  collection: Collection | null
  chapters: ChapterMeta[]
  activeChapterId?: string
  onClose: () => void
  onSaved: (item: CanonItem) => void
}

export function CanonEditorDialog({
  open,
  state,
  collection,
  chapters,
  activeChapterId = '',
  onClose,
  onSaved,
}: CanonEditorDialogProps) {
  const { notify } = useApp()
  const [draft, setDraft] = useState<CanonItem>(() => emptyCanonDraft('characters', activeChapterId))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  /**
   * 新建 / 编辑共用的下拉候选，只有一个状态、一个来源：打开弹窗时从磁盘读取当前分区。
   * 两个模式下把同一个 options 传给 CanonFields，分组 / 定位 / 分类下拉必然一致。
   */
  const [options, setOptions] = useState<CanonOptions>(EMPTY_CANON_OPTIONS)

  const kind = state?.kind || 'characters'

  useEffect(() => {
    if (!open || !collection || kind === 'foreshadow') {
      setOptions(EMPTY_CANON_OPTIONS)
      return
    }
    let cancelled = false
    api
      .readCanon(collection.id, kind)
      .then((result) => {
        if (cancelled) return
        const items = result.data.items || []
        const sorted = (values: string[]) =>
          [...new Set(values.map((value) => value.trim()).filter(Boolean))].sort((a, b) =>
            a.localeCompare(b, 'zh-CN'),
          )
        setOptions({
          groups: sorted(items.map((item) => item.group || '')),
          roles: sorted(items.map((item) => item.role || '')),
          categories: sorted(items.map((item) => item.category || '')),
        })
      })
      .catch(() => {
        if (!cancelled) setOptions(EMPTY_CANON_OPTIONS)
      })
    return () => {
      cancelled = true
    }
  }, [open, collection, kind])

  // 每次打开都按当前 state 重建草稿，保证两种入口拿到的初始值完全一致。
  useEffect(() => {
    if (!open || !state) return
    setError('')
    if (state.mode === 'edit' && state.item) {
      setDraft({ ...state.item })
      return
    }
    const base = draftFromSelection(state.kind, state.selection || '', { activeChapterId })
    setDraft(state.prefill ? { ...base, ...state.prefill } : base)
  }, [open, state, activeChapterId])

  const title = useMemo(() => {
    const label = SECTION_LABEL[kind]
    const prefix = state?.mode === 'edit' ? '编辑' : '新建'
    const suffix = state?.mode === 'new' && state.selection ? ' · 来自选中文字' : ''
    return `${prefix}${label}${suffix}`
  }, [kind, state])

  function patch(next: Partial<CanonItem>) {
    setDraft((current) => ({ ...current, ...next }))
  }

  async function submit() {
    if (busy || !collection || !state) return
    setBusy(true)
    setError('')
    try {
      // 每次都读最新列表再写回，避免弹窗开着时别处改动被覆盖。
      const current = await api.readCanon(collection.id, kind)
      const items = current.data.items || []
      const id = state.mode === 'edit' && draft.id ? draft.id : crypto.randomUUID()
      const next = { ...draft, id, updatedAt: new Date().toISOString() }
      const nextItems =
        state.mode === 'edit'
          ? items.map((item) => (item.id === id ? next : item))
          : [...items, next]
      // 带上分组顺序：不能因为保存一条资料就把侧栏的拖动排序丢掉。
      const result = await api.saveCanon(collection.id, kind, {
        schemaVersion: 1,
        items: nextItems,
        groupOrder: current.data.groupOrder || [],
      })
      const saved = result.data.items?.find((item) => item.id === id) || next
      notify(state.mode === 'edit' ? '资料已保存' : `已新建${SECTION_LABEL[kind]}`, 'ok')
      onSaved(saved)
      onClose()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      title={title}
      onClose={onClose}
      width={680}
      height={600}
      resizable
      sizeKey={`canon-${kind}`}
      footer={
        <>
          <span className="modal-foot-note">拖动右下角调整大小 · 只保存到当前作品集合。</span>
          <div className="modal-foot-actions">
            <button className="wd-btn ghost" type="button" onClick={onClose}>
              取消
            </button>
            <button className="wd-btn primary" type="button" onClick={() => void submit()} disabled={busy}>
              {busy ? <IconLoader size={15} /> : null}
              保存
            </button>
          </div>
        </>
      }
    >
      <div className="form-stack canon-form">
        <CanonFields
          kind={kind}
          draft={draft}
          patch={patch}
          options={options}
          chapters={chapters}
        />
        {error && <p className="wd-message is-bad">{error}</p>}
      </div>
    </Modal>
  )
}