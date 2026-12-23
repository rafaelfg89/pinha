// Clubes de leitura: o que o app do Windows e o servidor trocam (contrato em
// api/src/routes/clubs.ts). Tudo precisa de conta e de internet: a conversa não
// fica guardada no computador.

export type Role = 'owner' | 'moderator' | 'member'
export type Membership = 'active' | 'pending' | 'waitlisted' | 'removed'
export type ReactionKind = 'agree' | 'love' | 'hmm'
export type ReportReason = 'spoiler' | 'offense' | 'spam' | 'inappropriate' | 'other'
export type LinkReportReason = 'scam' | 'spam' | 'inappropriate' | 'other'
/** Aberto: qualquer pessoa com conta entra. Por convite e com aprovação: fechados. */
export type JoinPolicy = 'invite' | 'approval' | 'open'
/** Na busca: pedido em revisão, aprovado, recusado ou fora. */
export type Listing = 'hidden' | 'pending' | 'listed' | 'rejected'
export const JOIN_POLICIES: JoinPolicy[] = ['open', 'invite', 'approval']
/** Quantos livros cabem na fila dos próximos (o servidor confere). */
export const MAX_UPCOMING = 10
/** Quantos lugares para comprar um livro pode ter. */
export const MAX_LINKS = 3

export const REACTIONS: ReactionKind[] = ['agree', 'love', 'hmm']
export const REPORT_REASONS: ReportReason[] = ['spoiler', 'offense', 'spam', 'inappropriate', 'other']
export const LINK_REPORT_REASONS: LinkReportReason[] = ['scam', 'spam', 'inappropriate', 'other']
/** Desenhos que a pessoa pode escolher no perfil dos clubes (1 a 6). */
export const AVATAR_COUNT = 6

export interface Profile {
  publicId: string
  displayName: string
  avatar: number
}

export interface ClubSummary {
  id: string
  name: string
  status: 'active' | 'read_only' | 'suspended' | 'closed'
  membership: Membership
  role: Role
  members: number
  book: { title: string; author: string | null; coverUrl: string | null } | null
  stage: { firstChapter: number; lastChapter: number; dueOn: string } | null
  nextMeetingAt: string | null
}

export interface Stage {
  id: string
  position: number
  firstChapter: number
  lastChapter: number
  dueOn: string
  current: boolean
}

export interface Person {
  publicId: string
  displayName: string
  avatar: number
  role: Role
}

/** Um livro da fila ou da estante do clube. */
export interface ClubBookRef {
  id: string
  title: string
  author: string | null
  coverUrl: string | null
}

export interface ClubDetail {
  id: string
  name: string
  about: string | null
  status: ClubSummary['status']
  joinPolicy: JoinPolicy
  listing: Listing
  /** Os próximos da fila, em ordem. */
  upcoming: ClubBookRef[]
  /** Os já lidos, do mais recente ao mais antigo. */
  shelf: ClubBookRef[]
  memberLimit: number
  members: number
  people: Person[]
  /** Quem criou o clube: o botão de compra de página própria leva o nome dessa pessoa. */
  owner: { displayName: string } | null
  me: { role: Role; progressChapter: number | null; shareProgress: boolean }
  book: {
    id: string
    title: string
    author: string | null
    coverUrl: string | null
    chapters: number
    /** `store` é a livraria reconhecida pelo endereço; `host`, o domínio que o botão mostra. */
    links: { id: string; label: string; url: string; partnership: boolean; store: string | null; host: string }[]
    stages: Stage[]
  } | null
}

export interface Member extends Person {
  status: Membership
  progressChapter: number | null
}

export interface Post {
  id: string
  body: string | null
  hidden: boolean
  replyToId: string | null
  createdAt: string
  mine: boolean
  author: Person
  reactions: { kind: ReactionKind; count: number; mine: boolean }[]
}

export interface PostPage {
  locked: boolean
  stage: { id: string; firstChapter: number; lastChapter: number }
  total: number
  posts: Post[]
}

export interface MeetingSummary {
  id: string
  startsAt: string
  endsAt: string
  stageId: string | null
  open: boolean
  closed: boolean
  going: number
}

export interface Meeting {
  id: string
  startsAt: string
  endsAt: string
  stageId: string | null
  note: string | null
  state: 'scheduled' | 'open' | 'closed' | 'cancelled'
  roomUrl: string | null
  going: number
  people: { publicId: string; displayName: string; avatar: number }[]
  myRsvp: boolean | null
}

export interface InvitePreview {
  name: string
  about: string | null
  joinPolicy: JoinPolicy
  members: number
  owner: { displayName: string; avatar: number } | null
  book: { title: string; author: string | null; coverUrl: string | null } | null
}

/** Livro escolhido pela busca, ainda sem capítulos. */
export interface PickedBook {
  title: string
  author: string | null
  isbn: string | null
  coverUrl: string | null
}

/** Um lugar para comprar. O rótulo é opcional: o botão usa o nome da livraria ou de quem criou. */
export interface NewLink {
  url: string
  partnership: boolean
}

export interface NewClub {
  name: string
  about?: string | null
  joinPolicy: JoinPolicy
  /** Pedir para aparecer na busca: entra na revisão. */
  listed?: boolean
  book: { title: string; author?: string | null; isbn?: string | null; coverUrl?: string | null; chapters: number }
  stages: { firstChapter: number; lastChapter: number; dueOn: string }[]
  upcoming?: PickedBook[]
  links?: NewLink[]
}

/** O que a busca mostra de um clube: nunca a conversa, nem quem participa. */
export interface PublicClub {
  id: string
  name: string
  about: string | null
  joinPolicy: JoinPolicy
  members: number
  memberLimit: number
  owner: { displayName: string; avatar: number } | null
  book: { title: string; author: string | null; coverUrl: string | null } | null
  upcoming: { title: string; author: string | null; coverUrl: string | null }[]
  membership: Membership | null
}

export interface NoticePreferences {
  meetings: boolean
  roomOpen: boolean
  messages: boolean
  invites: boolean
}

// ---------- Entre o processo principal e a tela ----------

export type ClubMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

/** Resposta de uma chamada: o erro volta como dado (o IPC do Electron perderia o código). */
export type ClubReply<T> = { ok: true; data: T } | { ok: false; status: number; code: string }

/** Lembretes de um encontro, guardados no computador. */
export interface MeetingReminders {
  dayBefore: boolean
  quarterBefore: boolean
}

export interface ReminderMeeting {
  id: string
  clubId: string
  clubName: string
  startsAt: string
}

/** Para onde levar quem clica num aviso. */
export type ClubTarget =
  | { kind: 'club'; clubId: string }
  | { kind: 'stage'; clubId: string; stageId: string }
  | { kind: 'meeting'; clubId: string; meetingId: string }
  | { kind: 'invite'; code: string }
  | { kind: 'list' }

// ---------- Ajudantes ----------

/** O código de um convite colado: aceita o link inteiro ou só o código. */
export function inviteCode(text: string): string | null {
  const match = text.trim().match(/(?:convite\/|invite\/)?([A-Za-z0-9_-]{10,20})\s*$/)
  return match ? match[1] : null
}

/** O link que vai junto do convite. Abre o app direto em quem o tem instalado. */
export const inviteLink = (code: string): string => `pinhabook://clubs/invite/${code}`

/** Data local no formato do servidor (AAAA-MM-DD). */
export function isoDay(d: Date): string {
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

/**
 * Divide o livro em etapas quase iguais, a primeira terminando `everyDays`
 * depois de `start`. As primeiras etapas ficam com o capítulo que sobra.
 */
export function splitSchedule(chapters: number, count: number, start: Date, everyDays: number): NewClub['stages'] {
  const n = Math.max(1, Math.min(count, chapters, 30))
  const base = Math.floor(chapters / n)
  const extra = chapters % n
  const out: NewClub['stages'] = []
  let first = 1
  for (let i = 0; i < n; i++) {
    const last = first + base - 1 + (i < extra ? 1 : 0)
    const due = new Date(start.getFullYear(), start.getMonth(), start.getDate() + everyDays * (i + 1))
    out.push({ firstChapter: first, lastChapter: last, dueOn: isoDay(due) })
    first = last + 1
  }
  return out
}

/** Códigos de erro do servidor que têm texto próprio no app. */
export const CLUB_ERROR_CODES = [
  'CLUB_NOT_FOUND', 'CLUB_MANAGER_ONLY', 'CLUB_OWNER_ONLY', 'CLUB_READ_ONLY', 'CLUB_SUSPENDED', 'CLUB_FULL', 'INVITE_INVALID',
  'POST_LINKS_NOT_ALLOWED', 'POST_LENGTH', 'PROFILE_NAME_INVALID', 'PROFILE_REQUIRED', 'CLUBS_ADULTS_ONLY', 'CLUB_RULES_REQUIRED',
  'CLUB_CREATE_REQUIRES_CLOUD', 'CLUB_NAME_INVALID', 'CLUB_SCHEDULE_INVALID', 'CLUB_OWNER_LIMIT', 'CLUB_OWNER_CANNOT_LEAVE',
  'MEETING_NOT_NOW', 'ROOM_URL_INVALID', 'MEETING_TIME_INVALID', 'MEETING_OVER', 'REPORT_OWN_POST', 'BLOCK_SELF',
  'POST_UNDER_REVIEW',
  'NAME_RESERVED',
  'TEXT_NOT_ALLOWED',
  'BOOK_LINK_NOT_FOUND',
  'REPORT_OWN_LINK',
  'CLUB_BOOKS_INVALID',
  'CLUB_NO_NEXT_BOOK',
  'BOOK_LINK_SHORT',
  'BOOK_LINK_REMOVED',
  'BOOK_LINK_INVALID',
  'BOOK_LINKS_LIMIT'
]

/** Salas aceitas, as mesmas do servidor (api/src/modules/meetings.ts). */
export const ROOM_HOSTS = ['meet.google.com', 'zoom.us', 'teams.microsoft.com', 'teams.live.com', 'youtube.com', 'youtu.be']

/**
 * O endereço só sai do app se for https de um domínio de verdade: sem usuário e senha, sem IP,
 * sem localhost, sem punycode e, com `hosts`, só daquela lista. O servidor já confere; esta é a
 * segunda barreira.
 */
export function safeExternalUrl(value: string, hosts?: string[]): string | null {
  try {
    const url = new URL(value)
    const host = url.hostname.toLowerCase()
    if (url.protocol !== 'https:' || url.username || url.password) return null
    if (/^[\d.]+$/.test(host) || host.includes(':') || !host.includes('.') || host === 'localhost') return null
    if (host.split('.').some((p) => p.startsWith('xn--'))) return null
    if (hosts && !hosts.some((h) => host === h || host.endsWith('.' + h))) return null
    return url.href
  } catch {
    return null
  }
}

/**
 * A sala tem de ser a sala: sem página de desvio do próprio serviço
 * (youtube.com/redirect, o lançador do Teams) nem parâmetro que carregue
 * outro endereço. Mesma regra do servidor (api/src/modules/meetings.ts).
 */
export function safeRoomUrl(value: string): string | null {
  const href = safeExternalUrl(value, ROOM_HOSTS)
  if (!href) return null
  const url = new URL(href)
  let path: string
  try {
    path = decodeURIComponent(url.pathname)
  } catch {
    return null
  }
  if (/^\/+(redirect|attribution_link|linkredirect|url|dl\/launcher|signin|login|logout)\b/i.test(path)) return null
  for (const raw of url.searchParams.values()) {
    const v = raw.replace(/[\p{Cf}\s]/gu, '')
    // Endereço inteiro, caminho de outro host ou domínio solto num parâmetro é desvio.
    if (/\/\/|\\|\/\\|^[a-z][\w+.-]*:/i.test(v) || /^[\w-]+(\.[\w-]+)+(\/|$)/.test(v)) return null
  }
  return href
}

/** O domínio de um link, para a pessoa ver para onde vai antes de clicar. */
export function hostOf(value: string): string {
  try {
    return new URL(value).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

/** Onde cada aviso da caixa de entrada leva. */
export function noticeTarget(kind: string, clubId: string | null, payload: Record<string, unknown>): ClubTarget {
  if (!clubId) return { kind: 'list' }
  if (kind === 'room_open' && typeof payload.meetingId === 'string') return { kind: 'meeting', clubId, meetingId: payload.meetingId }
  if (kind === 'reply' && typeof payload.stageId === 'string') return { kind: 'stage', clubId, stageId: payload.stageId }
  if (kind === 'removed_from_club') return { kind: 'list' }
  return { kind: 'club', clubId }
}
