// Contrato entre main e renderer. Tudo que atravessa o IPC está tipado aqui.

export interface ReadingPosition {
  page: number
  /** Coordenadas no espaço do PDF (destino XYZ do pdf.js). */
  top: number | null
  left: number | null
  /** 'auto' | 'page-width' | 'page-fit' | número em texto (ex.: "1.1"). */
  scale: string | null
  maxPage: number
  updatedAt: number
}

export interface Doc {
  id: string
  fingerprint: string
  title: string
  author: string | null
  filePath: string
  pageCount: number | null
  cover: string | null
  addedAt: number
  lastOpenedAt: number | null
  indexedAt: number | null
  missing: boolean
  position: ReadingPosition | null
}

export interface DocMetaUpdate {
  title?: string | null
  author?: string | null
  pageCount?: number
  cover?: string
}

export interface PageText {
  page: number
  text: string
}

export interface DictDefinition {
  definition: string
  example?: string
}

export interface DictMeaning {
  partOfSpeech: string
  definitions: DictDefinition[]
  synonyms: string[]
}

export interface DictEntry {
  /** Palavra como o usuário selecionou (normalizada em minúsculas). */
  term: string
  /** Verbete encontrado (ex.: "creature" para "creatures"). */
  headword: string
  phonetic: string | null
  audio: { us?: string; uk?: string; other?: string }
  meanings: DictMeaning[]
  translations: string[]
  status: 'ok' | 'not-found' | 'offline'
  fromCache: boolean
}

export interface ContextHit {
  documentId: string
  title: string
  page: number
  /** Trecho com a palavra marcada entre « ». */
  snippet: string
}

export interface ContextResult {
  total: number
  hits: ContextHit[]
}

export type VocabStatus = 'new' | 'learning' | 'known'

export interface VocabOccurrence {
  id: string
  documentId: string | null
  title: string | null
  page: number | null
  sentence: string | null
  createdAt: number
}

export interface VocabItem {
  id: string
  term: string
  ipa: string | null
  translation: string | null
  entry: DictEntry | null
  status: VocabStatus
  lookupCount: number
  createdAt: number
  occurrences: VocabOccurrence[]
}

export interface SaveWordInput {
  term: string
  entry: DictEntry | null
  documentId: string | null
  page: number | null
  sentence: string | null
}

export interface Bookmark {
  id: string
  documentId: string
  title: string
  page: number
  label: string | null
  createdAt: number
}

export interface Highlight {
  id: string
  documentId: string
  title: string
  page: number
  text: string
  createdAt: number
}

export interface DayStat {
  day: string // YYYY-MM-DD (local)
  seconds: number
  pages: number
}

export interface StatsSummary {
  week: DayStat[] // segunda → domingo da semana atual
  weekSeconds: number
  weekPages: number
  lastWeekSeconds: number
  streak: number
  bestStreak: number
  wordsThisWeek: number
  vocab: Record<VocabStatus, number>
  finishedThisYear: number
  yearlyGoal: number
  dailyGoalMinutes: number
  perBook: { documentId: string; title: string; seconds: number }[]
}

export type ThemeSetting = 'light' | 'dark' | 'system'
export type LanguageSetting = 'system' | 'pt-BR' | 'en' | 'es'
/** Idioma da tradução no dicionário. 'auto' segue o idioma do app (inglês = sem tradução). */
export type TranslateTarget = 'auto' | 'pt-BR' | 'es' | 'none'

export interface Settings {
  userName: string
  theme: ThemeSetting
  yearlyGoal: number
  dailyGoalMinutes: number
  language: LanguageSetting
  translateTo: TranslateTarget
}

export interface FolioApi {
  library: {
    list(): Promise<Doc[]>
    get(id: string): Promise<Doc | null>
    /** Sem caminhos: abre o seletor de arquivos. */
    importFiles(paths?: string[]): Promise<Doc[]>
    importFolder(): Promise<Doc[]>
    updateMeta(id: string, meta: DocMetaUpdate): Promise<Doc | null>
    markOpened(id: string): Promise<void>
    remove(id: string): Promise<boolean>
    relocate(id: string): Promise<Doc | null>
    readFile(id: string): Promise<Uint8Array>
    showInFolder(id: string): Promise<void>
    getPathForFile(file: File): string
  }
  progress: {
    save(id: string, pos: Omit<ReadingPosition, 'maxPage' | 'updatedAt'>): Promise<void>
  }
  index: {
    begin(id: string): Promise<void>
    addPages(id: string, pages: PageText[]): Promise<void>
    finish(id: string): Promise<void>
  }
  dictionary: {
    lookup(word: string): Promise<DictEntry>
    contexts(word: string): Promise<ContextResult>
    translate(text: string): Promise<string | null>
    clearCache(): Promise<void>
  }
  vocab: {
    list(): Promise<VocabItem[]>
    get(term: string): Promise<VocabItem | null>
    save(input: SaveWordInput): Promise<VocabItem>
    setStatus(id: string, status: VocabStatus): Promise<void>
    remove(id: string): Promise<void>
  }
  bookmarks: {
    list(documentId?: string): Promise<Bookmark[]>
    toggle(documentId: string, page: number): Promise<boolean>
    remove(id: string): Promise<void>
  }
  highlights: {
    list(): Promise<Highlight[]>
    add(documentId: string, page: number, text: string): Promise<Highlight>
    remove(id: string): Promise<void>
  }
  stats: {
    addReading(documentId: string, seconds: number, pages: number): Promise<void>
    summary(): Promise<StatsSummary>
  }
  settings: {
    get(): Promise<Settings>
    set(patch: Partial<Settings>): Promise<Settings>
    openDataFolder(): Promise<void>
  }
  onOpenDocument(cb: (documentId: string) => void): () => void
  /** Erro inesperado no processo principal: o app mostra um aviso próprio, nunca a caixa do sistema. */
  onAppError(cb: () => void): () => void
}
