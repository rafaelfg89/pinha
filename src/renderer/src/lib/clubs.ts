import { useCallback, useEffect, useRef, useState } from 'react'
import {
  CLUB_ERROR_CODES,
  type ClubDetail,
  type ClubMethod,
  type ClubSummary,
  type InvitePreview,
  type Meeting,
  type MeetingSummary,
  type Member,
  type Membership,
  type NewClub,
  type NoticePreferences,
  type PostPage,
  type Profile,
  type ReactionKind,
  type ReportReason,
  type LinkReportReason,
  type JoinPolicy,
  type Listing,
  type NewLink,
  type PickedBook,
  type PublicClub
} from '@shared/clubs'

// Clubes de leitura na tela. Cada função devolve o que o servidor manda, sem cache
// próprio: as telas leem de novo quando algo muda (aviso novo, foco na janela).

export class ClubError extends Error {
  readonly status: number
  readonly code: string
  constructor(status: number, code: string) {
    super(code)
    this.status = status
    this.code = code
  }
}

async function call<T>(method: ClubMethod, path: string, body?: unknown): Promise<T> {
  const reply = await window.folio.clubs.call<T>(method, path, body)
  if (!reply.ok) throw new ClubError(reply.status, reply.code)
  return reply.data
}

const enc = encodeURIComponent

// ---------- Perfil ----------

export const getProfile = (): Promise<Profile | null> => call('GET', '/v1/clubs/profile')
export const saveProfile = (displayName: string, avatar: number): Promise<Profile> =>
  call('PUT', '/v1/clubs/profile', { displayName, avatar, adultConfirmed: true, rulesAccepted: true })

// ---------- Clubes ----------

export const listClubs = (): Promise<ClubSummary[]> => call('GET', '/v1/clubs')
export const getClub = (id: string): Promise<ClubDetail> => call('GET', `/v1/clubs/${enc(id)}`)
export const createClub = (input: NewClub): Promise<{ clubId: string }> => call('POST', '/v1/clubs', input)
export const closeClub = (id: string): Promise<void> => call('DELETE', `/v1/clubs/${enc(id)}`)
export const updateClubSettings = (
  id: string,
  input: { name?: string; about?: string | null; joinPolicy?: JoinPolicy; listed?: boolean }
): Promise<{ name: string; about: string | null; joinPolicy: JoinPolicy; listing: Listing }> => call('PATCH', `/v1/clubs/${enc(id)}`, input)

// ---------- Livros e onde comprar (só quem criou) ----------

export const setUpcomingBooks = (id: string, books: PickedBook[]): Promise<void> => call('PUT', `/v1/clubs/${enc(id)}/books/upcoming`, { books })
export const startNextBook = (id: string, chapters: number, stages: NewClub['stages']): Promise<{ bookId: string }> =>
  call('POST', `/v1/clubs/${enc(id)}/books/next`, { chapters, stages })
export const setBookLinks = (id: string, links: NewLink[]): Promise<{ affiliateWarning: boolean }> => call('PUT', `/v1/clubs/${enc(id)}/book/links`, { links })

// ---------- Busca de clubes ----------

export function discoverClubs(q: string, access: 'all' | 'open' | 'approval'): Promise<PublicClub[]> {
  const p = new URLSearchParams()
  if (q.trim()) p.set('q', q.trim())
  if (access !== 'all') p.set('access', access)
  const qs = p.toString()
  return call('GET', `/v1/clubs/discover${qs ? `?${qs}` : ''}`)
}
export const publicClub = (id: string): Promise<PublicClub> => call('GET', `/v1/clubs/${enc(id)}/public`)
export const joinListedClub = (id: string): Promise<{ clubId: string; membership: Membership }> => call('POST', `/v1/clubs/${enc(id)}/join`, {})
export const leaveClub = (id: string): Promise<void> => call('DELETE', `/v1/clubs/${enc(id)}/me`)
export const updateMe = (id: string, input: { progressChapter?: number | null; shareProgress?: boolean }): Promise<void> =>
  call('PATCH', `/v1/clubs/${enc(id)}/me`, input)
export const listMembers = (id: string): Promise<Member[]> => call('GET', `/v1/clubs/${enc(id)}/members`)
export const approveMember = (id: string, publicId: string): Promise<void> => call('POST', `/v1/clubs/${enc(id)}/members/${enc(publicId)}/approve`)
export const declineMember = (id: string, publicId: string): Promise<void> => call('POST', `/v1/clubs/${enc(id)}/members/${enc(publicId)}/decline`)
export const removeMember = (id: string, publicId: string): Promise<void> => call('DELETE', `/v1/clubs/${enc(id)}/members/${enc(publicId)}`)

// ---------- Convites ----------

export const createInvite = (id: string): Promise<{ code: string; expiresAt: string }> => call('POST', `/v1/clubs/${enc(id)}/invites`, {})
export const previewInvite = (code: string): Promise<InvitePreview> => call('GET', `/v1/clubs/invites/${enc(code)}`)
export const listInvites = (id: string): Promise<{ id: string; createdAt: string; expiresAt: string; uses: number; maxUses: number }[]> =>
  call('GET', `/v1/clubs/${enc(id)}/invites`)
export const revokeInvite = (id: string, inviteId: string): Promise<void> => call('DELETE', `/v1/clubs/${enc(id)}/invites/${enc(inviteId)}`)
export const acceptInvite = (code: string): Promise<{ clubId: string; membership: Membership }> =>
  call('POST', `/v1/clubs/invites/${enc(code)}/accept`, {})

// ---------- Conversa ----------

export function listPosts(id: string, stageId: string, opts: { reveal?: boolean; before?: string } = {}): Promise<PostPage> {
  const q = new URLSearchParams()
  if (opts.reveal) q.set('reveal', 'true')
  if (opts.before) q.set('before', opts.before)
  const qs = q.toString()
  return call('GET', `/v1/clubs/${enc(id)}/stages/${enc(stageId)}/posts${qs ? `?${qs}` : ''}`)
}
export const sendPost = (id: string, stageId: string, body: string, replyToId?: string | null): Promise<{ id: string; createdAt: string }> =>
  call('POST', `/v1/clubs/${enc(id)}/stages/${enc(stageId)}/posts`, { body, replyToId: replyToId ?? null })
export const deletePost = (id: string, postId: string): Promise<void> => call('DELETE', `/v1/clubs/${enc(id)}/posts/${enc(postId)}`)
export const toggleReaction = (id: string, postId: string, kind: ReactionKind): Promise<{ on: boolean }> =>
  call('POST', `/v1/clubs/${enc(id)}/posts/${enc(postId)}/reactions`, { kind })
export const reportPost = (id: string, postId: string, reason: ReportReason, note?: string): Promise<{ id: string; dueAt: string }> =>
  call('POST', `/v1/clubs/${enc(id)}/posts/${enc(postId)}/report`, { reason, note: note || null })
export const reportLink = (id: string, linkId: string, reason: LinkReportReason, note?: string): Promise<{ id: string; dueAt: string }> =>
  call('POST', `/v1/clubs/${enc(id)}/book/links/${enc(linkId)}/report`, { reason, note: note || null })
export const countLinkClick = (id: string, linkId: string): Promise<void> => call('POST', `/v1/clubs/${enc(id)}/book/links/${enc(linkId)}/click`)
export const blockPerson = (publicId: string): Promise<void> => call('PUT', `/v1/clubs/blocks/${enc(publicId)}`)
export const unblockPerson = (publicId: string): Promise<void> => call('DELETE', `/v1/clubs/blocks/${enc(publicId)}`)
export const listBlocks = (): Promise<Profile[]> => call('GET', '/v1/clubs/blocks')

// ---------- Encontros ----------

export const listMeetings = (id: string): Promise<MeetingSummary[]> => call('GET', `/v1/clubs/${enc(id)}/meetings`)
export const getMeeting = (id: string, meetingId: string): Promise<Meeting> => call('GET', `/v1/clubs/${enc(id)}/meetings/${enc(meetingId)}`)
export const createMeeting = (id: string, startsAt: string, stageId?: string | null): Promise<{ id: string }> =>
  call('POST', `/v1/clubs/${enc(id)}/meetings`, { startsAt, stageId: stageId ?? null })
export const rsvp = (id: string, meetingId: string, going: boolean): Promise<void> =>
  call('POST', `/v1/clubs/${enc(id)}/meetings/${enc(meetingId)}/rsvp`, { going })
export const openRoom = (id: string, meetingId: string, roomUrl: string): Promise<void> =>
  call('POST', `/v1/clubs/${enc(id)}/meetings/${enc(meetingId)}/open`, { roomUrl, note: null })
export const closeRoom = (id: string, meetingId: string): Promise<void> => call('POST', `/v1/clubs/${enc(id)}/meetings/${enc(meetingId)}/close`)

// ---------- Avisos ----------

export const getNoticePreferences = (): Promise<NoticePreferences> => call('GET', '/v1/notifications/preferences')
export const setNoticePreferences = (patch: Partial<NoticePreferences>): Promise<NoticePreferences> =>
  call('PUT', '/v1/notifications/preferences', patch)

// ---------- Erros ----------

/** A chave do texto para um erro dos clubes. Os códigos são do servidor; o texto, do app. */
export function clubErrorKey(err: unknown): string {
  if (!(err instanceof ClubError)) return 'clubs.error.generic'
  if (err.status === 0) return 'clubs.error.network'
  return CLUB_ERROR_CODES.includes(err.code) ? `clubs.error.${err.code}` : 'clubs.error.generic'
}

// ---------- Leitura com recarga ----------

const listeners = new Set<() => void>()

/** Algo mudou nos clubes: toda tela aberta lê de novo. */
export function clubsChanged(): void {
  listeners.forEach((l) => l())
}

/** Liga a recarga por avisos novos e pela volta à janela (chamado uma vez no App). */
export function startClubsMirror(): () => void {
  const offChanged = window.folio.onClubsChanged(clubsChanged)
  // Voltar à janela relê, mas não a cada clique entre janelas.
  let last = Date.now()
  const onFocus = (): void => {
    if (Date.now() - last < 30_000) return
    last = Date.now()
    clubsChanged()
  }
  window.addEventListener('focus', onFocus)
  return () => {
    offChanged()
    window.removeEventListener('focus', onFocus)
  }
}

export interface Remote<T> {
  data: T | undefined
  error: unknown
  loading: boolean
  reload: () => void
  setData: (value: T) => void
}

/**
 * Lê do servidor e guarda o resultado. Troca de `key` lê de novo do zero; uma recarga
 * mantém o que já está na tela até a resposta chegar.
 */
export function useRemote<T>(load: () => Promise<T>, key: string): Remote<T> {
  const [state, setState] = useState<{ key: string; data?: T; error?: unknown; loading: boolean }>({ key, loading: true })
  const loadRef = useRef(load)
  useEffect(() => {
    loadRef.current = load
  })
  const turn = useRef(0)

  const reload = useCallback(() => {
    const mine = ++turn.current
    setState((s) => ({ ...s, key, loading: true }))
    loadRef
      .current()
      .then((data) => mine === turn.current && setState({ key, data, loading: false }))
      .catch((error: unknown) => mine === turn.current && setState((s) => ({ key, data: s.key === key ? s.data : undefined, error, loading: false })))
  }, [key])

  useEffect(() => {
    reload()
    listeners.add(reload)
    return () => void listeners.delete(reload)
  }, [reload])

  const setData = useCallback((data: T) => setState({ key, data, loading: false }), [key])
  const current = state.key === key
  return {
    data: current ? state.data : undefined,
    error: current ? state.error : undefined,
    loading: !current || state.loading,
    reload,
    setData
  }
}

// ---------- Formatação ----------

/** "9 de janeiro", no idioma do app. */
export function dayLabel(iso: string, locale: string): string {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(`${iso}T12:00:00`) : new Date(iso)
  return d.toLocaleDateString(locale, { day: 'numeric', month: 'long' })
}

/** "Quinta, 9 de janeiro · 19h30" (ou o equivalente no idioma). */
export function meetingLabel(iso: string, locale: string): string {
  const d = new Date(iso)
  const weekday = d.toLocaleDateString(locale, { weekday: 'long' })
  const day = d.toLocaleDateString(locale, { day: 'numeric', month: 'long' })
  const time = d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
  return `${weekday.charAt(0).toLocaleUpperCase(locale)}${weekday.slice(1)}, ${day} · ${time}`
}

/** "Quinta, 19h30": a etiqueta curta do próximo encontro no cartão do clube. */
export function shortMeetingLabel(iso: string, locale: string): string {
  const d = new Date(iso)
  const weekday = d.toLocaleDateString(locale, { weekday: 'long' })
  const time = d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
  return `${weekday.charAt(0).toLocaleUpperCase(locale)}${weekday.slice(1)}, ${time}`
}

export const timeLabel = (iso: string, locale: string): string =>
  new Date(iso).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
