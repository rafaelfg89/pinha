import type { BoundaryKind, TimerClock, TimerPlan } from './timer'
import type { ScreenName } from './telemetry'
import type { Streak } from './streak'
import type { BookMatch, Genre, LookupErrorCode } from './bookLookup'
import type { SyncCollection } from './syncEngine'
import type { ClubMethod, ClubReply, ClubTarget, MeetingReminders, ReminderMeeting } from './clubs'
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
  /** Ponto exato na página ("12#345"), para achar o trecho certo quando ele se repete. */
  locator: string | null
  color: HighlightColor
  createdAt: number
}

/** Cores da marcação: os papéis da paleta v2 (manteiga, sálvia e rosa). */
export const HIGHLIGHT_COLORS = ['yellow', 'green', 'pink'] as const
export type HighlightColor = (typeof HIGHLIGHT_COLORS)[number]
export const highlightColor = (v: unknown): HighlightColor => HIGHLIGHT_COLORS.find((c) => c === v) ?? 'yellow'

export interface NewHighlight {
  documentId: string
  page: number
  text: string
  locator?: string | null
  color?: HighlightColor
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
  streak: Streak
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
  /** Dados compartilhados com o Pinha Book (Ajustes › Privacidade). */
  shareBooks: boolean
  shareHabits: boolean
  shareUsage: boolean
  /** Dados de leitura iguais em todos os aparelhos da conta (Ajustes › Conta). */
  syncReading: boolean
}

// ---------- Conta ----------

export type SignInProvider = 'google' | 'apple'

export interface AccountInfo {
  id: string
  /** A Apple pode esconder o e-mail. */
  email: string | null
  providers: SignInProvider[]
  createdAt: number
  plan: 'free' | 'cloud'
  /** A Pinha Cloud como o servidor vê: ativa, só para baixar (assinatura encerrada) ou sem ela. */
  cloud: CloudAccount
}

export type CloudMode = 'full' | 'read_only' | 'none'

export interface CloudAccount {
  mode: CloudMode
  /** Até quando os livros ficam para baixar, depois que a assinatura acaba. */
  readOnlyUntil: number | null
  usage: { usedBytes: number; files: number; quotaBytes: number } | null
}

/** O que a tela precisa saber da Pinha Cloud neste computador (services/cloud.ts). */
export interface CloudState {
  mode: CloudMode
  /** Livros de outros aparelhos que estão na nuvem e ainda não foram baixados aqui. */
  remote: Doc[]
  /** Livros deste computador que já estão na nuvem. */
  storedDocIds: string[]
  /** Livros deste computador que a pessoa tirou da nuvem: não sobem sozinhos. */
  keptOffDocIds: string[]
  /** Quantos livros a nuvem guarda. */
  files: number
  /** Envio em andamento: quantos já subiram desta leva, e de quantos. */
  uploading: { done: number; total: number } | null
  /** Downloads em andamento: id do livro → 0..1. */
  downloads: Record<string, number>
  /** A nuvem encheu: livros novos ficam só aqui até abrir espaço. */
  full: boolean
}

export type CloudNotice = { kind: 'protected'; title: string } | { kind: 'full' }

export interface AccountState {
  /** Falso enquanto o app não tem o endereço do servidor (a entrada ainda não abriu). */
  available: boolean
  /** Os provedores que este app oferece. */
  providers: SignInProvider[]
  /** Entrada em andamento no navegador. */
  signingIn: SignInProvider | null
  account: AccountInfo | null
  /** Com conta e sem aceite, o app mostra só a tela dos termos. */
  termsAccepted: boolean
}

export type SignInResult = { ok: true; newAccount: boolean } | { ok: false; reason: 'cancelled' | 'network' | 'unavailable' | 'failed' }


// ---------- Leitura no papel ----------

export type PaperStatus = 'reading' | 'want' | 'done'
/** Cores de capa da paleta v2 (as mesmas das capas geradas). */
export type CoverColor = 'sage' | 'blush' | 'butter' | 'ember' | 'forest' | 'ink'
export const COVER_COLORS: CoverColor[] = ['sage', 'blush', 'butter', 'ember', 'forest', 'ink']

export interface PaperBook {
  id: string
  title: string
  author: string | null
  pageCount: number | null
  currentPage: number | null
  status: PaperStatus
  coverColor: CoverColor
  /** Foto da capa (data URL de um JPEG de ~600 px), ou null para usar a cor. */
  coverImage: string | null
  genre: Genre | null
  /** ISBN-13 da edição, quando a busca encontrou. */
  isbn: string | null
  rating: number | null
  addedAt: number
  startedAt: number | null
  finishedAt: number | null
  updatedAt: number
  /** Soma de todas as sessões (segundos de leitura). */
  readSeconds: number
  sessions: number
}

export interface NewPaperBook {
  title: string
  author: string | null
  pageCount: number | null
  status: PaperStatus
  coverColor: CoverColor
  /** JPEG já reduzido (data URL), ou null. */
  coverImage?: string | null
  genre?: Genre | null
  isbn?: string | null
}

/** Resposta da busca no Open Library. */
export type LookupReply = { ok: true; matches: BookMatch[] } | { ok: false; code: LookupErrorCode }

export type PaperBookPatch = Partial<Pick<PaperBook, 'title' | 'author' | 'pageCount' | 'coverColor' | 'rating' | 'genre' | 'isbn'>> & {
  /** Nova foto (data URL), ou null para voltar à cor. Ausente = não muda. */
  coverImage?: string | null
}

export interface ReadingSession {
  id: string
  bookId: string
  mode: 'free' | 'pomodoro'
  startedAt: number
  endedAt: number
  readSeconds: number
  restSeconds: number
  blocksDone: number
  startPage: number | null
  endPage: number | null
}

export interface BookNote {
  id: string
  bookId: string
  page: number | null
  text: string
  createdAt: number
  updatedAt: number
}

export interface FinishedBook {
  id: string
  kind: 'paper' | 'digital'
  title: string
  author: string | null
  finishedAt: number
  rating: number | null
  coverColor: CoverColor | null
  coverImage: string | null
  pages: number | null
  /** Falso quando o livro digital só existe em outro aparelho da pessoa. */
  onDevice: boolean
}

/** Sessão de leitura em andamento (uma por vez), guardada para sobreviver ao app fechado. */
export interface ActiveSession {
  id: string
  bookId: string
  plan: TimerPlan
  clock: TimerClock
  startPage: number | null
  /** Avisos sonoros ligados (sino na tela da sessão). */
  sound: boolean
  /** Encerrada e esperando a página e a nota (tela de fim da sessão). */
  endedAt: number | null
}

/** Troca de fase avisada pelo processo principal (som e aviso no app). */
export interface SessionBoundaryEvent {
  kind: BoundaryKind
  block: number
  blocks: number
  readMinutes: number
  restMinutes: number
  title: string
  sound: boolean
}

export interface FinishSessionInput {
  endPage: number | null
  note: string
  finishedBook: boolean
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
    /** Verdadeiro uma única vez, para quem nunca consultou uma palavra: hora de mostrar a dica. */
    claimWordCue(): Promise<boolean>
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
    add(input: NewHighlight): Promise<Highlight>
    setColor(id: string, color: HighlightColor): Promise<void>
    remove(id: string): Promise<void>
  }
  stats: {
    addReading(documentId: string, seconds: number, pages: number): Promise<void>
    summary(): Promise<StatsSummary>
  }
  paper: {
    list(): Promise<PaperBook[]>
    get(id: string): Promise<PaperBook | null>
    add(input: NewPaperBook): Promise<PaperBook>
    update(id: string, patch: PaperBookPatch): Promise<PaperBook | null>
    setStatus(id: string, status: PaperStatus): Promise<void>
    /** Tira da estante (pode voltar com restore). */
    remove(id: string): Promise<void>
    restore(id: string): Promise<void>
    /** Abre o seletor de imagens do Windows e devolve a imagem escolhida (data URL), sem reduzir. */
    pickImage(): Promise<string | null>
    sessions(bookId: string, limit?: number): Promise<ReadingSession[]>
    pagesPerHour(bookId: string): Promise<number | null>
    notes(bookId: string): Promise<BookNote[]>
    addNote(bookId: string, text: string, page: number | null): Promise<BookNote | null>
    updateNote(id: string, text: string, page: number | null): Promise<void>
    removeNote(id: string): Promise<BookNote | null>
    restoreNote(note: BookNote): Promise<void>
    finished(year: number): Promise<FinishedBook[]>
    finishedSeconds(ids: string[]): Promise<number>
    readSecondsToday(): Promise<number>
  }
  /** Busca no Open Library (processo principal). Falha vira resposta, nunca exceção. */
  bookLookup: {
    search(query: string): Promise<LookupReply>
    cancel(): Promise<void>
    pages(matchId: string): Promise<number | null>
    /** Capa do resultado (data URL): 'M' para a lista, 'L' para guardar. */
    cover(matchId: string, size: 'M' | 'L'): Promise<string | null>
  }
  session: {
    get(): Promise<ActiveSession | null>
    start(bookId: string, plan: TimerPlan, sound: boolean): Promise<ActiveSession>
    pause(): Promise<void>
    resume(): Promise<void>
    /** Encerra o descanso agora e começa o próximo bloco. */
    skipRest(): Promise<void>
    setSound(on: boolean): Promise<void>
    /** Para o cronômetro e leva para o fim da sessão (página e nota). */
    stop(): Promise<void>
    finish(input: FinishSessionInput): Promise<void>
    discard(): Promise<void>
  }
  settings: {
    get(): Promise<Settings>
    set(patch: Partial<Settings>): Promise<Settings>
    openDataFolder(): Promise<void>
  }
  account: {
    get(): Promise<AccountState>
    /** Abre o navegador e espera a volta. */
    signIn(provider: SignInProvider): Promise<SignInResult>
    cancelSignIn(): Promise<void>
    acceptTerms(): Promise<AccountState>
    /** Sai da conta; se ela acabou de nascer, é apagada. */
    declineTerms(): Promise<void>
    signOut(): Promise<void>
    remove(): Promise<void>
    /** Salva em JSON tudo o que o servidor tem. Falso se a pessoa desistiu de salvar. */
    exportData(): Promise<boolean>
  }
  clubs: {
    /** Chamada à API dos clubes com a conta (só caminhos /v1/clubs e /v1/notifications). */
    call<T>(method: ClubMethod, path: string, body?: unknown): Promise<ClubReply<T>>
    /** Capa do livro do clube como data URL, ou null. */
    cover(url: string): Promise<string | null>
    reminders(meetingId: string): Promise<MeetingReminders | null>
    setReminders(meeting: ReminderMeeting, choice: MeetingReminders): Promise<MeetingReminders | null>
    /** Alvo que abriu o app (link de convite), entregue uma vez. */
    takePending(): Promise<ClubTarget | null>
    /** Abre no navegador; `room` aceita só os serviços de chamada da lista. */
    openExternal(url: string, kind?: 'room' | 'link'): Promise<void>
    copy(text: string): Promise<void>
  }
  cloud: {
    get(): Promise<CloudState>
    /** Baixa um livro da nuvem e devolve o id dele, pronto para abrir. */
    download(docId: string): Promise<string>
    downloadAll(): Promise<void>
    /** Tira da nuvem. Nos aparelhos onde já foi baixado, o livro continua. */
    remove(docId: string): Promise<void>
    /** Devolve à nuvem um livro que a pessoa tinha tirado. */
    keep(docId: string): Promise<void>
    /** Abre a página de planos no navegador. */
    openPlans(): Promise<void>
  }
  sharing: {
    screenViewed(screen: ScreenName): Promise<void>
    /** Apaga do servidor o que este computador já enviou. */
    forget(): Promise<void>
  }
  appVersion(): Promise<string>
  onAccountChange(cb: (state: AccountState) => void): () => void
  /** Chegou leitura de outro aparelho: diz quais coleções mudaram. */
  onSync(cb: (changed: SyncCollection[]) => void): () => void
  onCloudChange(cb: (state: CloudState) => void): () => void
  /** Um livro ficou fora da nuvem, ou ela encheu: o app avisa uma vez. */
  onCloudNotice(cb: (notice: CloudNotice) => void): () => void
  onOpenDocument(cb: (documentId: string) => void): () => void
  /** Erro inesperado no processo principal: o app mostra um aviso próprio, nunca a caixa do sistema. */
  onAppError(cb: () => void): () => void
  /** Um aviso dos clubes ou um link pede para abrir um clube, conversa, encontro ou convite. */
  onClubOpen(cb: (target: ClubTarget) => void): () => void
  /** Chegou aviso novo: as telas dos clubes leem de novo. */
  onClubsChanged(cb: () => void): () => void
  /** A sessão ativa mudou (início, pausa, fim, troca de fase). */
  onSessionChange(cb: (session: ActiveSession | null) => void): () => void
  /** Troca de fase do pomodoro: o app toca o som e mostra o aviso. */
  onSessionBoundary(cb: (event: SessionBoundaryEvent) => void): () => void
  /** Clique na notificação do Windows: abre a tela da sessão. */
  onSessionOpen(cb: (bookId: string) => void): () => void
}
