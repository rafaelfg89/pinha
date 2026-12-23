/**
 * As leituras do backoffice: uma função e um tipo por tela.
 *
 * Os tipos espelham `api/src/modules/metrics.ts`. Um campo que a tela pede e
 * a API não manda é o defeito que o Bardofolk levou um mês para ver — quando
 * mexer num lado, confira o outro na mesma entrega.
 */

import { callApi, downloadJson } from './session.ts'

export type Days = 7 | 30 | 90

export type Overview = {
  days: number
  activeReaders: { day: number; week: number; month: number }
  resumeAccuracy: number | null
  wordsPerReader: number
  subscribers: number
  funnel: Array<{ step: string; installs: number }>
  formats: Array<{ format: string; opens: number }>
  features: Array<{ name: string; count: number; installs: number }>
  series: Array<{ day: string; readers: number; minutes: number }>
}

export type Retention = {
  weeks: number
  cohorts: Array<{ cohort: string; size: number; retention: number[] }>
  subscriptionFunnel: { paywall: number; checkout: number; subscribed: number }
  dictionaryRetention: Array<{ usedDictionary: boolean; installs: number; retainedWeek4: number }>
}

export type UserRow = {
  id: string
  pseudonym: string
  createdAt: string
  lastSeenAt: string
  platforms: string[]
  plan: 'cloud' | 'free'
  store: string | null
  cloudFiles: number
  cloudBytes: number
}

export type UserList = { page: number; pageSize: number; total: number; users: UserRow[] }

export type UserDetail = {
  id: string
  pseudonym: string
  createdAt: string
  lastSeenAt: string
  entitlements: Array<Record<string, unknown>>
  sessions: Array<{ platform: string | null; app_version: string | null; created_at: string; revoked_at: string | null }>
  library: Array<{ collection: string; live: number; total: number }>
  cloud: { files: number; bytes: number; quotaBytes: number }
  timeline: Array<{ ts: string; name: string; platform: string; app_version: string; props: Record<string, unknown> }>
}

export type Health = {
  days: number
  failures: Array<{ name: string; errorCode: string; count: number; installs: number }>
  sync: { completed: number; failed: number; p95Ms: number | null }
  versions: Array<{ platform: string; appVersion: string; installs: number }>
  rejections: Array<{ reason: string; eventName: string; count: number }>
}

export type Subscriptions = {
  byStore: Array<{ store: string; productId: string; period: string | null; live: number }>
  mrrCents: Record<string, number>
  cancellations: Array<{ reason: string; store: string; count: number }>
  trend: Array<{ day: string; store: string; subscribers: number }>
}

export type Reading = {
  days: number
  /** Abaixo deste número de contas, a API não manda média nem título. */
  minGroup: number
  accounts: number
  averages: {
    minutesPerActiveDay: number | null
    activeDays30: number | null
    books: number | null
    booksFinishedYear: number | null
  }
  booksPerAccount: Array<{ key: string; accounts: number }>
  minutesPerActiveDay: Array<{ key: string; accounts: number }>
  topBooks: Array<{
    title: string
    author: string | null
    readers: number
    finished: number
    paper: number
    avgProgress: number
    avgMinutes: number
  }>
  booksBelowMinimum: number
}

export type PrivacyOverview = {
  catalog: {
    version: number
    events: Array<{
      name: string
      answers: string
      serverOnly: boolean
      requiresAccount: boolean
      props: Array<{ name: string; type: string; values?: string[]; range?: [number, number]; maxLength?: number }>
    }>
    errorCodes: string[]
  }
  retention: { months: number; partitions: string[]; cloudGraceDays: number }
  consentRevokedLast30Days: number
  requests: Array<{
    id: string
    kind: 'export' | 'delete'
    origin: string
    subject_pseudonym: string
    created_at: string
    completed_at: string | null
    summary: Record<string, number> | null
    admin_name: string | null
  }>
}

export type AuditRow = {
  id: string
  at: string
  action: string
  targetType: string | null
  target: string | null
  ip: string | null
  detail: Record<string, unknown> | null
  adminName: string
  adminEmail: string
}

export const fetchOverview = (days: Days) => callApi<Overview>(`/v1/admin/overview?days=${days}`)
export const fetchRetention = (weeks: number) => callApi<Retention>(`/v1/admin/retention?weeks=${weeks}`)
export const fetchUsers = (search: string, page: number) =>
  callApi<UserList>(`/v1/admin/users?${new URLSearchParams({ search, page: String(page) })}`)
export const fetchUser = (id: string) => callApi<UserDetail>(`/v1/admin/users/${encodeURIComponent(id)}`)
export const exportUser = (id: string, pseudonym: string) => downloadJson(`/v1/admin/users/${encodeURIComponent(id)}/export`, `${pseudonym}.json`)
export const deleteUser = (id: string, reason: string) =>
  callApi<{ pseudonym: string }>(`/v1/admin/users/${encodeURIComponent(id)}`, { method: 'DELETE', payload: { reason } })
export const fetchHealth = (days: Days) => callApi<Health>(`/v1/admin/health?days=${days}`)
export const fetchSubscriptions = () => callApi<Subscriptions>('/v1/admin/subscriptions')
export const fetchReading = (days: Days) => callApi<Reading>(`/v1/admin/reading?days=${days}`)
export const fetchPrivacy = () => callApi<PrivacyOverview>('/v1/admin/privacy')
export const fetchAudit = () => callApi<AuditRow[]>('/v1/admin/audit')

// ------------------------------------------------------------ clubes (BK1, BK2)
// Espelham `api/src/modules/moderation.ts` e `api/src/modules/adminAccess.ts`.

export type ReportReason = 'spoiler' | 'offense' | 'spam' | 'inappropriate' | 'other' | 'scam'
export type ReportAction = 'hide_post' | 'warn' | 'remove_member' | 'suspend_club' | 'dismiss' | 'remove_link'

export type ReportRow = {
  id: string
  club: string | null
  /** Mensagem da conversa ou link de compra do livro. */
  target: 'post' | 'link'
  reason: ReportReason
  reported: string | null
  reportsAgainst: number
  status: 'open' | 'resolved' | 'dismissed'
  action: ReportAction | null
  dueAt: string
  overdue: boolean
  createdAt: string
}

export type ReportDetail = {
  id: string
  club: string | null
  clubId: string | null
  clubStatus: string | null
  reason: ReportReason
  note: string | null
  status: ReportRow['status']
  action: ReportAction | null
  dueAt: string
  reported: string | null
  reporter: string | null
  previousReports: number
  post: { body: string; createdAt: string; hidden: boolean } | null
  /** `online` falso: o link já saiu do clube. O rótulo é o que o criador digitou. */
  link: { url: string; label: string | null; online: boolean } | null
  context: Array<{ author: string | null; body: string; createdAt: string }>
}

export type ClubRow = {
  id: string
  name: string
  joinPolicy: 'invite' | 'approval' | 'open'
  status: 'active' | 'read_only' | 'suspended' | 'closed'
  /** Na busca de clubes: pediu (pending), aprovado (listed), recusado ou fora. */
  listing: ClubListing
  listingRequestedAt: string | null
  owner: string | null
  members: number
  memberLimit: number
  posts30d: number
  openReports: number
  createdAt: string
}

export type ClubActivity =
  | { kind: 'meeting_scheduled' | 'meeting_held'; at: string; startsAt: string; stage: { first: number; last: number } | null }
  | { kind: 'report_received'; at: string; reason: ReportReason; status: string }
  | { kind: 'member_joined'; at: string; who: string | null; status: string }

export type ClubListing = 'hidden' | 'pending' | 'listed' | 'rejected'

export type ClubAdmin = {
  id: string
  name: string
  /** O sobre é público na busca; a revisão lê. */
  about: string | null
  status: ClubRow['status']
  joinPolicy: ClubRow['joinPolicy']
  listing: ClubListing
  listingRequestedAt: string | null
  upcoming: Array<{ title: string; author: string | null }>
  createdAt: string
  owner: string | null
  members: number
  memberLimit: number
  book: { title: string; author: string | null; stage: number | null; stages: number } | null
  openReports: number
  activity: ClubActivity[]
}

export type AccessOutcome = 'ok' | 'login' | 'login_denied' | 'denied' | 'not_found' | 'error'
export type AccessEntry = {
  id: number
  at: string
  outcome: AccessOutcome
  method: string
  path: string
  status: number
  code: string | null
  admin: string | null
  email: string | null
  ip: string | null
  userAgent: string | null
}

export const fetchReports = (status: 'open' | 'closed') => callApi<ReportRow[]>(`/v1/admin/reports?status=${status}`)
export const fetchReport = (id: string) => callApi<ReportDetail>(`/v1/admin/reports/${encodeURIComponent(id)}`)
export const resolveReport = (id: string, action: ReportAction, note?: string) =>
  callApi<void>(`/v1/admin/reports/${encodeURIComponent(id)}/resolve`, { method: 'POST', payload: { action, note: note || null } })
export const fetchClubs = (listing?: 'pending' | 'listed' | 'rejected') => callApi<ClubRow[]>(`/v1/admin/clubs${listing ? `?listing=${listing}` : ''}`)
export const reviewListing = (id: string, approve: boolean, note?: string) =>
  callApi<void>(`/v1/admin/clubs/${encodeURIComponent(id)}/listing`, { method: 'POST', payload: { approve, note: note || null } })
export const fetchClub = (id: string) => callApi<ClubAdmin>(`/v1/admin/clubs/${encodeURIComponent(id)}`)
export const setClubSuspended = (id: string, suspended: boolean, reason: string) =>
  callApi<void>(`/v1/admin/clubs/${encodeURIComponent(id)}/suspension`, { method: 'POST', payload: { suspended, reason } })
export const fetchAccess = (outcome?: AccessOutcome | 'attempts') =>
  callApi<{ entries: AccessEntry[]; deniedLastDay: number }>(`/v1/admin/access${outcome ? `?outcome=${outcome}` : ''}`)
