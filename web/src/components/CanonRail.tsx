import { useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../api'
import { useApp } from '../app-context'
import { IconChevronDown, IconChevronRight, IconClose, IconEdit, IconLoader, IconPlus, IconSparkles, IconTrash } from '../icons'
import type { CanonData, CanonItem, CanonSection, ChapterMeta, Collection, NameFavorite } from '../types'
import { CanonEditorDialog, type CanonEditorState } from './CanonEditorDialog'
import type { CanonKind } from './CanonForm'
import { Tabs } from './ui'
import { generateNames } from '../names'

const TABS: Array<{ id: CanonKind; label: string }> = [
  { id: 'characters', label: '角色' },
  { id: 'world', label: '设定' },
  { id: 'foreshadow', label: '伏笔' },
]

const STATUS_LABEL: Record<string, string> = {
  pending: '待埋',
  planted: '未回收',
  paid: '已回收',
}

const STYLE_OPTIONS = ['现代', '古风', '西幻']
const GENDER_OPTIONS = ['男', '女', '中性']

/** 「未分组」是一个固定的落尾分组，永远排在最后。 */
const UNGROUPED = '未分组'

/** 伏笔的两个固定分组（已回收在上），用固定 key 避免与自定义组名冲突。 */
const FORESHADOW_PAID = '已回收'
const FORESHADOW_UNPAID = '未回收'

export interface CanonFocus {
  kind: CanonSection
  id: string
}

interface CanonRailProps {
  collection: Collection
  chapters: ChapterMeta[]
  activeChapterId?: string
  revision?: number
  focus?: CanonFocus | null
  onFocusConsumed?: () => void
  onChanged?: () => void
  /** 点击伏笔里的章节引用时跳到该章。 */
  onOpenChapter?: (chapterId: string) => void
  onClose: () => void
}

export function CanonRail({
  collection,
  chapters,
  activeChapterId,
  revision = 0,
  focus,
  onFocusConsumed,
  onChanged,
  onOpenChapter,
  onClose,
}: CanonRailProps) {
  const { notify } = useApp()
  const [tab, setTab] = useState<CanonSection>('characters')
  const [data, setData] = useState<CanonData | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [editorState, setEditorState] = useState<CanonEditorState | null>(null)
  /** 详情面板只记录 id，内容一律从最新的 data 派生，编辑保存后自动读到新值。 */
  const [detailId, setDetailId] = useState<string>('')
  /** 伏笔详情默认折叠：记录当前展开的是哪一条，点击同一条收起、点另一条展开。 */
  const [expandedForeshadowId, setExpandedForeshadowId] = useState<string>('')
  const [nameStyle, setNameStyle] = useState('现代')
  const [nameGender, setNameGender] = useState('男')
  const [candidates, setCandidates] = useState<string[]>([])
  const [renaming, setRenaming] = useState<{ group: string; value: string } | null>(null)
  /** 折叠起来的分组名；持久化到 localStorage，切回本页还保持折叠状态。 */
  const [collapsed, setCollapsed] = useState<Set<string>>(() => {
    try {
      const raw = window.localStorage.getItem('wd:canon-collapsed')
      const parsed = raw ? JSON.parse(raw) : null
      return new Set(Array.isArray(parsed) ? parsed.filter((item) => typeof item === 'string') : [])
    } catch {
      return new Set()
    }
  })
  /** 正在被拖动的分组，以及悬停到哪个分组上。 */
  const [dragging, setDragging] = useState<string | null>(null)
  const [dragOver, setDragOver] = useState<string | null>(null)
  const dragListRef = useRef<string[]>([])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    api
      .readCanon(collection.id, tab)
      .then((result) => {
        if (cancelled) return
        setData(result.data)
        if (tab === 'names') setCandidates(generateNames(nameStyle, nameGender))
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [collection.id, tab, revision])

  const items = useMemo(() => data?.items || [], [data])
  const favorites = useMemo(() => data?.favorites || [], [data])
  const groupOrder = useMemo(() => data?.groupOrder || [], [data])
  /**
   * 分组按保存下来的顺序排列，没记录过的组排在后面（保持字母序）。
   * 「未分组」永远是最后一组。
   */
  const groupedItems = useMemo(() => {
    const groups = new Map<string, CanonItem[]>()
    for (const item of items) {
      const key = (item.group || '').trim() || UNGROUPED
      const list = groups.get(key) || []
      list.push(item)
      groups.set(key, list)
    }

    const rank = new Map(groupOrder.map((name, index) => [name, index]))
    return [...groups.entries()].sort((a, b) => {
      if (a[0] === UNGROUPED) return 1
      if (b[0] === UNGROUPED) return -1
      const left = rank.get(a[0])
      const right = rank.get(b[0])
      if (left !== undefined && right !== undefined) return left - right
      if (left !== undefined) return -1
      if (right !== undefined) return 1
      return a[0].localeCompare(b[0], 'zh-CN')
    })
  }, [items, groupOrder])

  /**
   * 伏笔固定分成「已回收 / 未回收」两组，已回收在上。
   * paid=已回收，其余（pending/planted）都算未回收。
   */
  const foreshadowGroups = useMemo<Array<[string, CanonItem[]]>>(() => {
    const paid = items.filter((item) => item.status === 'paid')
    const unpaid = items.filter((item) => item.status !== 'paid')
    return [
      [FORESHADOW_PAID, paid],
      [FORESHADOW_UNPAID, unpaid],
    ]
  }, [items])

  useEffect(() => {
    if (focus && focus.kind !== tab && focus.kind !== 'names') setTab(focus.kind)
  }, [focus, tab])

  useEffect(() => {
    if (!focus || !data || focus.kind !== tab) return
    const item = (data.items || []).find((entry) => entry.id === focus.id)
    if (!item) return
    if (focus.kind === 'foreshadow') setExpandedForeshadowId(item.id)
    else setDetailId(item.id)
    onFocusConsumed?.()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus, data, tab])

  useEffect(() => {
    setDetailId('')
    setExpandedForeshadowId('')
    setRenaming(null)
  }, [collection.id, tab])

  /**
   * 详情面板的数据源：伏笔用展开 id 派生（默认折叠），其它分区用 detailId 从
   * 最新 items 里找。这样编辑保存后 data 一刷新，详情面板立刻显示新内容，
   * 而不再依赖打开时存下的对象快照。
   */
  const activeDetail: CanonItem | null =
    tab === 'foreshadow'
      ? items.find((item) => item.id === expandedForeshadowId) || null
      : items.find((item) => item.id === detailId) || null

  function closeDetail() {
    if (tab === 'foreshadow') setExpandedForeshadowId('')
    else setDetailId('')
  }

  function chapterLabel(id?: string) {
    if (!id) return ''
    const index = chapters.findIndex((item) => item.id === id)
    return index >= 0 ? `第 ${index + 1} 章 ${chapters[index].title}` : ''
  }

  /** 伏笔的章节引用：有对应章节时渲染成可点跳转的按钮。 */
  function renderChapterRef(prefix: string, chapterId: string) {
    const label = chapterLabel(chapterId)
    if (!label) return <span key={chapterId}>{prefix}：未知章节</span>
    return (
      <button
        key={chapterId}
        type="button"
        className="canon-ref"
        onClick={(event) => {
          event.stopPropagation()
          onOpenChapter?.(chapterId)
        }}
        title={`跳到 ${label}`}
      >
        {prefix}：{label}
      </button>
    )
  }

  function startNew() {
    if (tab === 'names') return
    setEditorState({ mode: 'new', kind: tab })
  }

  function startEdit(item: CanonItem) {
    if (tab === 'names') return
    setEditorState({ mode: 'edit', kind: tab, item })
  }

  /** 写回条目时保留分组顺序，否则拖动排序的结果会被「保存条目」冲掉。 */
  async function persistItems(nextItems: CanonItem[], nextGroupOrder?: string[]) {
    const result = await api.saveCanon(collection.id, tab, {
      schemaVersion: 1,
      items: nextItems,
      groupOrder: nextGroupOrder ?? data?.groupOrder ?? [],
    })
    setData(result.data)
    onChanged?.()
  }

  async function removeItem(item: CanonItem) {
    if (!window.confirm(`删除「${item.name || item.title || '这条资料'}」？`)) return
    try {
      await persistItems(items.filter((entry) => entry.id !== item.id))
      setDetailId((current) => (current === item.id ? '' : current))
      setExpandedForeshadowId((current) => (current === item.id ? '' : current))
      notify('已删除', 'ok')
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : String(cause), 'bad')
    }
  }

  function beginRenameGroup(group: string) {
    setRenaming({ group, value: group === UNGROUPED ? '' : group })
  }

  function toggleCollapsed(group: string) {
    setCollapsed((current) => {
      const next = new Set(current)
      if (next.has(group)) next.delete(group)
      else next.add(group)
      try {
        window.localStorage.setItem('wd:canon-collapsed', JSON.stringify([...next]))
      } catch {
        /* 本地存储不可用时只在本次会话内折叠 */
      }
      return next
    })
  }

  /**
   * 分组拖动排序：按当前可见顺序重排，再把结果写回 groupOrder。
   * 条目本身的顺序不变，只有分组顺序落盘，所以不会动到正文里的任何数据。
   */
  async function moveGroup(from: string, to: string) {
    if (from === to || from === UNGROUPED || to === UNGROUPED) return
    const order = groupedItems.map(([name]) => name)
    const fromIndex = order.indexOf(from)
    const toIndex = order.indexOf(to)
    if (fromIndex < 0 || toIndex < 0) return
    order.splice(toIndex, 0, ...order.splice(fromIndex, 1))
    dragListRef.current = order

    // 先本地生效，拖动的手感不等网络。
    setData((current) =>
      current
        ? { ...current, groupOrder: order.filter((name) => name !== UNGROUPED) }
        : current,
    )
    try {
      const result = await api.saveCanon(collection.id, tab, {
        schemaVersion: 1,
        items,
        groupOrder: order.filter((name) => name !== UNGROUPED),
      })
      setData(result.data)
      onChanged?.()
    } catch (cause) {
      // 失败时把顺序读回来，避免界面和磁盘长期不一致。
      notify(cause instanceof Error ? cause.message : String(cause), 'bad')
      try {
        const fresh = await api.readCanon(collection.id, tab)
        setData(fresh.data)
      } catch {
        /* 读回也失败就保持当前显示 */
      }
    }
  }

  async function commitRenameGroup() {
    if (!renaming) return
    const target = renaming.value.trim()
    const current = renaming.group === '未分组' ? '' : renaming.group
    setRenaming(null)
    if (target === current) return
    try {
      const nextItems = items.map((item) => {
        const key = (item.group || '').trim() || '未分组'
        return key === renaming.group ? { ...item, group: target } : item
      })
      await persistItems(nextItems)
      notify('分组已重命名', 'ok')
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : String(cause), 'bad')
    }
  }

  async function persistFavorites(next: NameFavorite[]) {
    const result = await api.saveCanon(collection.id, 'names', { schemaVersion: 1, favorites: next })
    setData(result.data)
    onChanged?.()
  }

  async function addFavorite(name: string) {
    if (favorites.some((item) => item.name === name)) {
      notify('这个名字已经收藏过了', 'info')
      return
    }
    try {
      await persistFavorites([
        ...favorites,
        { id: crypto.randomUUID(), name, note: '', tags: [], createdAt: new Date().toISOString() },
      ])
      notify(`已收藏「${name}」`, 'ok')
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : String(cause), 'bad')
    }
  }

  async function removeFavorite(id: string) {
    try {
      await persistFavorites(favorites.filter((item) => item.id !== id))
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : String(cause), 'bad')
    }
  }

  /**
   * 一条资料只显示名字：角色取 name，设定取 title。
   * 点击行直接打开与「新建」同一个编辑弹窗（含分组 / 定位 / 分类下拉），
   * 保证再次编辑用到的卡片与新建完全一致。
   */
  function renderItemRow(item: CanonItem) {
    const title = item.name || item.title || '未命名'
    return (
      <button
        type="button"
        key={item.id}
        className={`canon-row${detailId === item.id ? ' is-active' : ''}`}
        onClick={() => startEdit(item)}
        title={`编辑 ${title}`}
      >
        <span className="canon-row-name">{title}</span>
        <span className="canon-row-actions" onClick={(event) => event.stopPropagation()}>
          <span
            className="wd-icon-btn tiny"
            role="button"
            tabIndex={0}
            aria-label="编辑"
            onClick={(event) => {
              event.stopPropagation()
              startEdit(item)
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault()
                event.stopPropagation()
                startEdit(item)
              }
            }}
          >
            <IconEdit size={13} />
          </span>
          <span
            className="wd-icon-btn tiny danger"
            role="button"
            tabIndex={0}
            aria-label="删除"
            onClick={(event) => {
              event.stopPropagation()
              void removeItem(item)
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault()
                event.stopPropagation()
                void removeItem(item)
              }
            }}
          >
            <IconTrash size={13} />
          </span>
        </span>
      </button>
    )
  }

  /** 伏笔行：点击直接打开编辑弹窗，与角色 / 设定列表一致。 */
  function renderForeshadowRow(item: CanonItem) {
    const title = item.title || item.name || '未命名'
    const status = item.status || 'pending'
    return (
      <div
        key={item.id}
        className={`canon-row kind-foreshadow status-${status}${expandedForeshadowId === item.id ? ' is-active' : ''}`}
        onClick={() => startEdit(item)}
        role="button"
        tabIndex={0}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            startEdit(item)
          }
        }}
        title={`编辑 ${title}`}
      >
        <span className={`canon-dot status-${status}`} aria-hidden="true" />
        <span className="canon-row-name">{title}</span>
        <span className="canon-row-actions" onClick={(event) => event.stopPropagation()}>
          <span
            className="wd-icon-btn tiny"
            role="button"
            tabIndex={0}
            aria-label="编辑"
            onClick={(event) => {
              event.stopPropagation()
              startEdit(item)
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault()
                event.stopPropagation()
                startEdit(item)
              }
            }}
          >
            <IconEdit size={13} />
          </span>
          <span
            className="wd-icon-btn tiny danger"
            role="button"
            tabIndex={0}
            aria-label="删除"
            onClick={(event) => {
              event.stopPropagation()
              void removeItem(item)
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault()
                event.stopPropagation()
                void removeItem(item)
              }
            }}
          >
            <IconTrash size={13} />
          </span>
        </span>
      </div>
    )
  }

  return (
    <aside className="canon-rail">
      <div className="canon-head">
        <div>
          <strong>资料</strong>
          <span>随作品集合保存</span>
        </div>
        <button className="wd-icon-btn tiny" type="button" onClick={onClose} aria-label="收起资料栏">
          <IconClose size={16} />
        </button>
      </div>

      <Tabs
        items={TABS}
        value={tab === 'names' ? 'characters' : tab}
        onChange={(id) => setTab(id)}
        ariaLabel="资料分类"
        variant="underline"
        fill
        className="canon-tabs"
      />

      {/* 新增按钮固定在资料栏顶部：以前它在滚动区里，条目一多就得先滚到顶。 */}
      {tab !== 'names' && (
        <div className="canon-toolbar">
          <button className="wd-btn secondary canon-add" type="button" onClick={startNew}>
            <IconPlus size={14} />
            新增{TABS.find((item) => item.id === tab)?.label}
          </button>
        </div>
      )}

      <div className="canon-body">
        {loading && (
          <div className="canon-loading">
            <IconLoader size={16} /> 正在读取…
          </div>
        )}
        {error && <p className="wd-message is-bad">{error}</p>}
        {!loading && activeDetail && (
          <div className="canon-detail">
            <div className="canon-detail-head">
              <strong>{activeDetail.name || activeDetail.title || '未命名'}</strong>
              <button className="wd-icon-btn tiny" type="button" onClick={closeDetail} aria-label="关闭详情">
                <IconClose size={13} />
              </button>
            </div>
            {tab === 'characters' && (
              <dl className="canon-detail-kv">
                {activeDetail.group && <div><dt>分组</dt><dd>{activeDetail.group}</dd></div>}
                {activeDetail.role && <div><dt>定位</dt><dd>{activeDetail.role}</dd></div>}
                {activeDetail.goal && <div><dt>目标</dt><dd>{activeDetail.goal}</dd></div>}
                {activeDetail.skills && <div><dt>技能</dt><dd>{activeDetail.skills}</dd></div>}
                {activeDetail.personality && <div><dt>性格</dt><dd>{activeDetail.personality}</dd></div>}
                {activeDetail.background && <div><dt>背景</dt><dd>{activeDetail.background}</dd></div>}
                {activeDetail.notes && <div><dt>备注</dt><dd>{activeDetail.notes}</dd></div>}
              </dl>
            )}
            {tab === 'world' && (
              <dl className="canon-detail-kv">
                {activeDetail.group && <div><dt>分组</dt><dd>{activeDetail.group}</dd></div>}
                {activeDetail.category && <div><dt>分类</dt><dd>{activeDetail.category}</dd></div>}
                {activeDetail.content && <div><dt>内容</dt><dd>{activeDetail.content}</dd></div>}
              </dl>
            )}
            {tab === 'foreshadow' && (
              <dl className="canon-detail-kv">
                <div><dt>状态</dt><dd>{STATUS_LABEL[activeDetail.status || 'pending']}</dd></div>
                {activeDetail.plantedChapterId && (
                  <div><dt>埋设</dt><dd>{renderChapterRef('埋', activeDetail.plantedChapterId)}</dd></div>
                )}
                {activeDetail.payoffChapterId && (
                  <div><dt>回收</dt><dd>{renderChapterRef('收', activeDetail.payoffChapterId)}</dd></div>
                )}
                {activeDetail.detail && <div><dt>说明</dt><dd>{activeDetail.detail}</dd></div>}
              </dl>
            )}
          </div>
        )}
        {!loading && tab !== 'names' && (
          <>
            {items.length === 0 ? (
              <p className="canon-empty">还没有资料。把出场角色、关键设定和伏笔记在这里，写作时随手可查。</p>
            ) : tab === 'foreshadow' ? (
              <div className="canon-groups">
                {foreshadowGroups.map(([group, list]) => {
                  const collapseKey = `foreshadow:${group}`
                  const isCollapsed = collapsed.has(collapseKey)
                  const isPaid = group === FORESHADOW_PAID
                  return (
                    <section
                      className={`canon-group canon-group-foreshadow${isPaid ? ' is-paid' : ''}${isCollapsed ? ' is-collapsed' : ''}`}
                      key={group}
                    >
                      <div className="canon-group-head">
                        <button
                          className="canon-group-toggle"
                          type="button"
                          aria-expanded={!isCollapsed}
                          onClick={() => toggleCollapsed(collapseKey)}
                          title={isCollapsed ? '展开分组' : '折叠分组'}
                        >
                          {isCollapsed ? <IconChevronRight size={13} /> : <IconChevronDown size={13} />}
                          <span className="canon-group-name">{group}</span>
                          <span className="canon-group-count">{list.length}</span>
                        </button>
                      </div>
                      {!isCollapsed && (
                        <div className="canon-rows">{list.map(renderForeshadowRow)}</div>
                      )}
                    </section>
                  )
                })}
              </div>
            ) : (
              <div className="canon-groups">
                {groupedItems.map(([group, list]) => {
                  const isCollapsed = collapsed.has(group)
                  const canDrag = group !== UNGROUPED && groupedItems.length > 1
                  return (
                    <section
                      className={`canon-group${isCollapsed ? ' is-collapsed' : ''}${
                        dragOver === group && dragging !== group ? ' is-drop-target' : ''
                      }${dragging === group ? ' is-dragging' : ''}`}
                      key={group}
                      onDragOver={
                        canDrag
                          ? (event) => {
                              if (!dragging || dragging === group) return
                              event.preventDefault()
                              event.dataTransfer.dropEffect = 'move'
                              setDragOver(group)
                            }
                          : undefined
                      }
                      onDragLeave={canDrag ? () => setDragOver((current) => (current === group ? null : current)) : undefined}
                      onDrop={
                        canDrag
                          ? (event) => {
                              event.preventDefault()
                              const from = dragging || event.dataTransfer.getData('text/plain')
                              setDragOver(null)
                              setDragging(null)
                              if (from && from !== group) void moveGroup(from, group)
                            }
                          : undefined
                      }
                    >
                      <div
                        className="canon-group-head"
                        draggable={canDrag}
                        onDragStart={
                          canDrag
                            ? (event) => {
                                setDragging(group)
                                dragListRef.current = groupedItems.map(([name]) => name)
                                event.dataTransfer.effectAllowed = 'move'
                                event.dataTransfer.setData('text/plain', group)
                              }
                            : undefined
                        }
                        onDragEnd={() => {
                          setDragging(null)
                          setDragOver(null)
                        }}
                        title={canDrag ? '拖动调整分组顺序' : undefined}
                      >
                        {renaming?.group === group ? (
                          <form
                            className="canon-group-rename"
                            onSubmit={(event) => {
                              event.preventDefault()
                              void commitRenameGroup()
                            }}
                          >
                            <input
                              autoFocus
                              type="text"
                              value={renaming.value}
                              placeholder="新组名，留空移入未分组"
                              onChange={(event) =>
                                setRenaming((current) => (current ? { ...current, value: event.target.value } : current))
                              }
                              onKeyDown={(event) => {
                                if (event.key === 'Escape') {
                                  event.preventDefault()
                                  setRenaming(null)
                                }
                              }}
                            />
                            <button className="wd-text-btn tiny" type="submit">
                              确定
                            </button>
                            <button className="wd-text-btn tiny" type="button" onClick={() => setRenaming(null)}>
                              取消
                            </button>
                          </form>
                        ) : (
                          <>
                            <button
                              className="canon-group-toggle"
                              type="button"
                              aria-expanded={!isCollapsed}
                              onClick={() => toggleCollapsed(group)}
                              title={isCollapsed ? '展开分组' : '折叠分组'}
                            >
                              {isCollapsed ? <IconChevronRight size={13} /> : <IconChevronDown size={13} />}
                              <span className="canon-group-name" onDoubleClick={() => beginRenameGroup(group)}>
                                {group}
                              </span>
                              <span className="canon-group-count">{list.length}</span>
                            </button>
                            <span className="canon-row-actions canon-group-actions">
                              <span
                                className="wd-text-btn tiny"
                                role="button"
                                tabIndex={0}
                                onClick={(event) => {
                                  event.stopPropagation()
                                  beginRenameGroup(group)
                                }}
                                onKeyDown={(event) => {
                                  if (event.key === 'Enter' || event.key === ' ') {
                                    event.preventDefault()
                                    beginRenameGroup(group)
                                  }
                                }}
                              >
                                重命名
                              </span>
                            </span>
                          </>
                        )}
                      </div>
                      {!isCollapsed && <div className="canon-rows">{list.map(renderItemRow)}</div>}
                    </section>
                  )
                })}
              </div>
            )}
          </>
        )}

        {!loading && tab === 'names' && (
          <>
            <div className="name-controls">
              <select value={nameStyle} onChange={(event) => setNameStyle(event.target.value)}>
                {STYLE_OPTIONS.map((style) => (
                  <option key={style}>{style}</option>
                ))}
              </select>
              <select value={nameGender} onChange={(event) => setNameGender(event.target.value)}>
                {GENDER_OPTIONS.map((gender) => (
                  <option key={gender}>{gender}</option>
                ))}
              </select>
              <button
                className="wd-btn secondary"
                type="button"
                onClick={() => setCandidates(generateNames(nameStyle, nameGender))}
              >
                <IconSparkles size={14} />
                换一批
              </button>
            </div>
            <div className="name-candidates">
              {candidates.map((name) => (
                <button key={name} type="button" className="name-chip" onClick={() => void addFavorite(name)} title="点击收藏">
                  {name}
                </button>
              ))}
            </div>
            <div className="canon-subhead">收藏的名字</div>
            {favorites.length === 0 ? (
              <p className="canon-empty">点上面的候选名即可收藏，写角色时直接取用。</p>
            ) : (
              <div className="name-favorites">
                {favorites.map((item) => (
                  <span key={item.id} className="name-favorite">
                    {item.name}
                    <button type="button" onClick={() => void removeFavorite(item.id)} aria-label={`删除 ${item.name}`}>
                      ×
                    </button>
                  </span>
                ))}
              </div>
            )}
          </>
        )}
      </div>

      <CanonEditorDialog
        open={Boolean(editorState)}
        state={editorState}
        collection={collection}
        chapters={chapters}
        activeChapterId={activeChapterId}
        onClose={() => setEditorState(null)}
        onSaved={(item) => {
          setEditorState(null)
          // 编辑保存后立刻重读当前分区，让只读详情面板显示最新内容。
          api
            .readCanon(collection.id, tab)
            .then((result) => setData(result.data))
            .catch(() => {})
          // 同时确保详情指向刚保存的这条（新建时尤其需要）。
          if (tab !== 'foreshadow') setDetailId(item.id)
          else setExpandedForeshadowId(item.id)
          onChanged?.()
        }}
      />
    </aside>
  )
}