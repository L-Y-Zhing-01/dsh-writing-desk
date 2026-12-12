import { useCallback, useEffect, useMemo, useState } from 'react'
import { api, ApiError } from './api'
import { AppContext, type ToastKind } from './app-context'
import { Layout } from './components/Layout'
import { Modal } from './components/Modal'
import { SettingsDialog } from './components/SettingsDialog'
import { SetupPage } from './components/SetupPage'
import { Toast } from './components/Toast'
import { OverviewPage } from './pages/OverviewPage'
import { VoicesPage } from './pages/VoicesPage'
import { WorkflowPage } from './pages/WorkflowPage'
import { WorksPage } from './pages/WorksPage'
import type { Collection, Overview, PageId, Settings } from './types'
import { IconLoader } from './icons'

function readPage(): PageId {
  const saved = localStorage.getItem('wd:page')
  if (saved === 'overview' || saved === 'works' || saved === 'workflow' || saved === 'voices') return saved
  return 'overview'
}

export default function App() {
  const [settings, setSettings] = useState<Settings | null>(null)
  const [collections, setCollections] = useState<Collection[]>([])
  const [overview, setOverview] = useState<Overview | null>(null)
  const [page, setPageState] = useState<PageId>(readPage)
  const [activeCollectionId, setActiveCollectionIdState] = useState(
    () => localStorage.getItem('wd:collection') || '',
  )
  const [activeChapterId, setActiveChapterIdState] = useState(
    () => localStorage.getItem('wd:chapter') || '',
  )
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [toast, setToast] = useState<{ id: number; message: string; kind: ToastKind } | null>(null)
  const [scheme, setScheme] = useState<'light' | 'dark'>(() => {
    const query = new URLSearchParams(location.search).get('scheme')
    if (query === 'dark' || query === 'light') return query
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  })

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== location.origin) return
      const message = event.data
      if (!message || typeof message !== 'object') return
      if (message.type === 'writing-desk:theme' && (message.scheme === 'dark' || message.scheme === 'light')) {
        setScheme(message.scheme)
      }
      if (message.type === 'writing-desk:locale') {
        document.documentElement.lang = message.lang === 'en' ? 'en' : 'zh-CN'
      }
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [])

  useEffect(() => {
    const preference = settings?.editor.theme || 'auto'
    document.documentElement.dataset.theme = preference === 'auto' ? scheme : preference
  }, [scheme, settings?.editor.theme])

  const notify = useCallback((message: string, kind: ToastKind = 'info') => {
    setToast({ id: Date.now(), message, kind })
  }, [])

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(null), 3200)
    return () => window.clearTimeout(timer)
  }, [toast])

  useEffect(() => {
    localStorage.setItem('wd:page', page)
  }, [page])

  useEffect(() => {
    if (activeCollectionId) localStorage.setItem('wd:collection', activeCollectionId)
  }, [activeCollectionId])

  useEffect(() => {
    if (activeChapterId) localStorage.setItem('wd:chapter', activeChapterId)
  }, [activeChapterId])

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const settingsResponse = await api.getSettings()
      setSettings(settingsResponse.settings)

      if (!settingsResponse.settings.libraryRoot) {
        setCollections([])
        setOverview(await api.getOverview())
        return
      }

      const [overviewResult, collectionsResult] = await Promise.all([
        api.getOverview(),
        api.listCollections(),
      ])
      setOverview(overviewResult)
      setCollections(collectionsResult.collections)

      const exists = collectionsResult.collections.some((item) => item.id === activeCollectionId)
      if (!exists) {
        const first = collectionsResult.collections[0]
        setActiveCollectionIdState(first ? first.id : '')
        setActiveChapterIdState('')
      }
    } catch (cause) {
      const message = cause instanceof ApiError ? cause.message : cause instanceof Error ? cause.message : String(cause)
      setError(message)
    } finally {
      setLoading(false)
    }
  }, [activeCollectionId])

  useEffect(() => {
    void load()
    // 只在首次挂载时加载；后续由刷新方法驱动。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const refreshCollections = useCallback(async () => {
    const result = await api.listCollections()
    setCollections(result.collections)
    if (!result.collections.some((item) => item.id === activeCollectionId)) {
      const first = result.collections[0]
      setActiveCollectionIdState(first ? first.id : '')
      setActiveChapterIdState('')
    }
  }, [activeCollectionId])

  const refreshOverview = useCallback(async () => {
    const result = await api.getOverview()
    setOverview(result)
  }, [])

  const refreshAll = useCallback(async () => {
    await Promise.all([refreshCollections(), refreshOverview()])
  }, [refreshCollections, refreshOverview])

  const setPage = useCallback((next: PageId) => setPageState(next), [])

  const setActiveCollectionId = useCallback((id: string) => {
    setActiveCollectionIdState(id)
    setActiveChapterIdState('')
  }, [])

  const setActiveChapterId = useCallback((id: string) => setActiveChapterIdState(id), [])

  const openCollection = useCallback((id: string, chapterId?: string) => {
    setActiveCollectionIdState(id)
    setActiveChapterIdState(chapterId || '')
    setPageState('workflow')
  }, [])

  const openSettings = useCallback(() => setSettingsOpen(true), [])

  const contextValue = useMemo(
    () => ({
      settings: settings as Settings,
      collections,
      overview,
      page,
      setPage,
      activeCollectionId,
      activeChapterId,
      setActiveCollectionId,
      setActiveChapterId,
      openCollection,
      refreshAll,
      refreshCollections,
      refreshOverview,
      notify,
      openSettings,
    }),
    [
      settings,
      collections,
      overview,
      page,
      setPage,
      activeCollectionId,
      activeChapterId,
      setActiveCollectionId,
      setActiveChapterId,
      openCollection,
      refreshAll,
      refreshCollections,
      refreshOverview,
      notify,
      openSettings,
    ],
  )

  if (loading) {
    return (
      <div className="wd-splash">
        <div className="wd-splash-mark">写</div>
        <div className="wd-splash-text">
          <strong>写作台</strong>
          <span>正在打开你的写作库…</span>
        </div>
        <IconLoader size={20} />
      </div>
    )
  }

  if (error && !settings) {
    return (
      <div className="wd-splash wd-splash-error">
        <div className="wd-splash-mark">写</div>
        <div className="wd-splash-text">
          <strong>写作台没有连上 Host</strong>
          <span>{error}</span>
        </div>
        <button className="wd-btn primary" type="button" onClick={() => void load()}>
          重试
        </button>
      </div>
    )
  }

  if (!settings) return null

  if (!settings.libraryRoot || (overview && overview.needsSetup)) {
    return (
      <SetupPage
        settings={settings}
        onDone={async () => {
          await load()
        }}
      />
    )
  }

  return (
    <AppContext.Provider value={contextValue}>
      <Layout
        page={page}
        setPage={setPage}
        collections={collections}
        activeCollectionId={activeCollectionId}
        onOpenSettings={openSettings}
      >
        {page === 'overview' && <OverviewPage />}
        {page === 'works' && <WorksPage />}
        {page === 'workflow' && <WorkflowPage />}
        {page === 'voices' && <VoicesPage />}
      </Layout>

      <Modal
        open={settingsOpen}
        title="写作台设置"
        onClose={() => setSettingsOpen(false)}
        width={760}
      >
        <SettingsDialog
          onSaved={async () => {
            setSettingsOpen(false)
            await load()
          }}
          onClose={() => setSettingsOpen(false)}
        />
      </Modal>

      {toast && <Toast key={toast.id} message={toast.message} kind={toast.kind} />}
    </AppContext.Provider>
  )
}