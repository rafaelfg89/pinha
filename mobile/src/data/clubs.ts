import { accessToken } from './account'
import { ApiError, request } from './api'

// Clubes de leitura (contrato em api/src/routes/clubs.ts). Tudo aqui precisa de
// conta e de internet: a conversa não fica guardada no aparelho. Cada função
// devolve o que o servidor manda, sem cache próprio; as telas recarregam ao voltar.

export type Role = 'owner' | 'moderator' | 'member'
export type Membership = 'active' | 'pending' | 'waitlisted' | 'removed'
export type ReactionKind = 'agree' | 'love' | 'hmm'
export type ReportReason = 'spoiler' | 'offense' | 'spam' | 'inappropriate' | 'other'
export type LinkReportReason = 'scam' | 'spam' | 'inappropriate' | 'other'
/** Aberto: entra na hora. Por convite: entra quem recebe o convite. Com aprovação: quem cuida aprova. */
export type JoinPolicy = 'invite' | 'approval' | 'open'
/** Na busca de clubes: escondido, em revisão, aparecendo ou recusado na revisão. */
export type Listing = 'hidden' | 'pending' | 'listed' | 'rejected'

/** Livro como o clube guarda: o atual, os da fila e os já lidos. */
export interface ClubBook {
  id: string
  title: string
  author: string | null
  coverUrl: string | null
}

/** Livro escolhido pela busca, ainda sem capítulos (fila dos próximos). */
export interface BookChoice {
  title: string
  author?: string | null
  isbn?: string | null
  coverUrl?: string | null
}

/** Link de compra como vai ao servidor. O rótulo é opcional: o botão usa a livraria ou quem criou. */
export interface LinkInput {
  url: string
  partnership: boolean
}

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

export interface ClubDetail {
  id: string
  name: string
  about: string | null
  status: ClubSummary['status']
  joinPolicy: JoinPolicy
  /** Só quem criou vê a situação na busca (nos ajustes). */
  listing: Listing
  memberLimit: number
  members: number
  people: Person[]
  /** Os próximos livros, em ordem. */
  upcoming: ClubBook[]
  /** Os já lidos, do mais recente ao mais antigo. */
  shelf: ClubBook[]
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

export type StagePlan = { firstChapter: number; lastChapter: number; dueOn: string }[]

export interface NewClub {
  name: string
  about?: string | null
  joinPolicy: JoinPolicy
  /** Quer aparecer na busca: o clube entra na revisão. */
  listed: boolean
  book: BookChoice & { chapters: number }
  stages: StagePlan
  upcoming: BookChoice[]
  links: LinkInput[]
}

/** O que a busca mostra de um clube. Nunca a conversa nem quem participa. */
export interface PublicClub {
  id: string
  name: string
  about: string | null
  joinPolicy: JoinPolicy
  members: number
  memberLimit: number
  owner: { displayName: string; avatar: number } | null
  book: Omit<ClubBook, 'id'> | null
  upcoming: Omit<ClubBook, 'id'>[]
  membership: Membership | null
}

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

/** Chamada com a conta. Sem conta ou sem internet, o erro tem status 0 e código NETWORK. */
async function call<T>(method: Method, path: string, body?: unknown): Promise<T> {
  const token = await accessToken()
  if (!token) throw new ApiError(0, 'NETWORK')
  return request<T>(method, path, { token, body })
}

const enc = encodeURIComponent

// ---------- Perfil ----------

export const getProfile = () => call<Profile | null>('GET', '/v1/clubs/profile')
export const saveProfile = (displayName: string, avatar: number) =>
  call<Profile>('PUT', '/v1/clubs/profile', { displayName, avatar, adultConfirmed: true, rulesAccepted: true })

// ---------- Clubes ----------

export const listClubs = () => call<ClubSummary[]>('GET', '/v1/clubs')
export const getClub = (id: string) => call<ClubDetail>('GET', `/v1/clubs/${enc(id)}`)
export const createClub = (input: NewClub) => call<{ clubId: string }>('POST', '/v1/clubs', input)
export const closeClub = (id: string) => call<void>('DELETE', `/v1/clubs/${enc(id)}`)
/** Ajustes do clube, só de quem criou. Mudar nome ou sobre de um clube na busca volta para a revisão. */
export const updateClub = (id: string, input: { name?: string; about?: string | null; joinPolicy?: JoinPolicy; listed?: boolean }) =>
  call<{ name: string; about: string | null; joinPolicy: JoinPolicy; listing: Listing }>('PATCH', `/v1/clubs/${enc(id)}`, input)
export const setUpcomingBooks = (id: string, books: BookChoice[]) => call<void>('PUT', `/v1/clubs/${enc(id)}/books/upcoming`, { books })
export const startNextBook = (id: string, chapters: number, stages: StagePlan) =>
  call<{ bookId: string }>('POST', `/v1/clubs/${enc(id)}/books/next`, { chapters, stages })
export const setBookLinks = (id: string, links: LinkInput[]) => call<{ affiliateWarning: boolean }>('PUT', `/v1/clubs/${enc(id)}/book/links`, { links })

// ---------- Busca de clubes ----------

export type DiscoverAccess = 'all' | 'open' | 'approval'
export const discoverClubs = (q: string, access: DiscoverAccess) => {
  const params = new URLSearchParams({ access })
  if (q.trim()) params.set('q', q.trim())
  return call<PublicClub[]>('GET', `/v1/clubs/discover?${params.toString()}`)
}
export const publicClub = (id: string) => call<PublicClub>('GET', `/v1/clubs/${enc(id)}/public`)
export const joinClub = (id: string) => call<{ clubId: string; membership: Membership }>('POST', `/v1/clubs/${enc(id)}/join`, {})
export const leaveClub = (id: string) => call<void>('DELETE', `/v1/clubs/${enc(id)}/me`)
export const updateMe = (id: string, input: { progressChapter?: number | null; shareProgress?: boolean }) =>
  call<void>('PATCH', `/v1/clubs/${enc(id)}/me`, input)
export const listMembers = (id: string) => call<Member[]>('GET', `/v1/clubs/${enc(id)}/members`)
export const approveMember = (id: string, publicId: string) => call<void>('POST', `/v1/clubs/${enc(id)}/members/${enc(publicId)}/approve`)
export const declineMember = (id: string, publicId: string) => call<void>('POST', `/v1/clubs/${enc(id)}/members/${enc(publicId)}/decline`)
export const removeMember = (id: string, publicId: string) => call<void>('DELETE', `/v1/clubs/${enc(id)}/members/${enc(publicId)}`)

// ---------- Convites ----------

export const createInvite = (id: string) => call<{ code: string; expiresAt: string }>('POST', `/v1/clubs/${enc(id)}/invites`, {})
export interface ActiveInvite {
  id: string
  createdAt: string
  expiresAt: string
  uses: number
  maxUses: number
}
/** Convites que ainda valem, só para quem cuida. O código não volta: o servidor guarda só o hash. */
export const listInvites = (id: string) => call<ActiveInvite[]>('GET', `/v1/clubs/${enc(id)}/invites`)
export const revokeInvite = (id: string, inviteId: string) => call<void>('DELETE', `/v1/clubs/${enc(id)}/invites/${enc(inviteId)}`)
export const previewInvite = (code: string) => call<InvitePreview>('GET', `/v1/clubs/invites/${enc(code)}`)
export const acceptInvite = (code: string) => call<{ clubId: string; membership: Membership }>('POST', `/v1/clubs/invites/${enc(code)}/accept`, {})

/** O código de um convite colado: aceita o link inteiro ou só o código. */
export function inviteCode(text: string): string | null {
  const match = text.trim().match(/(?:convite\/|invite\/)?([A-Za-z0-9_-]{10,20})\s*$/)
  return match ? match[1] : null
}

/** O link que vai junto do convite. Abre o app direto em quem o tem instalado. */
export const inviteLink = (code: string) => `pinhabook://clubs/invite/${code}`

// ---------- Conversa ----------

export const listPosts = (id: string, stageId: string, opts: { reveal?: boolean; before?: string } = {}) => {
  const q = new URLSearchParams()
  if (opts.reveal) q.set('reveal', 'true')
  if (opts.before) q.set('before', opts.before)
  const qs = q.toString()
  return call<PostPage>('GET', `/v1/clubs/${enc(id)}/stages/${enc(stageId)}/posts${qs ? `?${qs}` : ''}`)
}
export const sendPost = (id: string, stageId: string, body: string, replyToId?: string | null) =>
  call<{ id: string; createdAt: string }>('POST', `/v1/clubs/${enc(id)}/stages/${enc(stageId)}/posts`, { body, replyToId: replyToId ?? null })
export const deletePost = (id: string, postId: string) => call<void>('DELETE', `/v1/clubs/${enc(id)}/posts/${enc(postId)}`)
export const toggleReaction = (id: string, postId: string, kind: ReactionKind) =>
  call<{ on: boolean }>('POST', `/v1/clubs/${enc(id)}/posts/${enc(postId)}/reactions`, { kind })
export const reportPost = (id: string, postId: string, reason: ReportReason, note?: string) =>
  call<{ id: string; dueAt: string }>('POST', `/v1/clubs/${enc(id)}/posts/${enc(postId)}/report`, { reason, note: note || null })
export const reportLink = (id: string, linkId: string, reason: LinkReportReason, note?: string) =>
  call<{ id: string; dueAt: string }>('POST', `/v1/clubs/${enc(id)}/book/links/${enc(linkId)}/report`, { reason, note: note || null })
export const countLinkClick = (id: string, linkId: string) => call<void>('POST', `/v1/clubs/${enc(id)}/book/links/${enc(linkId)}/click`)
export const blockPerson = (publicId: string) => call<void>('PUT', `/v1/clubs/blocks/${enc(publicId)}`)
export const unblockPerson = (publicId: string) => call<void>('DELETE', `/v1/clubs/blocks/${enc(publicId)}`)
export const listBlocks = () => call<Profile[]>('GET', '/v1/clubs/blocks')

// ---------- Encontros ----------

export const listMeetings = (id: string) => call<MeetingSummary[]>('GET', `/v1/clubs/${enc(id)}/meetings`)
export const getMeeting = (id: string, meetingId: string) => call<Meeting>('GET', `/v1/clubs/${enc(id)}/meetings/${enc(meetingId)}`)
export const createMeeting = (id: string, startsAt: string, stageId?: string | null) =>
  call<{ id: string }>('POST', `/v1/clubs/${enc(id)}/meetings`, { startsAt, stageId: stageId ?? null })
export const rsvp = (id: string, meetingId: string, going: boolean) => call<void>('POST', `/v1/clubs/${enc(id)}/meetings/${enc(meetingId)}/rsvp`, { going })
export const openRoom = (id: string, meetingId: string, roomUrl: string, note?: string) =>
  call<void>('POST', `/v1/clubs/${enc(id)}/meetings/${enc(meetingId)}/open`, { roomUrl, note: note || null })
export const closeRoom = (id: string, meetingId: string) => call<void>('POST', `/v1/clubs/${enc(id)}/meetings/${enc(meetingId)}/close`)

// ---------- Erros ----------

/** A chave do texto para um erro dos clubes. Os códigos são do servidor; o texto, do app. */
export function clubErrorKey(err: unknown): string {
  if (!(err instanceof ApiError)) return 'clubs.error.generic'
  if (err.status === 0) return 'clubs.error.network'
  const known = [
    'CLUB_NOT_FOUND', 'CLUB_MANAGER_ONLY', 'CLUB_OWNER_ONLY', 'CLUB_READ_ONLY', 'CLUB_SUSPENDED', 'CLUB_FULL', 'INVITE_INVALID',
    'POST_LINKS_NOT_ALLOWED', 'POST_LENGTH', 'PROFILE_NAME_INVALID', 'PROFILE_REQUIRED', 'CLUBS_ADULTS_ONLY', 'CLUB_RULES_REQUIRED',
    'CLUB_CREATE_REQUIRES_CLOUD', 'CLUB_NAME_INVALID', 'CLUB_SCHEDULE_INVALID', 'CLUB_OWNER_LIMIT', 'CLUB_OWNER_CANNOT_LEAVE',
    'MEETING_NOT_NOW', 'ROOM_URL_INVALID', 'MEETING_TIME_INVALID', 'MEETING_OVER', 'REPORT_OWN_POST', 'BLOCK_SELF', 'POST_UNDER_REVIEW',
    'NAME_RESERVED', 'TEXT_NOT_ALLOWED', 'BOOK_LINK_NOT_FOUND', 'REPORT_OWN_LINK',
    'CLUB_BOOKS_INVALID', 'CLUB_NO_NEXT_BOOK', 'BOOK_LINK_SHORT', 'BOOK_LINK_REMOVED', 'BOOK_LINK_INVALID', 'BOOK_LINKS_LIMIT',
  ]
  return known.includes(err.code) ? `clubs.error.${err.code}` : 'clubs.error.generic'
}

// ---------- Cronograma ----------

/** Data local no formato do servidor (AAAA-MM-DD). */
export function isoDay(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

/**
 * Divide o livro em etapas quase iguais, a primeira terminando `everyDays`
 * depois de `start`. As primeiras etapas ficam com o capítulo que sobra.
 */
export function splitSchedule(chapters: number, count: number, start: Date, everyDays: number): StagePlan {
  const n = Math.max(1, Math.min(count, chapters, 30))
  const base = Math.floor(chapters / n)
  const extra = chapters % n
  const out: StagePlan = []
  let first = 1
  for (let i = 0; i < n; i++) {
    const last = first + base - 1 + (i < extra ? 1 : 0)
    const due = new Date(start.getFullYear(), start.getMonth(), start.getDate() + everyDays * (i + 1))
    out.push({ firstChapter: first, lastChapter: last, dueOn: isoDay(due) })
    first = last + 1
  }
  return out
}

// ---------- Links que abrem fora do app ----------

/** Salas aceitas, as mesmas do servidor (api/src/modules/meetings.ts). */
export const ROOM_HOSTS = ['meet.google.com', 'zoom.us', 'teams.microsoft.com', 'teams.live.com', 'youtube.com', 'youtu.be']

/**
 * O endereço só sai do app se for https de um domínio de verdade: sem usuário e senha, sem IP,
 * sem localhost, sem punycode e, com `hosts`, só daquela lista. O servidor já confere; esta é a
 * segunda barreira, para dado antigo ou uma regressão lá não virar um `intent:` aqui.
 */
export function safeExternalUrl(value: string, hosts?: string[]): string | null {
  try {
    const url = new URL(value)
    const host = url.hostname.toLowerCase()
    if (url.protocol !== 'https:' || url.username || url.password) return null
    if (/^[\d.]+$/.test(host) || host.includes(':') || !host.includes('.') || host === 'localhost') return null
    if (host.split('.').some(p => p.startsWith('xn--'))) return null
    if (hosts && !hosts.some(h => host === h || host.endsWith('.' + h))) return null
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
