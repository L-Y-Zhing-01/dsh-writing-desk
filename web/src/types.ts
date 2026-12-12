export type PageId = 'overview' | 'works' | 'workflow' | 'voices'

export interface EditorPrefs {
  fontFamily: 'songti' | 'heiti' | 'kaiti' | 'custom'
  fontSizePt: number
  lineHeight: number
  paragraphSpacingEm: number
  measureEm: number
  theme: 'auto' | 'light' | 'dark' | 'sepia'
}

export interface WritingPrefs {
  dailyGoal: number
  countPunctuation: boolean
  dayStartHour: number
}

export interface AiPrefs {
  contextBudget: number
  temperature: number
  stream: boolean
}

export type PromptScope = 'system' | 'context' | 'task'

export interface PromptEntry {
  id: string
  scope: PromptScope
  label: string
  description: string
  variables: string[]
  default: string
  /** 当前生效文本，等于 default 或用户覆盖值。 */
  text: string
  isCustom: boolean
}

export interface PromptsResponse {
  prompts: PromptEntry[]
}

export interface Settings {
  schemaVersion: number
  libraryRoot: string
  activeCollectionId: string
  editor: EditorPrefs
  writing: WritingPrefs
  ai: AiPrefs
  prompts: { overrides: Record<string, string> }
  updatedAt: string
}

export interface SettingsResponse {
  settings: Settings
  defaults: Settings
  defaultRoot: string
  rootExists: boolean
  version: string
  paths: { dataDir: string; settingsFile: string }
}

export type CollectionStatus = 'serial' | 'completed'

export interface Collection {
  schemaVersion: number
  id: string
  name: string
  status: CollectionStatus
  genre: string
  logline: string
  targetWords: number
  voiceId: string
  /** 封面文件名；空串表示使用内置默认封面。 */
  cover: string
  enabledSkills: string[]
  createdAt: string
  updatedAt: string
  lastChapterId: string
  lastChapterTitle: string
  totalWords: number
  chapterCount: number
}

export type ChapterStatus = 'draft' | 'revise' | 'done'

export interface ChapterMeta {
  id: string
  title: string
  status: ChapterStatus
  words: number
  updatedAt: string
}

export interface ChapterDetail extends ChapterMeta {
  content: string
  outline: string
}

export interface OverviewRecent {
  id: string
  name: string
  status: CollectionStatus
  genre: string
  totalWords: number
  chapterCount: number
  lastChapterTitle: string
  updatedAt: string
}

export interface Overview {
  needsSetup: boolean
  year: number
  today: string
  todayWords: number
  weekWords: number
  monthWords: number
  streak: number
  counts: { total: number; serial: number; completed: number; chapters: number; words: number }
  recent: OverviewRecent[]
  calendar: { year: number; days: Record<string, { words: number; byCollection: Record<string, number> }> }
  voices: { count: number; defaultName: string }
  goal: number
  warnings?: Array<{ folder: string; message: string }>
  generatedAt: string
}

export type CanonSection = 'characters' | 'world' | 'foreshadow' | 'names'

export interface CanonItem {
  id: string
  name?: string
  title?: string
  role?: string
  group?: string
  aliases?: string[]
  gender?: string
  age?: string
  appearance?: string
  personality?: string
  background?: string
  goal?: string
  skills?: string
  relations?: Array<{ name: string; label: string }>
  notes?: string
  category?: string
  content?: string
  tags?: string[]
  detail?: string
  status?: 'pending' | 'planted' | 'paid'
  chapterIds?: string[]
  plantedChapterId?: string
  payoffChapterId?: string
  updatedAt?: string
}

export interface NameFavorite {
  id: string
  name: string
  note: string
  tags: string[]
  createdAt: string
}

export interface CanonData {
  schemaVersion: number
  items?: CanonItem[]
  favorites?: NameFavorite[]
  /**
   * 分组在侧栏中的显示顺序（分组名字符串数组）。
   * 拖动排序后按这个顺序渲染；未记录的组排在后面，`未分组` 永远最后。
   */
  groupOrder?: string[]
}

/** 资料字段的下拉候选：来自当前分区已保存的条目。 */
export interface CanonOptions {
  groups: string[]
  roles: string[]
  categories: string[]
}

export interface ChapterSaveResponse {
  chapter: ChapterDetail
  collection: Collection
  dailyDelta: number
}

export interface SkillDefinition {
  id: string
  label: string
  description: string
}

export interface VoiceProfile {
  id: string
  name: string
  createdAt: string
  updatedAt: string
  sourceCount: number
  wordCount: number
  summary: string
  isDefault: boolean
}

export interface VoiceDetail {
  profile: VoiceProfile
  markdown: string
}

export interface VoiceDraft {
  name: string
  markdown: string
  sourceCount: number
  wordCount: number
}

export interface VoiceExtractResponse {
  draft: VoiceDraft
  engine: 'llm' | 'local'
  model: string
  note: string
  warnings: string[]
}

export interface CheckItem {
  key: string
  status: 'pass' | 'warn' | 'fail'
  comment: string
}

export interface CheckResult {
  score: number
  summary: string
  items: CheckItem[]
  suggestions: string[]
}

export interface AiCheckResponse {
  engine: 'llm' | 'local'
  model: string
  result: CheckResult
  note: string
}

export type ReviewCommand = 'voice' | 'outline' | 'continuity' | 'deai' | 'foreshadow' | 'polish' | 'continue'

export interface ReviewIssue {
  severity: 'info' | 'warn' | 'error'
  excerpt: string
  problem: string
  advice: string
}

export interface ReviewResult {
  score: number
  summary: string
  issues: ReviewIssue[]
  resolved: Array<{ id: string; evidence: string }>
  new: Array<{ title: string; detail: string; evidence: string }>
}

export interface ReviewResponse {
  command: ReviewCommand
  skillLabel?: string
  engine: 'llm' | 'local'
  model: string
  result: ReviewResult
  note: string
}

export interface PolishResponse {
  mode: 'chapter' | 'selection'
  text: string
  skillLabel?: string
  engine: 'llm'
  model: string
  note: string
}

export interface ReviewSkill {
  id: ReviewCommand
  label: string
  description: string
  instruction: string
  model: { provider: string; model: string }
  isCustom: boolean
  updatedAt: string
}

export interface ModelInfo {
  id: string
  name: string
  description: string
}

export interface ModelProvider {
  id: string
  name: string
  models: ModelInfo[]
}

export interface ModelPool {
  providers: ModelProvider[]
  defaultModel: { provider: string; model: string } | null
}

export interface SkillsResponse {
  skills: ReviewSkill[]
  defaults: ReviewSkill[]
  globalModel: { provider: string; model: string }
  defaultModel: { provider: string; model: string } | null
}

export interface OutlineExtractResponse {
  outline: string
  engine: 'llm' | 'local'
  model: string
  note: string
}