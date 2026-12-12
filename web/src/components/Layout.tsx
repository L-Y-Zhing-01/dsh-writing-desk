import { useEffect, useState, type ReactNode } from 'react'
import type { Collection, PageId } from '../types'
import { IconFolder, IconOverview, IconPanelLeft, IconSettings, IconVoices, IconWorkflow, IconWorks } from '../icons'

const NAV: Array<{ id: PageId; label: string; icon: (props: { size?: number }) => ReactNode }> = [
  { id: 'overview', label: '概况', icon: IconOverview },
  { id: 'works', label: '我的作品', icon: IconWorks },
  { id: 'workflow', label: '工作流', icon: IconWorkflow },
  { id: 'voices', label: '语气档案', icon: IconVoices },
]

/** 记住用户手动收起的偏好，刷新后保持。 */
const COLLAPSE_KEY = 'wd:nav-collapsed'
/** 小于这个宽度时自动收起侧边栏，与手动折叠走同一套样式。 */
const AUTO_COLLAPSE_QUERY = '(max-width: 980px)'

function readCollapsed(): boolean {
  try {
    return window.localStorage.getItem(COLLAPSE_KEY) === '1'
  } catch {
    return false
  }
}

interface LayoutProps {
  page: PageId
  setPage: (page: PageId) => void
  collections: Collection[]
  activeCollectionId: string
  onOpenSettings: () => void
  children: ReactNode
}

export function Layout({ page, setPage, collections, activeCollectionId, onOpenSettings, children }: LayoutProps) {
  const active = collections.find((item) => item.id === activeCollectionId)
  // manual：用户点按钮的结果；auto：窗口太窄。两者取或，只产出一个折叠终态。
  const [manual, setManual] = useState(readCollapsed)
  const [narrow, setNarrow] = useState(false)
  const collapsed = manual || narrow

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const query = window.matchMedia(AUTO_COLLAPSE_QUERY)
    const sync = () => setNarrow(query.matches)
    sync()
    query.addEventListener('change', sync)
    return () => query.removeEventListener('change', sync)
  }, [])

  useEffect(() => {
    try {
      window.localStorage.setItem(COLLAPSE_KEY, manual ? '1' : '0')
    } catch {
      // 本地存储不可用时只影响记忆，不影响折叠本身。
    }
  }, [manual])

  return (
    <div className={`wd-app${collapsed ? ' is-nav-collapsed' : ''}`}>
      <header className="wd-topbar">
        <div className="wd-brand">
          <span className="wd-mark">写</span>
          <div className="wd-brand-text">
            <strong>写作台</strong>
            <span>{active ? active.name : '本地写作工作台'}</span>
          </div>
        </div>
        <div className="wd-top-actions">
          <span className="wd-root-chip" title={active ? active.name : '未选择作品'}>
            <IconFolder size={14} />
            {active ? active.name : '未选择作品'}
          </span>
          <button className="wd-icon-btn" type="button" onClick={onOpenSettings} aria-label="设置" title="设置">
            <IconSettings size={18} />
          </button>
        </div>
      </header>

      <div className="wd-shell">
        <nav className="wd-nav" aria-label="写作台导航">
          <button
            className="wd-icon-btn wd-nav-collapse"
            type="button"
            aria-label={collapsed ? '展开侧边栏' : '收起侧边栏'}
            aria-expanded={!collapsed}
            title={collapsed ? '展开侧边栏' : '收起侧边栏'}
            onClick={() => setManual((value) => !value)}
          >
            <IconPanelLeft size={17} />
          </button>

          {NAV.map((item) => {
            const Icon = item.icon
            const selected = page === item.id
            return (
              <button
                key={item.id}
                type="button"
                className={`wd-nav-item${selected ? ' is-active' : ''}`}
                aria-current={selected ? 'page' : undefined}
                aria-label={item.label}
                title={item.label}
                onClick={() => setPage(item.id)}
              >
                <Icon size={18} />
                {/* 折叠后只留图标；文字用 class 隐藏而不是移除，保证读屏与 tooltip 仍有名字。 */}
                <span className="wd-nav-label">{item.label}</span>
              </button>
            )
          })}
          <div className="wd-nav-tip">
            <span>本地文件</span>
            <span>可备份 · 可迁移</span>
          </div>
        </nav>

        <main className={`wd-main${page === 'workflow' ? ' is-workflow' : ''}`}>{children}</main>
      </div>
    </div>
  )
}