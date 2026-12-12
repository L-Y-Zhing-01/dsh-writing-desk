import { createContext, useContext } from 'react'
import type { Collection, Overview, PageId, Settings } from './types'

export type ToastKind = 'info' | 'ok' | 'bad'

export interface AppContextValue {
  settings: Settings
  collections: Collection[]
  overview: Overview | null
  page: PageId
  setPage: (page: PageId) => void
  activeCollectionId: string
  activeChapterId: string
  setActiveCollectionId: (id: string) => void
  setActiveChapterId: (id: string) => void
  openCollection: (id: string, chapterId?: string) => void
  refreshAll: () => Promise<void>
  refreshCollections: () => Promise<void>
  refreshOverview: () => Promise<void>
  notify: (message: string, kind?: ToastKind) => void
  openSettings: () => void
}

export const AppContext = createContext<AppContextValue | null>(null)

export function useApp(): AppContextValue {
  const value = useContext(AppContext)
  if (!value) throw new Error('useApp must be used inside AppContext')
  return value
}