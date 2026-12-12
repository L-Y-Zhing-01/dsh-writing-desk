import type {
  AiCheckResponse,
  CanonData,
  CanonSection,
  ChapterDetail,
  ChapterMeta,
  ChapterSaveResponse,
  Collection,
  ModelPool,
  OutlineExtractResponse,
  Overview,
  PolishResponse,
  PromptsResponse,
  ReviewResponse,
  Settings,
  SettingsResponse,
  SkillsResponse,
  VoiceDetail,
  VoiceExtractResponse,
  VoiceProfile,
} from './types'

const BASE = '/writing-desk/api'

export class ApiError extends Error {
  code: string
  status: number

  constructor(message: string, code = 'UNKNOWN', status = 0) {
    super(message)
    this.name = 'ApiError'
    this.code = code
    this.status = status
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers)
  if (init.body && !headers.has('content-type')) headers.set('content-type', 'application/json')
  let response: Response
  try {
    response = await fetch(BASE + path, { ...init, headers })
  } catch (error) {
    throw new ApiError(
      error instanceof Error ? `无法连接写作台 Host：${error.message}` : '无法连接写作台 Host',
      'NETWORK',
    )
  }

  const text = await response.text()
  let data: unknown = null
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    data = null
  }

  if (!response.ok) {
    const payload = data as { error?: { code?: string; message?: string } } | null
    throw new ApiError(
      payload?.error?.message || `${response.status} ${response.statusText}`,
      payload?.error?.code || 'HTTP_ERROR',
      response.status,
    )
  }
  return data as T
}

export const api = {
  getSettings: () => request<SettingsResponse>('/settings'),
  saveSettings: (patch: Partial<Settings> & { libraryRoot?: string }) =>
    request<{ settings: Settings; validation?: { ok: boolean; root: string; created: boolean } }>('/settings', {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),
  pickFolder: () =>
    request<{ kind: string; path?: string | null; cancelled?: boolean; needsManualPath?: boolean }>('/library/pick', {
      method: 'POST',
      body: '{}',
    }),
  validateRoot: (path: string) =>
    request<{ ok: boolean; root: string; created: boolean; writable: boolean }>('/library/validate', {
      method: 'POST',
      body: JSON.stringify({ path }),
    }),
  testWrite: (path: string) =>
    request<{ ok: boolean; root: string; file: string }>('/library/test-write', {
      method: 'POST',
      body: JSON.stringify({ path }),
    }),

  getOverview: (year?: number) => request<Overview>(`/overview${year ? `?year=${year}` : ''}`),

  listCollections: () => request<{ collections: Collection[]; warnings: Array<{ folder: string; message: string }> }>('/collections'),
  createCollection: (payload: { name: string; genre?: string; targetWords?: number }) =>
    request<{ collection: Collection }>('/collections', { method: 'POST', body: JSON.stringify(payload) }),
  updateCollection: (id: string, patch: Partial<Collection> & { name?: string }) =>
    request<{ collection: Collection }>(`/collections/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  deleteCollection: (id: string) =>
    request<{ ok: boolean; trash: string }>(`/collections/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  getOutline: (id: string) => request<{ outline: string }>(`/collections/${encodeURIComponent(id)}/outline`),
  saveOutline: (id: string, outline: string) =>
    request<{ outline: string; updatedAt: string }>(`/collections/${encodeURIComponent(id)}/outline`, {
      method: 'PUT',
      body: JSON.stringify({ outline }),
    }),

  uploadCover: (id: string, payload: { data: string; mime: string }) =>
    request<{ collection: Collection }>(`/collections/${encodeURIComponent(id)}/cover`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  clearCover: (id: string) =>
    request<{ collection: Collection }>(`/collections/${encodeURIComponent(id)}/cover`, { method: 'DELETE' }),
  /** 封面图片直链；带上 updatedAt 让浏览器在换图后重新拉取。 */
  coverUrl: (id: string, updatedAt?: string) =>
    `${BASE}/collections/${encodeURIComponent(id)}/cover/file${updatedAt ? `?v=${encodeURIComponent(updatedAt)}` : ''}`,

  listChapters: (collectionId: string) =>
    request<{ collection: Collection; chapters: ChapterMeta[] }>(
      `/collections/${encodeURIComponent(collectionId)}/chapters`,
    ),
  createChapter: (collectionId: string, payload: { title?: string; afterId?: string } = {}) =>
    request<{ chapter: ChapterMeta; collection: Collection; chapters: ChapterMeta[] }>(
      `/collections/${encodeURIComponent(collectionId)}/chapters`,
      { method: 'POST', body: JSON.stringify(payload) },
    ),
  getChapter: (collectionId: string, chapterId: string) =>
    request<{ chapter: ChapterDetail; collection: Collection }>(
      `/collections/${encodeURIComponent(collectionId)}/chapters/${encodeURIComponent(chapterId)}`,
    ),
  saveChapter: (
    collectionId: string,
    chapterId: string,
    payload: { title?: string; content?: string; outline?: string; baseUpdatedAt?: string; status?: string },
  ) =>
    request<ChapterSaveResponse>(
      `/collections/${encodeURIComponent(collectionId)}/chapters/${encodeURIComponent(chapterId)}`,
      { method: 'PUT', body: JSON.stringify(payload) },
    ),
  patchChapter: (collectionId: string, chapterId: string, payload: { title?: string; status?: string }) =>
    request<{ chapter: ChapterMeta; collection: Collection }>(
      `/collections/${encodeURIComponent(collectionId)}/chapters/${encodeURIComponent(chapterId)}`,
      { method: 'PATCH', body: JSON.stringify(payload) },
    ),
  deleteChapter: (collectionId: string, chapterId: string) =>
    request<{ ok: boolean; chapters: ChapterMeta[]; collection: Collection }>(
      `/collections/${encodeURIComponent(collectionId)}/chapters/${encodeURIComponent(chapterId)}`,
      { method: 'DELETE' },
    ),
  reorderChapters: (collectionId: string, order: string[]) =>
    request<{ chapters: ChapterMeta[]; collection: Collection }>(
      `/collections/${encodeURIComponent(collectionId)}/chapters/reorder`,
      { method: 'PATCH', body: JSON.stringify({ order }) },
    ),

  readCanon: (collectionId: string, section: CanonSection) =>
    request<{ section: CanonSection; data: CanonData }>(
      `/collections/${encodeURIComponent(collectionId)}/canon/${encodeURIComponent(section)}`,
    ),
  saveCanon: (collectionId: string, section: CanonSection, data: CanonData) =>
    request<{ section: CanonSection; data: CanonData }>(
      `/collections/${encodeURIComponent(collectionId)}/canon/${encodeURIComponent(section)}`,
      { method: 'PUT', body: JSON.stringify(data) },
    ),

  listVoices: () => request<{ profiles: VoiceProfile[]; default: VoiceProfile | null }>('/voices'),
  createVoice: (payload: { name: string; markdown: string; sourceCount?: number }) =>
    request<{ profile: VoiceProfile }>('/voices', { method: 'POST', body: JSON.stringify(payload) }),
  getVoice: (id: string) => request<VoiceDetail>(`/voices/${encodeURIComponent(id)}`),
  saveVoice: (id: string, payload: { name?: string; markdown?: string; sourceCount?: number; isDefault?: boolean }) =>
    request<{ profile: VoiceProfile }>(`/voices/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  duplicateVoice: (id: string) =>
    request<{ profile: VoiceProfile }>(`/voices/${encodeURIComponent(id)}/duplicate`, { method: 'POST', body: '{}' }),
  deleteVoice: (id: string) =>
    request<{ ok: boolean; profiles: VoiceProfile[] }>(`/voices/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  setDefaultVoice: (id: string) =>
    request<{ profile: VoiceProfile }>(`/voices/${encodeURIComponent(id)}/default`, { method: 'POST', body: '{}' }),
  extractVoice: (payload: { name: string; samples: Array<Record<string, unknown>> }) =>
    request<VoiceExtractResponse>('/voices/extract', { method: 'POST', body: JSON.stringify(payload) }),
  uploadFile: (payload: { name: string; data: string }) =>
    request<{ name: string; text: string }>('/upload', { method: 'POST', body: JSON.stringify(payload) }),

  aiCheck: (payload: { collectionId: string; chapterId: string; skills: string[] }) =>
    request<AiCheckResponse>('/ai/check', { method: 'POST', body: JSON.stringify(payload) }),
  aiReview: (payload: { collectionId: string; chapterId: string; command: string }) =>
    request<ReviewResponse>('/ai/review', { method: 'POST', body: JSON.stringify(payload) }),
  aiOutline: (payload: { collectionId: string; chapterId: string }) =>
    request<OutlineExtractResponse>('/ai/outline', { method: 'POST', body: JSON.stringify(payload) }),
  aiPolish: (payload: { collectionId: string; chapterId?: string; mode: 'chapter' | 'selection'; text?: string }) =>
    request<PolishResponse>('/ai/polish', { method: 'POST', body: JSON.stringify(payload) }),

  getSkills: () => request<SkillsResponse>('/skills'),
  saveSkills: (payload: { skills: Array<Record<string, unknown>>; globalModel: { provider: string; model: string } }) =>
    request<SkillsResponse>('/skills', { method: 'PUT', body: JSON.stringify(payload) }),
  getModels: () => request<ModelPool>('/models'),

  getPrompts: () => request<PromptsResponse>('/prompts'),
  savePrompts: (overrides: Record<string, string>) =>
    request<PromptsResponse>('/prompts', { method: 'PUT', body: JSON.stringify({ overrides }) }),
}

export interface AiStreamHandlers {
  onMeta?: (meta: {
    task: string
    model: string
    contextChars: number
    targetWords?: number
    currentWords?: number
    remaining?: number
  }) => void
  onDelta?: (text: string) => void
  onDone?: (payload: { text: string; chars: number }) => void
}

/**
 * 读取 /ai/stream 的 SSE 响应。调用方可用 AbortController 取消。
 */
export async function streamAi(
  payload: Record<string, unknown>,
  handlers: AiStreamHandlers,
  signal?: AbortSignal,
): Promise<string> {
  const response = await fetch(`${BASE}/ai/stream`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  })
  if (!response.ok) {
    const text = await response.text()
    let message = `${response.status} ${response.statusText}`
    try {
      const data = JSON.parse(text) as { error?: { message?: string } }
      if (data.error?.message) message = data.error.message
    } catch {
      /* ignore */
    }
    throw new ApiError(message, 'AI_FAILED', response.status)
  }
  if (!response.body) throw new ApiError('浏览器不支持流式读取', 'NO_STREAM')

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let finalText = ''

  const handleBlock = (block: string) => {
    let event = 'message'
    const dataLines: string[] = []
    for (const line of block.split('\n')) {
      if (line.startsWith('event:')) event = line.slice(6).trim()
      else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim())
    }
    if (dataLines.length === 0) return
    let data: Record<string, unknown> = {}
    try {
      data = JSON.parse(dataLines.join('\n')) as Record<string, unknown>
    } catch {
      return
    }
    if (event === 'meta') handlers.onMeta?.(data as never)
    else if (event === 'delta') handlers.onDelta?.(String(data.text || ''))
    else if (event === 'done') {
      finalText = String(data.text || finalText)
      handlers.onDone?.(data as never)
    } else if (event === 'error') {
      throw new ApiError(String(data.message || '生成失败'), String(data.code || 'AI_FAILED'))
    }
  }

  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    let index = buffer.indexOf('\n\n')
    while (index >= 0) {
      const block = buffer.slice(0, index)
      buffer = buffer.slice(index + 2)
      handleBlock(block)
      index = buffer.indexOf('\n\n')
    }
  }
  if (buffer.trim()) handleBlock(buffer)
  return finalText
}