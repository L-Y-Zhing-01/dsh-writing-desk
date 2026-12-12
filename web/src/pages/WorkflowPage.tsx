import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type DragEvent as ReactDragEvent } from 'react'
import { api } from '../api'
import { useApp } from '../app-context'
import { ChapterEditor, type ChapterEditorHandle } from '../components/ChapterEditor'
import { CanonRail, type CanonFocus } from '../components/CanonRail'
import { CanonEditorDialog, type CanonEditorState, type QuickCanonKind } from '../components/CanonEditorDialog'
import { ContinueDialog } from '../components/ContinueDialog'
import { PolishDialog, type PolishMode } from '../components/PolishDialog'
import { ReviewPanel } from '../components/ReviewPanel'
import type { CanonKind, CanonTerm } from '../editor/CanonHighlight'
import {
  IconArrowRight,
  IconCopy,
  IconLoader,
  IconPanelRight,
  IconPlus,
  IconSort,
  IconSparkles,
} from '../icons'
import { REVIEW_COMMANDS } from '../skills'
import type {
  CanonItem,
  CanonSection,
  ChapterDetail,
  ChapterMeta,
  ChapterStatus,
  ReviewCommand,
  ReviewResponse,
  ReviewSkill,
  VoiceProfile,
} from '../types'
import { countWords, formatNumber } from '../utils'

type SaveState = 'saved' | 'unsaved' | 'saving' | 'error'

const SAVE_LABEL: Record<SaveState, string> = {
  saved: '已保存',
  unsaved: '有未保存修改',
  saving: '保存中…',
  error: '保存失败',
}

interface QuickMenuState {
  text: string
  x: number
  y: number
  offset: number
}

interface PolishState {
  mode: PolishMode
  text: string
  offset: number
}

const SECTION_FOR_KIND: Record<CanonKind, CanonSection> = {
  character: 'characters',
  world: 'world',
  foreshadow: 'foreshadow',
}

/** 右键菜单的三种新建类型 → 资料分区（不含 names）。 */
const QUICK_TO_SECTION: Record<QuickCanonKind, 'characters' | 'world' | 'foreshadow'> = {
  character: 'characters',
  world: 'world',
  foreshadow: 'foreshadow',
}

export function WorkflowPage() {
  const {
    collections,
    activeCollectionId,
    activeChapterId,
    setActiveCollectionId,
    setActiveChapterId,
    settings,
    overview,
    refreshOverview,
    refreshCollections,
    notify,
  } = useApp()

  const collection = collections.find((item) => item.id === activeCollectionId)

  const [chapters, setChapters] = useState<ChapterMeta[]>([])
  const [current, setCurrent] = useState<ChapterDetail | null>(null)
  const [draft, setDraft] = useState({ title: '', content: '', outline: '' })
  const [loading, setLoading] = useState(false)
  const [saveState, setSaveState] = useState<SaveState>('saved')
  const [sortDesc, setSortDesc] = useState(false)
  const [railOpen, setRailOpen] = useState(true)
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState('')
  const [editorVersion, setEditorVersion] = useState(0)
  const [dragId, setDragId] = useState('')
  const [dropIndex, setDropIndex] = useState<number | null>(null)

  const [reviewing, setReviewing] = useState<ReviewCommand | ''>('')
  const [review, setReview] = useState<ReviewResponse | null>(null)
  const [reviewError, setReviewError] = useState('')
  const [reviewSkills, setReviewSkills] = useState<ReviewSkill[]>(() =>
    REVIEW_COMMANDS.map((command) => ({
      id: command.id,
      label: command.label,
      description: command.description,
      instruction: '',
      model: { provider: '', model: '' },
      isCustom: false,
      updatedAt: '',
    })),
  )
  const [writingSkills, setWritingSkills] = useState<Record<string, ReviewSkill>>({})
  const [appliedResolved, setAppliedResolved] = useState<string[]>([])
  const [applyingResolved, setApplyingResolved] = useState(false)

  const [continueOpen, setContinueOpen] = useState(false)
  const [outlineBusy, setOutlineBusy] = useState(false)

  const [voices, setVoices] = useState<VoiceProfile[]>([])
  const [canon, setCanon] = useState<{ characters: CanonItem[]; world: CanonItem[]; foreshadow: CanonItem[] }>({
    characters: [],
    world: [],
    foreshadow: [],
  })
  const [canonRevision, setCanonRevision] = useState(0)
  const [canonFocus, setCanonFocus] = useState<CanonFocus | null>(null)
  const [quickMenu, setQuickMenu] = useState<QuickMenuState | null>(null)
  const [canonEditor, setCanonEditor] = useState<CanonEditorState | null>(null)
  const [polish, setPolish] = useState<PolishState | null>(null)

  const draftRef = useRef(draft)
  const currentRef = useRef(current)
  const collectionRef = useRef(collection)
  const editorRef = useRef<ChapterEditorHandle | null>(null)
  const dirtyRef = useRef(false)
  const versionRef = useRef(0)
  const savingRef = useRef(false)
  const savingPromiseRef = useRef<Promise<void> | null>(null)
  const loadSeq = useRef(0)
  const reorderingRef = useRef(false)

  useEffect(() => {
    draftRef.current = draft
  }, [draft])

  useEffect(() => {
    currentRef.current = current
  }, [current])

  useEffect(() => {
    collectionRef.current = collection
  }, [collection])

  useEffect(() => {
    api
      .listVoices()
      .then((result) => setVoices(result.profiles))
      .catch(() => setVoices([]))
  }, [])

  useEffect(() => {
    let cancelled = false
    api
      .getSkills()
      .then((result) => {
        if (!Array.isArray(result.skills)) return
        const checks = result.skills.filter((item) => item.id !== 'polish' && item.id !== 'continue')
        const writing: Record<string, ReviewSkill> = {}
        for (const item of result.skills) {
          if (item.id === 'polish' || item.id === 'continue') writing[item.id] = item
        }
        if (cancelled) return
        if (checks.length > 0) setReviewSkills(checks)
        setWritingSkills(writing)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [settings.updatedAt])

  useEffect(() => {
    if (!collection) return
    let cancelled = false
    Promise.all([
      api.readCanon(collection.id, 'characters'),
      api.readCanon(collection.id, 'world'),
      api.readCanon(collection.id, 'foreshadow'),
    ])
      .then(([characters, world, foreshadow]) => {
        if (cancelled) return
        setCanon({
          characters: characters.data.items || [],
          world: world.data.items || [],
          foreshadow: foreshadow.data.items || [],
        })
      })
      .catch(() => {
        if (!cancelled) setCanon({ characters: [], world: [], foreshadow: [] })
      })
    return () => {
      cancelled = true
    }
  }, [collection?.id, canonRevision])

  useEffect(() => {
    if (!collection) {
      setChapters([])
      return
    }
    let cancelled = false
    api
      .listChapters(collection.id)
      .then((result) => {
        if (cancelled) return
        setChapters(result.chapters)
        const desired =
          (activeChapterId && result.chapters.some((item) => item.id === activeChapterId) && activeChapterId) ||
          (collection.lastChapterId && result.chapters.some((item) => item.id === collection.lastChapterId) && collection.lastChapterId) ||
          result.chapters[0]?.id ||
          ''
        if (desired !== activeChapterId) setActiveChapterId(desired)
      })
      .catch((cause) => {
        if (!cancelled) setError(cause instanceof Error ? cause.message : String(cause))
      })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [collection?.id])

  useEffect(() => {
    if (!collection || !activeChapterId) {
      setCurrent(null)
      return
    }
    const seq = ++loadSeq.current
    setLoading(true)
    setError('')
    setReview(null)
    setReviewError('')
    setAppliedResolved([])
    api
      .getChapter(collection.id, activeChapterId)
      .then((result) => {
        if (seq !== loadSeq.current) return
        setCurrent(result.chapter)
        currentRef.current = result.chapter
        const nextDraft = {
          title: result.chapter.title,
          content: result.chapter.content,
          outline: result.chapter.outline,
        }
        setDraft(nextDraft)
        draftRef.current = nextDraft
        dirtyRef.current = false
        versionRef.current = 0
        setSaveState('saved')
      })
      .catch((cause) => {
        if (seq !== loadSeq.current) return
        setError(cause instanceof Error ? cause.message : String(cause))
      })
      .finally(() => {
        if (seq === loadSeq.current) setLoading(false)
      })
  }, [collection?.id, activeChapterId])

  const saveNow = useCallback(
    async (silent = true, force = false) => {
      const chapter = currentRef.current
      const coll = collectionRef.current
      if (!chapter || !coll || savingRef.current) return
      // force=true 时即使没有改动也重新落盘（例如点「立即保存」把旧正文的空行压掉）。
      if (!dirtyRef.current && !force) return
      savingRef.current = true
      const version = versionRef.current
      const payload = draftRef.current
      const task = (async () => {
        let failed = false
        setSaveState('saving')
        try {
          const result = await api.saveChapter(coll.id, chapter.id, {
            title: payload.title,
            content: payload.content,
            outline: payload.outline,
          })
          if (currentRef.current?.id === result.chapter.id) {
            setCurrent(result.chapter)
            currentRef.current = result.chapter
          }
          if (!payload.title.trim()) {
            const fixed = { ...draftRef.current, title: result.chapter.title }
            setDraft(fixed)
            draftRef.current = fixed
          }
          if (versionRef.current === version) {
            dirtyRef.current = false
            setSaveState('saved')
          }
          setChapters((prev) =>
            prev.map((item) =>
              item.id === result.chapter.id
                ? {
                    id: result.chapter.id,
                    title: result.chapter.title,
                    status: result.chapter.status,
                    words: result.chapter.words,
                    updatedAt: result.chapter.updatedAt,
                  }
                : item,
            ),
          )
          void refreshOverview()
          void refreshCollections()
        } catch (cause) {
          failed = true
          setSaveState('error')
          if (!silent) notify(cause instanceof Error ? cause.message : String(cause), 'bad')
        } finally {
          savingRef.current = false
          if (dirtyRef.current && !failed) {
            window.setTimeout(() => {
              void saveNow(true)
            }, 600)
          }
        }
      })()
      savingPromiseRef.current = task
      try {
        await task
      } finally {
        if (savingPromiseRef.current === task) savingPromiseRef.current = null
      }
    },
    [notify, refreshCollections, refreshOverview],
  )

  /**
   * 切换章节、集合或执行 AI 动作前，把“当前草稿”确实写回磁盘。
   * saveNow 在已有保存进行中时会直接返回，所以这里先等待在途保存，再补一次。
   */
  const flushDirty = useCallback(async () => {
    for (;;) {
      const pending = savingPromiseRef.current
      if (!pending) break
      await pending.catch(() => {})
    }
    if (!dirtyRef.current) return
    await saveNow(true)
    for (;;) {
      const pending = savingPromiseRef.current
      if (!pending) break
      await pending.catch(() => {})
    }
    if (dirtyRef.current) await saveNow(true)
  }, [saveNow])

  useEffect(() => {
    if (!dirtyRef.current) return
    const timer = window.setTimeout(() => {
      void saveNow(true)
    }, 800)
    return () => window.clearTimeout(timer)
  }, [draft, saveNow])

  useEffect(() => {
    const flush = () => {
      void flushDirty()
    }
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush()
    }
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('beforeunload', flush)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('beforeunload', flush)
      flush()
    }
  }, [flushDirty])

  useEffect(() => {
    if (!quickMenu) return
    const onPointerDown = (event: PointerEvent) => {
      if (!(event.target as HTMLElement).closest('.editor-context-menu')) setQuickMenu(null)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setQuickMenu(null)
    }
    document.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [quickMenu])

  function updateDraft(patch: Partial<typeof draft>) {
    versionRef.current += 1
    dirtyRef.current = true
    setSaveState('unsaved')
    // 同步更新 ref：紧接着的 flushDirty / saveNow 读到的一定是最新草稿，
    // 不再依赖 React 何时执行 setState 的 updater。
    const next = { ...draftRef.current, ...patch }
    draftRef.current = next
    setDraft(next)
  }

  /** 从资料栏的伏笔引用跳到某一章。章节已被删掉时明确告知，而不是静默无反应。 */
  async function openChapterFromCanon(chapterId: string) {
    if (!chapterId) return
    const exists = chapters.some((item) => item.id === chapterId)
    if (!exists) {
      notify('这条伏笔关联的章节已经不存在了，可能需要更新伏笔资料。', 'bad')
      return
    }
    await selectChapter(chapterId)
  }

  async function selectChapter(id: string) {
    if (id === activeChapterId) return
    await flushDirty()
    setActiveChapterId(id)
  }

  async function switchCollection(id: string) {
    if (id === collection?.id) return
    await flushDirty()
    setActiveCollectionId(id)
  }

  async function addChapter() {
    if (!collection || creating) return
    setCreating(true)
    try {
      await flushDirty()
      const result = await api.createChapter(collection.id)
      setChapters(result.chapters)
      setActiveChapterId(result.chapter.id)
      void refreshCollections()
      void refreshOverview()
      notify('已新建一章', 'ok')
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : String(cause), 'bad')
    } finally {
      setCreating(false)
    }
  }

  async function copyChapter() {
    const text = draft.content
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .join('\n')
    if (!text) {
      notify('本章还没有正文', 'info')
      return
    }
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      try {
        const area = document.createElement('textarea')
        area.value = text
        area.style.position = 'fixed'
        area.style.top = '-1000px'
        area.style.opacity = '0'
        document.body.appendChild(area)
        area.focus()
        area.select()
        document.execCommand('copy')
        area.remove()
      } catch {
        notify('复制失败，可以手动选中正文复制', 'bad')
        return
      }
    }
    notify(`已复制本章正文 · ${formatNumber(countWords(text))} 字`, 'ok')
  }

  async function removeChapter() {
    if (!collection || !current) return
    if (!window.confirm(`删除「第 ${chapterNumber} 章 ${current.title}」？\n\n后续章节会自动重排章号。`)) return
    const wasDirty = dirtyRef.current
    dirtyRef.current = false
    try {
      const result = await api.deleteChapter(collection.id, current.id)
      setChapters(result.chapters)
      const next = result.chapters[0]
      setActiveChapterId(next ? next.id : '')
      void refreshCollections()
      void refreshOverview()
      notify('章节已删除', 'ok')
    } catch (cause) {
      dirtyRef.current = wasDirty
      notify(cause instanceof Error ? cause.message : String(cause), 'bad')
    }
  }

  async function bindVoice(voiceId: string) {
    if (!collection) return
    try {
      await api.updateCollection(collection.id, { voiceId })
      await refreshCollections()
      notify(voiceId ? '已为本作品绑定语气档案' : '已改为跟随默认语气档案', 'ok')
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : String(cause), 'bad')
    }
  }

  async function changeStatus(status: ChapterStatus) {
    if (!collection || !current) return
    try {
      await flushDirty()
      const result = await api.patchChapter(collection.id, current.id, { status })
      setCurrent((prev) => (prev ? { ...prev, status: result.chapter.status } : prev))
      setChapters((prev) => prev.map((item) => (item.id === result.chapter.id ? result.chapter : item)))
      void refreshCollections()
      notify('章节状态已更新', 'ok')
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : String(cause), 'bad')
    }
  }

  async function runReview(command: ReviewCommand) {
    if (!collection || !current || reviewing) return
    setReviewing(command)
    setReviewError('')
    setReview(null)
    setAppliedResolved([])
    try {
      await flushDirty()
      const result = await api.aiReview({ collectionId: collection.id, chapterId: current.id, command })
      setReview(result)
    } catch (cause) {
      setReviewError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setReviewing('')
    }
  }

  async function applyResolved(ids: string[]) {
    if (!collection || !current || applyingResolved || ids.length === 0) return
    setApplyingResolved(true)
    try {
      const result = await api.readCanon(collection.id, 'foreshadow')
      const items = result.data.items || []
      const next = items.map((item) =>
        ids.includes(item.id)
          ? {
              ...item,
              status: 'paid' as const,
              payoffChapterId: item.payoffChapterId || current.id,
              chapterIds: [...new Set([...(item.chapterIds || []), current.id])],
              updatedAt: new Date().toISOString(),
            }
          : item,
      )
      await api.saveCanon(collection.id, 'foreshadow', { schemaVersion: 1, items: next })
      setAppliedResolved((prev) => [...new Set([...prev, ...ids])])
      setCanonRevision((value) => value + 1)
      notify('已把伏笔标记为回收', 'ok')
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : String(cause), 'bad')
    } finally {
      setApplyingResolved(false)
    }
  }

  async function openContinue() {
    if (!collection || !current) return
    await flushDirty()
    setContinueOpen(true)
  }

  async function insertGenerated(text: string) {
    const value = text.trim()
    if (!value) return
    const next = draft.content.trim() ? `${draft.content.replace(/\s+$/, '')}\n\n${value}` : value
    updateDraft({ content: next })
    setEditorVersion((value) => value + 1)
    setContinueOpen(false)
    notify('已插入正文，正在保存', 'ok')
    await flushDirty()
  }

  async function extractOutlineFromBody() {
    if (!collection || !current || outlineBusy) return
    if (!draft.content.trim()) {
      notify('正文为空，无法提取章纲', 'bad')
      return
    }
    if (draft.outline.trim() && !window.confirm('当前章纲已有内容，用正文提取的结果覆盖吗？')) return
    const collectionId = collection.id
    const chapterId = current.id
    setOutlineBusy(true)
    try {
      // 先确保正文已经写盘，提取读到的才是编辑器里最新的内容。
      await flushDirty()
      const result = await api.aiOutline({ collectionId, chapterId })
      const outline = String(result.outline ?? '').trim()
      if (!outline) {
        notify('没有从正文里提取到章纲，原章纲保持不变', 'bad')
        return
      }
      // 立刻把结果放进章纲输入框；随后直接写回本章章纲文件，不依赖防抖保存。
      // 提取期间如果切到了别的章，就只写文件，不改当前草稿。
      const stillActive = currentRef.current?.id === chapterId
      if (stillActive) updateDraft({ outline })
      const version = versionRef.current
      const pending = savingPromiseRef.current
      if (pending) await pending.catch(() => {})
      // 只更新章纲：正文以磁盘上的版本为准，避免把提取期间未保存的编辑写回去。
      const saved = await api.saveChapter(collectionId, chapterId, { outline })
      setChapters((prev) =>
        prev.map((item) =>
          item.id === saved.chapter.id
            ? {
                id: saved.chapter.id,
                title: saved.chapter.title,
                status: saved.chapter.status,
                words: saved.chapter.words,
                updatedAt: saved.chapter.updatedAt,
              }
            : item,
        ),
      )
      if (stillActive && currentRef.current?.id === chapterId) {
        setCurrent(saved.chapter)
        currentRef.current = saved.chapter
        // 提取期间没有新的输入才算保存完成；否则保留未保存状态，交给自动保存。
        if (versionRef.current === version) {
          dirtyRef.current = false
          setSaveState('saved')
        }
      }
      void refreshCollections()
      notify(result.engine === 'llm' ? '已从正文提取章纲并写入本章' : '已生成章纲并写入本章（本地版）', 'ok')
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : String(cause), 'bad')
    } finally {
      setOutlineBusy(false)
    }
  }

  /** 右键菜单的新建入口：跳到同一个编辑弹窗，只是预填选中文字。 */
  function openQuick(kind: QuickCanonKind) {
    if (!quickMenu) return
    setCanonEditor({ mode: 'new', kind: QUICK_TO_SECTION[kind], selection: quickMenu.text })
    setQuickMenu(null)
  }

  function openPolishChapter() {
    if (!collection || !current) return
    if (!draft.content.trim()) {
      notify('本章还没有正文', 'info')
      return
    }
    setPolish({ mode: 'chapter', text: '', offset: 0 })
  }

  function openPolishSelection() {
    if (!quickMenu) return
    setPolish({ mode: 'selection', text: quickMenu.text, offset: quickMenu.offset })
    setQuickMenu(null)
  }

  function applyEditorContent(next: string) {
    const replaced = editorRef.current?.replaceAll(next)
    if (!replaced) {
      updateDraft({ content: next })
      setEditorVersion((current) => current + 1)
    }
  }

  async function applyPolish(text: string) {
    if (!polish) return
    const value = text.trim()
    if (!value) return
    if (polish.mode === 'chapter') {
      if (!window.confirm('用润色结果替换本章全部正文？原正文不会保留。')) return
      applyEditorContent(value)
      setPolish(null)
      notify('已替换为润色后的正文', 'ok')
    } else {
      const source = draft.content
      let at = source.indexOf(polish.text, Math.max(0, polish.offset - 4))
      if (at < 0) at = source.indexOf(polish.text)
      if (at < 0) {
        notify('没在正文里找到选中的文字，可能已经改过。', 'bad')
        return
      }
      const next = `${source.slice(0, at)}${value}${source.slice(at + polish.text.length)}`
      applyEditorContent(next)
      setPolish(null)
      notify('已替换选中的段落', 'ok')
    }
    await flushDirty()
  }

  const chapterNumber = useMemo(() => {
    if (!current) return 0
    const index = chapters.findIndex((item) => item.id === current.id)
    return index < 0 ? chapters.length + 1 : index + 1
  }, [chapters, current])

  const displayChapters = useMemo(() => (sortDesc ? [...chapters].reverse() : chapters), [chapters, sortDesc])
  const dragIndex = dragId ? displayChapters.findIndex((item) => item.id === dragId) : -1

  function handleChapterDragStart(event: ReactDragEvent<HTMLDivElement>, chapterId: string) {
    setDragId(chapterId)
    setDropIndex(null)
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', chapterId)
  }

  function handleChapterDragOver(event: ReactDragEvent<HTMLDivElement>, chapterId: string) {
    if (!dragId) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
    const row = event.currentTarget.querySelector('.chapter-row') as HTMLElement | null
    const rect = (row || event.currentTarget).getBoundingClientRect()
    const index = displayChapters.findIndex((item) => item.id === chapterId)
    if (index < 0) return
    const next = event.clientY > rect.top + rect.height / 2 ? index + 1 : index
    setDropIndex((current) => (current === next ? current : next))
  }

  async function commitChapterReorder() {
    if (reorderingRef.current) return
    const from = dragId ? displayChapters.findIndex((item) => item.id === dragId) : -1
    const to = dropIndex
    setDragId('')
    setDropIndex(null)
    if (!collection || from < 0 || to === null) return
    if (to === from || to === from + 1) return

    const nextDisplay = [...displayChapters]
    const [moved] = nextDisplay.splice(from, 1)
    nextDisplay.splice(to > from ? to - 1 : to, 0, moved)
    const nextOrder = sortDesc ? [...nextDisplay].reverse() : nextDisplay
    const before = chapters
    if (nextOrder.every((item, index) => item.id === before[index]?.id)) return

    reorderingRef.current = true
    setChapters(nextOrder)
    try {
      const result = await api.reorderChapters(collection.id, nextOrder.map((item) => item.id))
      setChapters(result.chapters)
      void refreshCollections()
      const number = result.chapters.findIndex((item) => item.id === moved.id) + 1
      notify(`已把「${moved.title}」移到第 ${number} 章`, 'ok')
    } catch (cause) {
      setChapters(before)
      notify(cause instanceof Error ? cause.message : String(cause), 'bad')
    } finally {
      reorderingRef.current = false
    }
  }
  const words = countWords(draft.content, { countPunctuation: settings.writing.countPunctuation })
  const totalWords = chapters.reduce((sum, item) => sum + item.words, 0) - (current?.words || 0) + words

  const terms = useMemo<CanonTerm[]>(() => {
    const list: CanonTerm[] = []
    for (const item of canon.characters) if (item.name) list.push({ id: item.id, kind: 'character', label: item.name })
    for (const item of canon.world) if (item.title) list.push({ id: item.id, kind: 'world', label: item.title })
    for (const item of canon.foreshadow) if (item.title) list.push({ id: item.id, kind: 'foreshadow', label: item.title })
    return list
  }, [canon])

  const foreshadowTitles = useMemo(() => {
    const map: Record<string, string> = {}
    for (const item of canon.foreshadow) map[item.id] = item.title || item.id
    return map
  }, [canon])

  if (!collection) {
    return (
      <div className="page workflow-page">
        <div className="workflow-empty wd-card">
          <div className="workflow-empty-icon">写</div>
          <h1>还没有选择作品</h1>
          <p>从「我的作品」里选一本，或先建一个作品集合。</p>
          <button className="wd-btn primary" type="button" onClick={() => setActiveCollectionId(collections[0]?.id || '')}>
            {collections[0] ? `打开「${collections[0].name}」` : '去新建作品'}
            <IconArrowRight size={15} />
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="page workflow-page">
      <div className="workflow-topbar">
        <label className="workflow-collection">
          <span>作品</span>
          <select value={collection.id} onChange={(event) => void switchCollection(event.target.value)}>
            {collections.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
        <span className={`status-pill is-${collection.status}`}>
          {collection.status === 'completed' ? '已完结' : '连载中'}
        </span>
        <div className="workflow-top-actions">
          <button
            className="wd-icon-btn"
            type="button"
            onClick={() => setRailOpen((value) => !value)}
            aria-label={railOpen ? '收起资料栏' : '展开资料栏'}
            title={railOpen ? '收起资料栏' : '展开资料栏'}
          >
            <IconPanelRight size={17} />
          </button>
        </div>
      </div>

      <div className={`workflow-grid${railOpen ? '' : ' no-rail'}`}>
        <aside className="chapter-col">
          <div className="chapter-col-head">
            <strong>章节</strong>
            <div className="chapter-col-actions">
              <button className="wd-text-btn" type="button" onClick={() => setSortDesc((value) => !value)}>
                <IconSort size={14} />
                {sortDesc ? '倒序' : '正序'}
              </button>
              {/* 全页唯一的「新建章节」入口。 */}
              <button
                className="wd-icon-btn tiny chapter-add-btn"
                type="button"
                onClick={() => void addChapter()}
                disabled={creating}
                aria-label="新建章节"
                title="新建章节"
              >
                {creating ? <IconLoader size={14} /> : <IconPlus size={15} />}
              </button>
            </div>
          </div>
          <div
            className="chapter-scroll"
            onDragOver={(event) => {
              if (!dragId) return
              event.preventDefault()
              if ((event.target as HTMLElement).closest('.chapter-item')) return
              const items = event.currentTarget.querySelectorAll('.chapter-item')
              const last = items[items.length - 1] as HTMLElement | undefined
              if (!last || event.clientY > last.getBoundingClientRect().bottom) {
                setDropIndex(displayChapters.length)
              }
            }}
            onDrop={(event) => {
              if (!dragId) return
              event.preventDefault()
              void commitChapterReorder()
            }}
          >
            {chapters.length === 0 ? (
              <div className="chapter-empty">
                <p>还没有章节。</p>
                <p className="chapter-empty-hint">点上方「章节」右侧的 + 新建第一章。</p>
              </div>
            ) : (
              <>
                {displayChapters.map((chapter, position) => {
                  const index = chapters.findIndex((item) => item.id === chapter.id)
                  const selected = chapter.id === activeChapterId
                  const showLine =
                    dropIndex === position && position !== dragIndex && position !== dragIndex + 1
                  return (
                    <Fragment key={chapter.id}>
                      {showLine ? <div className="chapter-drop-line" aria-hidden="true" /> : null}
                      <div
                        className={`chapter-item${selected ? ' is-selected' : ''}${dragId === chapter.id ? ' is-dragging' : ''}`}
                        draggable
                        title="按住拖拽可调整章节顺序"
                        onDragStart={(event) => handleChapterDragStart(event, chapter.id)}
                        onDragOver={(event) => handleChapterDragOver(event, chapter.id)}
                        onDrop={(event) => {
                          event.preventDefault()
                          event.stopPropagation()
                          void commitChapterReorder()
                        }}
                        onDragEnd={() => {
                          setDragId('')
                          setDropIndex(null)
                        }}
                      >
                        <button type="button" className="chapter-row" onClick={() => void selectChapter(chapter.id)}>
                          <span className="chapter-no">第 {index + 1} 章</span>
                          <span className="chapter-title">{chapter.title}</span>
                          <span className="chapter-words">{formatNumber(chapter.words)}</span>
                        </button>
                        {selected && (
                          <div className="chapter-outline">
                            <div className="chapter-outline-head">
                              <span>章纲</span>
                              <div className="chapter-outline-actions">
                                <button
                                  className="wd-text-btn"
                                  type="button"
                                  onClick={() => void extractOutlineFromBody()}
                                  disabled={outlineBusy || !draft.content.trim()}
                                >
                                  {outlineBusy ? '提取中…' : '从正文提取'}
                                </button>
                                <span>{loading ? '读取中…' : '自动保存'}</span>
                              </div>
                            </div>
                            <textarea
                              value={draft.outline}
                              disabled={loading}
                              placeholder="这一章要发生什么：场景、冲突、转折、结尾钩子…"
                              onChange={(event) => updateDraft({ outline: event.target.value })}
                              rows={4}
                            />
                          </div>
                        )}
                      </div>
                    </Fragment>
                  )
                })}
                {dropIndex === displayChapters.length &&
                dropIndex !== dragIndex &&
                dropIndex !== dragIndex + 1 ? (
                  <div className="chapter-drop-line" aria-hidden="true" />
                ) : null}
              </>
            )}
          </div>
        </aside>

        <section className="editor-col">
          {current ? (
            <>
              <div className="command-bar" aria-label="正文审核命令">
                <span className="command-label">审核</span>
                {reviewSkills.map((command) => (
                  <button
                    key={command.id}
                    className={`command-btn${reviewing === command.id ? ' is-busy' : ''}`}
                    type="button"
                    title={command.description}
                    onClick={() => void runReview(command.id)}
                    disabled={Boolean(reviewing)}
                  >
                    {reviewing === command.id ? <IconLoader size={13} /> : null}
                    {command.label}
                  </button>
                ))}
                <span className="command-spacer" />
                <label className="command-voice" title="本作品绑定的语气档案">
                  <span>语气</span>
                  <select value={collection.voiceId || ''} onChange={(event) => void bindVoice(event.target.value)}>
                    <option value="">
                      默认{voices.find((item) => item.isDefault)?.name ? `（${voices.find((item) => item.isDefault)?.name}）` : ''}
                    </option>
                    {voices.map((voice) => (
                      <option key={voice.id} value={voice.id}>
                        {voice.name}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  className="wd-btn tiny secondary"
                  type="button"
                  onClick={() => openPolishChapter()}
                  disabled={!draft.content.trim()}
                  title="用润色技能改写本章，先预览再替换"
                >
                  <IconSparkles size={14} />
                  {writingSkills.polish?.label || '润色本章'}
                </button>
                <button className="wd-btn tiny primary" type="button" onClick={() => void openContinue()}>
                  <IconSparkles size={14} />
                  {writingSkills.continue?.label || '续写本章'}
                </button>
              </div>

              <div className="editor-titlebar">
                <span className="editor-chapter-no">第 {chapterNumber} 章</span>
                <input
                  className="editor-title-input"
                  value={draft.title}
                  placeholder="章节标题"
                  maxLength={80}
                  onChange={(event) => updateDraft({ title: event.target.value })}
                />
                <select
                  className="chapter-status-select"
                  value={current.status}
                  onChange={(event) => void changeStatus(event.target.value as ChapterStatus)}
                  title="章节状态"
                >
                  <option value="draft">草稿</option>
                  <option value="revise">修订</option>
                  <option value="done">完成</option>
                </select>
                <span className={`save-state is-${saveState}`}>{SAVE_LABEL[saveState]}</span>
                <button
                  className="wd-text-btn copy-chapter-btn"
                  type="button"
                  onClick={() => void copyChapter()}
                  title="复制本章正文（自动去掉空行）"
                >
                  <IconCopy size={13} />
                  复制本章
                </button>
              </div>

              {reviewing && (
                <div className="review-loading">
                  <IconLoader size={14} />
                  正在审阅正文…
                </div>
              )}
              {reviewError && <p className="wd-message is-bad review-error">{reviewError}</p>}
              {review && (
                <ReviewPanel
                  response={review}
                  appliedIds={appliedResolved}
                  foreshadowTitles={foreshadowTitles}
                  applying={applyingResolved}
                  onClose={() => setReview(null)}
                  onApplyResolved={(ids) => void applyResolved(ids)}
                  onAdoptNew={(item) => {
                    setCanonEditor({
                      mode: 'new',
                      kind: 'foreshadow',
                      selection: item.title,
                      prefill: { title: item.title, detail: item.detail || item.evidence },
                    })
                  }}
                  onIssueClick={(issue) => {
                    if (!issue.excerpt) return
                    const found = editorRef.current?.revealText(issue.excerpt)
                    if (!found) {
                      notify('没有在正文里找到这条原文，可能已经改过或不在本章。', 'bad')
                    }
                  }}
                />
              )}

              <div className="editor-body">
                {error && <p className="wd-message is-bad">{error}</p>}
                {loading && (
                  <div className="editor-loading">
                    <IconLoader size={16} /> 正在打开章节…
                  </div>
                )}
                <ChapterEditor
                  ref={editorRef}
                  key={`${current.id}-${editorVersion}`}
                  initialContent={draft.content}
                  editor={settings.editor}
                  terms={terms}
                  onChange={(text) => updateDraft({ content: text })}
                  onCanonClick={(target) => {
                    setRailOpen(true)
                    setCanonFocus({ kind: SECTION_FOR_KIND[target.kind], id: target.id })
                  }}
                  onQuickCreate={(payload) => {
                    setQuickMenu({
                      text: payload.text,
                      x: Math.min(payload.x, window.innerWidth - 220),
                      y: Math.min(payload.y, window.innerHeight - 210),
                      offset: payload.offset,
                    })
                  }}
                />
              </div>

              <div className="editor-status">
                <span>本章 {formatNumber(words)} 字</span>
                <span>今日 {formatNumber(overview?.todayWords || 0)} 字</span>
                <span>全书 {formatNumber(totalWords)} 字</span>
                <span className="editor-status-spacer" />
                <button className="wd-text-btn" type="button" onClick={() => void saveNow(false, true)}>
                  立即保存
                </button>
                <button className="wd-text-btn danger" type="button" onClick={() => void removeChapter()}>
                  删除本章
                </button>
              </div>
            </>
          ) : (
            <div className="editor-empty">
              <strong>选择一章开始写</strong>
              <p>左侧「章节」右侧的 + 可以新建一章。</p>
            </div>
          )}
        </section>

        {railOpen && (
          <CanonRail
            collection={collection}
            chapters={chapters}
            activeChapterId={activeChapterId}
            revision={canonRevision}
            focus={canonFocus}
            onFocusConsumed={() => setCanonFocus(null)}
            onChanged={() => setCanonRevision((value) => value + 1)}
            onOpenChapter={(chapterId) => void openChapterFromCanon(chapterId)}
            onClose={() => setRailOpen(false)}
          />
        )}
      </div>

      {quickMenu && (
        <div className="editor-context-menu" style={{ left: quickMenu.x, top: quickMenu.y }}>
          <span className="context-menu-title">选中文字</span>
          <p>{quickMenu.text.slice(0, 42)}{quickMenu.text.length > 42 ? '…' : ''}</p>
          <button type="button" onClick={() => openQuick('character')}>
            新建角色
          </button>
          <button type="button" onClick={() => openQuick('world')}>
            新建设定
          </button>
          <button type="button" onClick={() => openQuick('foreshadow')}>
            新建伏笔
          </button>
          <span className="context-menu-sep" />
          <button type="button" onClick={() => openPolishSelection()}>
            润色选中段落
          </button>
        </div>
      )}

      {canonEditor && (
        <CanonEditorDialog
          open
          state={canonEditor}
          collection={collection}
          chapters={chapters}
          activeChapterId={activeChapterId}
          onClose={() => setCanonEditor(null)}
          onSaved={(item) => {
            setCanonRevision((value) => value + 1)
            setRailOpen(true)
            setCanonFocus({ kind: canonEditor.kind, id: item.id })
          }}
        />
      )}

      {current && continueOpen && (
        <ContinueDialog
          open
          collection={collection}
          chapter={{ ...current, content: draft.content }}
          countPunctuation={settings.writing.countPunctuation}
          onClose={() => setContinueOpen(false)}
          onBeforeGenerate={async () => {
            await flushDirty()
          }}
          onInsert={(text) => void insertGenerated(text)}
        />
      )}

      {current && polish && (
        <PolishDialog
          open
          mode={polish.mode}
          text={polish.text}
          collectionId={collection.id}
          chapterId={current.id}
          onClose={() => setPolish(null)}
          onApply={(text) => void applyPolish(text)}
          onNotify={notify}
        />
      )}
    </div>
  )
}