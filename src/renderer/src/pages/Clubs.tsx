import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowRight, Ban, Bell, BookOpen, CalendarPlus, ChevronLeft, Compass, Copy, DoorOpen, ExternalLink, Flag, Menu, Minus, Plus, Settings2, ShoppingBag, Trash2, UserPlus, Users, X } from 'lucide-react'
import { hostOf, type ClubDetail, type ClubSummary, type MeetingSummary, type Post, type Profile, type ReactionKind, type Stage } from '@shared/clubs'
import { useApp } from '../app-context'
import { useDialog, type MenuOption } from '../components/Dialog'
import { ArtHero, ClubBookCover, MessageBubble, People, StageRow, stageState } from '../components/clubs'
import {
  ClubBooksDialog,
  ClubLinksDialog,
  ClubSettingsDialog,
  DiscoverDialog,
  InviteDialog,
  JoinDialog,
  MeetingDialog,
  MembersDialog,
  NewClubDialog,
  NewMeetingDialog,
  ProfileDialog,
  ReportDialog
} from '../components/ClubDialogs'
import { useAccount } from '../lib/account'
import { getIntlLocale, useI18n } from '../i18n'
import {
  blockPerson,
  closeClub,
  clubErrorKey,
  clubsChanged,
  countLinkClick,
  dayLabel,
  deletePost,
  getClub,
  getProfile,
  leaveClub,
  listClubs,
  listMeetings,
  listPosts,
  meetingLabel,
  sendPost,
  shortMeetingLabel,
  timeLabel,
  toggleReaction,
  updateMe,
  useRemote
} from '../lib/clubs'
import benchArt from '../assets/illustrations/readers-on-bench.webp'
import inviteArt from '../assets/illustrations/reader-opens-invite.webp'
import underArt from '../assets/illustrations/reader-under-araucaria.webp'

/** Janelas abertas sobre a tela dos clubes. */
type Sheet =
  | { kind: 'profile'; then?: () => void }
  | { kind: 'join'; code?: string }
  | { kind: 'new' }
  | { kind: 'invite' }
  | { kind: 'members' }
  | { kind: 'meeting'; id: string }
  | { kind: 'newMeeting' }
  | { kind: 'report'; post: Post }
  | { kind: 'reportLink'; linkId: string }
  | { kind: 'discover'; clubId?: string; join?: boolean }
  | { kind: 'books' }
  | { kind: 'links' }
  | { kind: 'settings' }

export interface ClubsRoute {
  clubId?: string
  stageId?: string
  meetingId?: string
  invite?: string
  /** Muda a cada pedido vindo de fora (aviso, link), para abrir de novo a mesma janela. */
  nonce?: number
}

/** Clubes de leitura no Windows (Figma › WK1 lista e clube, WK2 etapa e conversa). */
export function ClubsPage({ route }: { route: ClubsRoute }): ReactNode {
  const { t } = useI18n()
  const { go } = useApp()
  const account = useAccount()
  const signedIn = !!account?.account

  if (!signedIn) {
    return (
      <div className="screen clubs-empty">
        <ArtHero art={benchArt} title={t('clubs.empty.title')} text={t('clubs.signedOut.text')}>
          {account?.available && (
            <button className="btn btn-primary btn-wide" onClick={() => go({ name: 'signIn' })}>
              {t('clubs.signedOut.cta')}
            </button>
          )}
        </ArtHero>
      </div>
    )
  }
  return <SignedInClubs route={route} canCreate={account?.account?.cloud.mode === 'full'} />
}

function SignedInClubs({ route, canCreate }: { route: ClubsRoute; canCreate: boolean }): ReactNode {
  const { t } = useI18n()
  const { go } = useApp()
  const clubs = useRemote(listClubs, 'clubs')
  const profile = useRemote(getProfile, 'profile')
  const [sheet, setSheet] = useState<Sheet | null>(null)
  const close = useCallback(() => setSheet(null), [])

  // Pedidos de fora (aviso do Windows, link de convite): abre a janela certa.
  useEffect(() => {
    if (route.invite) setSheet({ kind: 'join', code: route.invite })
    else if (route.meetingId) setSheet({ kind: 'meeting', id: route.meetingId })
  }, [route.invite, route.meetingId, route.nonce])

  const needProfile = useCallback((then?: () => void) => setSheet({ kind: 'profile', then }), [])
  const withProfile = (next: Sheet): void => (profile.data ? setSheet(next) : needProfile(() => setSheet(next)))

  const list = clubs.data ?? []
  const active = list.filter((c) => c.membership === 'active')
  // Sem clube escolhido, o primeiro da lista fica aberto ao lado (Figma › WK1).
  const selectedId = route.clubId ?? active[0]?.id
  const openClub = (id: string): void => go({ name: 'clubs', clubId: id })

  return (
    <div className={`clubs-layout ${route.stageId ? 'talk' : ''}`}>
      {route.stageId && selectedId ? (
        <StageView clubId={selectedId} stageId={route.stageId} onSheet={setSheet} />
      ) : (
        <>
          <aside className="clubs-list" aria-label={t('clubs.title')}>
            <div className="clubs-list-head">
              <h1 className="t-h1">{t('clubs.title')}</h1>
              {canCreate && (
                <button className="btn btn-primary" onClick={() => withProfile({ kind: 'new' })}>
                  {t('clubs.create')}
                </button>
              )}
            </div>
            <div className="row" style={{ gap: 8 }}>
              <button className="btn btn-secondary btn-sm" onClick={() => setSheet({ kind: 'join' })}>
                <UserPlus strokeWidth={2} aria-hidden />
                {t('clubs.haveInvite')}
              </button>
              <button className="icon-btn outline discover-btn" aria-label={t('clubs.discover')} title={t('clubs.discover')} onClick={() => setSheet({ kind: 'discover' })}>
                <Compass strokeWidth={2} />
              </button>
            </div>
            {clubs.error && !clubs.data ? (
              <ErrorCard error={clubs.error} onRetry={clubs.reload} />
            ) : !clubs.data ? (
              <>
                <div className="skeleton" style={{ height: 140 }} />
                <div className="skeleton" style={{ height: 140 }} />
              </>
            ) : (
              list.map((c) => <ClubCard key={c.id} club={c} selected={c.id === selectedId} onOpen={() => openClub(c.id)} />)
            )}
          </aside>
          <section className="clubs-detail">
            {selectedId ? (
              <ClubView key={selectedId} clubId={selectedId} onSheet={setSheet} />
            ) : (
              clubs.data && (
                <ArtHero art={benchArt} title={t('clubs.empty.title')} text={t('clubs.empty.text')}>
                  {canCreate && (
                    <button className="btn btn-primary" onClick={() => withProfile({ kind: 'new' })}>
                      {t('clubs.createFirst')}
                    </button>
                  )}
                  <button className="btn btn-secondary" onClick={() => setSheet({ kind: 'join' })}>
                    {t('clubs.haveInvite')}
                  </button>
                  <button className="btn btn-secondary" onClick={() => setSheet({ kind: 'discover' })}>
                    <Compass strokeWidth={2} aria-hidden />
                    {t('clubs.discover')}
                  </button>
                </ArtHero>
              )
            )}
          </section>
        </>
      )}

      {sheet?.kind === 'profile' && (
        <ProfileDialog
          initial={profile.data ?? null}
          onClose={close}
          onSaved={(p: Profile) => {
            profile.setData(p)
            if (sheet.then) sheet.then()
            else close()
          }}
        />
      )}
      {sheet?.kind === 'join' && (
        <JoinDialog
          code={sheet.code}
          onClose={close}
          needProfile={(retry) => needProfile(() => {
            setSheet({ kind: 'join', code: sheet.code })
            retry()
          })}
          onJoined={(clubId) => {
            close()
            openClub(clubId)
          }}
        />
      )}
      {sheet?.kind === 'discover' && (
        <DiscoverDialog
          key={`${sheet.clubId ?? ''}:${sheet.join ? 1 : 0}`}
          clubId={sheet.clubId}
          autoJoin={sheet.join}
          onClose={close}
          onOpenClub={(clubId) => {
            close()
            openClub(clubId)
          }}
          needProfile={(clubId) => needProfile(() => setSheet({ kind: 'discover', clubId, join: true }))}
        />
      )}
      {sheet?.kind === 'new' && (
        <NewClubDialog
          onClose={close}
          onCreated={(clubId) => {
            close()
            openClub(clubId)
          }}
        />
      )}
      <ClubSheets clubId={selectedId} sheet={sheet} onClose={close} onSheet={setSheet} />
    </div>
  )
}

/** Janelas que dependem do clube aberto: convite, participantes, encontros e denúncia. */
function ClubSheets({ clubId, sheet, onClose, onSheet }: { clubId?: string; sheet: Sheet | null; onClose: () => void; onSheet: (s: Sheet) => void }): ReactNode {
  const needsClub = sheet && ['invite', 'members', 'meeting', 'newMeeting', 'report', 'books', 'links', 'settings'].includes(sheet.kind)
  const club = useRemote(() => (clubId && needsClub ? getClub(clubId) : Promise.resolve(null)), `sheet:${clubId ?? ''}:${needsClub ? 1 : 0}`)
  const c = club.data
  if (!sheet || !clubId) return null
  if (sheet.kind === 'report') return <ReportDialog clubId={clubId} post={sheet.post} onClose={onClose} />
  if (sheet.kind === 'reportLink') return <ReportDialog clubId={clubId} linkId={sheet.linkId} onClose={onClose} />
  if (!c) return null
  if (sheet.kind === 'invite') return <InviteDialog club={c} onClose={onClose} />
  if (sheet.kind === 'members') return <MembersDialog club={c} onClose={onClose} />
  if (sheet.kind === 'meeting') return <MeetingDialog club={c} meetingId={sheet.id} onClose={onClose} />
  if (sheet.kind === 'newMeeting') return <NewMeetingDialog club={c} onClose={onClose} onCreated={(id) => onSheet({ kind: 'meeting', id })} />
  if (sheet.kind === 'books') return <ClubBooksDialog club={c} onClose={onClose} />
  if (sheet.kind === 'links') return <ClubLinksDialog club={c} onClose={onClose} />
  if (sheet.kind === 'settings') return <ClubSettingsDialog club={c} onClose={onClose} />
  return null
}

function ErrorCard({ error, onRetry }: { error: unknown; onRetry: () => void }): ReactNode {
  const { t } = useI18n()
  return (
    <div className="card col" style={{ gap: 12 }}>
      <p className="t-body">{t(clubErrorKey(error))}</p>
      <button className="btn btn-secondary btn-sm" style={{ alignSelf: 'flex-start' }} onClick={onRetry}>
        {t('clubs.retry')}
      </button>
    </div>
  )
}

// ---------- Cartão da lista (Figma › v2/Cartão de clube) ----------

function ClubCard({ club, selected, onOpen }: { club: ClubSummary; selected: boolean; onOpen: () => void }): ReactNode {
  const { t } = useI18n()
  const waiting = club.membership === 'pending' || club.membership === 'waitlisted'
  return (
    <button className={`club-card ${selected ? 'selected' : ''}`} aria-current={selected ? 'true' : undefined} disabled={waiting} onClick={onOpen}>
      {club.book && <ClubBookCover book={club.book} width={64} />}
      <span className="col" style={{ gap: 4, minWidth: 0, flex: 1 }}>
        <span className="t-h3 ellipsis">{club.name}</span>
        {club.book && (
          <span className="t-caption c-secondary ellipsis">
            {club.stage ? t('clubs.card.bookStage', { title: club.book.title, from: club.stage.firstChapter, to: club.stage.lastChapter }) : club.book.title}
          </span>
        )}
        <span className="t-caption c-secondary">
          {waiting ? t(club.membership === 'pending' ? 'clubs.card.pending' : 'clubs.card.waitlisted') : t('clubs.people', { count: club.members })}
        </span>
        {club.nextMeetingAt && !waiting && (
          <span className="tag tag-ember" style={{ alignSelf: 'flex-start' }}>
            <Users size={14} aria-hidden />
            {shortMeetingLabel(club.nextMeetingAt, getIntlLocale())}
          </span>
        )}
      </span>
    </button>
  )
}

// ---------- Menu do clube ----------

function useClubMenu(club: ClubDetail | undefined, onSheet: (s: Sheet) => void): () => void {
  const { t } = useI18n()
  const { go, toast } = useApp()
  const dialog = useDialog()
  return useCallback(() => {
    if (!club) return
    const manager = club.me.role !== 'member'
    const owner = club.me.role === 'owner'
    const options: MenuOption[] = [
      { id: 'invite', label: t('clubs.menu.invite'), icon: UserPlus },
      { id: 'people', label: t('clubs.menu.people'), icon: Users },
      ...(manager ? [{ id: 'meeting', label: t('clubs.menu.newMeeting'), icon: CalendarPlus }] : []),
      // Livros, onde comprar e ajustes são de quem criou o clube (Figma › K25–K27).
      ...(owner
        ? [
            { id: 'books', label: t('clubs.menu.books'), icon: BookOpen },
            { id: 'links', label: t('clubs.menu.links'), icon: ShoppingBag },
            { id: 'settings', label: t('clubs.menu.settings'), icon: Settings2 }
          ]
        : []),
      club.me.role === 'owner'
        ? { id: 'close', label: t('clubs.menu.close'), icon: X, destructive: true }
        : { id: 'leave', label: t('clubs.menu.leave'), icon: DoorOpen, destructive: true }
    ]
    void dialog.options({ title: t('clubs.menu.title'), subtitle: club.name, options }).then(async (id) => {
      if (id === 'invite') onSheet({ kind: 'invite' })
      if (id === 'people') onSheet({ kind: 'members' })
      if (id === 'meeting') onSheet({ kind: 'newMeeting' })
      if (id === 'books') onSheet({ kind: 'books' })
      if (id === 'links') onSheet({ kind: 'links' })
      if (id === 'settings') onSheet({ kind: 'settings' })
      if (id === 'leave' || id === 'close') {
        const leave = id === 'leave'
        const yes = await dialog.confirm({
          kind: 'destructive',
          title: t(leave ? 'clubs.leave.title' : 'clubs.close.title'),
          message: t(leave ? 'clubs.leave.text' : 'clubs.close.text'),
          confirm: t(leave ? 'clubs.leave.confirm' : 'clubs.close.confirm'),
          cancel: t('dialog.cancel')
        })
        if (!yes) return
        try {
          await (leave ? leaveClub(club.id) : closeClub(club.id))
          clubsChanged()
          go({ name: 'clubs' })
        } catch (err) {
          toast({ message: t(clubErrorKey(err)) })
        }
      }
    })
  }, [club, dialog, go, onSheet, t, toast])
}

// ---------- Página do clube (Figma › WK1, à direita) ----------

function ClubView({ clubId, onSheet }: { clubId: string; onSheet: (s: Sheet) => void }): ReactNode {
  const { t } = useI18n()
  const { go, toast } = useApp()
  const locale = getIntlLocale()
  const club = useRemote(() => getClub(clubId), `club:${clubId}`)
  const meetings = useRemote(() => listMeetings(clubId), `meetings:${clubId}`)
  const menu = useClubMenu(club.data, onSheet)
  const c = club.data

  if (club.error && !c) return <ErrorCard error={club.error} onRetry={club.reload} />
  if (!c) return <div className="skeleton" style={{ height: 320 }} />

  const book = c.book
  const stages = book?.stages ?? []
  const current = stages.find((s) => s.current)
  const progress = c.me.progressChapter
  const next = (meetings.data ?? []).find((m: MeetingSummary) => !m.closed && Date.parse(m.endsAt) > Date.now())
  const nextStage = next?.stageId ? stages.find((s) => s.id === next.stageId) : undefined

  const setProgress = async (chapter: number | null): Promise<void> => {
    const before = c.me.progressChapter
    club.setData({ ...c, me: { ...c.me, progressChapter: chapter } })
    try {
      await updateMe(c.id, { progressChapter: chapter })
    } catch (err) {
      club.setData({ ...c, me: { ...c.me, progressChapter: before } })
      toast({ message: t(clubErrorKey(err)) })
    }
  }

  return (
    <div className="club-view">
      <header className="club-head">
        <div className="col" style={{ gap: 8, minWidth: 0, flex: 1 }}>
          <h1 className="t-h1">{c.name}</h1>
          <People people={c.people} count={c.members} />
        </div>
        <button className="icon-btn" aria-label={t('settings.section.notices')} onClick={() => go({ name: 'settings', section: 'notices' })}>
          <Bell strokeWidth={2} />
        </button>
        <button className="icon-btn" aria-label={t('clubs.menu.title')} onClick={menu}>
          <Menu strokeWidth={2} />
        </button>
      </header>
      {c.about && <p className="t-body c-secondary club-about">{c.about}</p>}
      {(c.status === 'read_only' || c.status === 'suspended') && (
        <p className="club-status t-body">{t(c.status === 'read_only' ? 'clubs.status.readOnly' : 'clubs.status.suspended')}</p>
      )}

      <div className="club-cards">
        {book && (
          <div className="card club-book">
            <ClubBookCover book={book} width={84} />
            <div className="col" style={{ gap: 6, minWidth: 0, flex: 1 }}>
              <span className="t-hand c-ember">{t('clubs.book.now')}</span>
              <span className="t-h3">{book.title}</span>
              {current && (
                <span className="t-caption c-secondary">
                  {t('clubs.book.stage', { n: current.position, total: stages.length, from: current.firstChapter, to: current.lastChapter, due: dayLabel(current.dueOn, locale) })}
                </span>
              )}
              <div
                className="progress"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={book.chapters}
                aria-valuenow={progress ?? 0}
                aria-label={t('clubs.book.progressA11y', { n: progress ?? 0, total: book.chapters })}
                style={{ width: '100%' }}
              >
                <div style={{ width: `${Math.min(100, ((progress ?? 0) / Math.max(1, book.chapters)) * 100)}%` }} />
              </div>
              <div className="row" style={{ gap: 8 }}>
                <button className="icon-btn outline sm" aria-label={t('clubs.book.less')} disabled={!progress} onClick={() => void setProgress(progress && progress > 1 ? progress - 1 : null)}>
                  <Minus strokeWidth={2} />
                </button>
                <span className="t-caption tabular" aria-live="polite" style={{ flex: 1 }}>
                  {progress ? t('clubs.book.atChapter', { n: progress }) : t('clubs.book.notStarted')}
                </span>
                <button className="icon-btn outline sm" aria-label={t('clubs.book.more')} disabled={(progress ?? 0) >= book.chapters} onClick={() => void setProgress((progress ?? 0) + 1)}>
                  <Plus strokeWidth={2} />
                </button>
              </div>
            </div>
          </div>
        )}
        {next && (
          <div className="card-forest club-meeting">
            <span className="t-h3">{meetingLabel(next.startsAt, locale)}</span>
            {nextStage && <span className="t-caption">{t('clubs.meeting.about', { from: nextStage.firstChapter, to: nextStage.lastChapter })}</span>}
            <span className="t-caption">{t('clubs.meeting.going', { count: next.going })}</span>
            <button className="btn btn-ember" onClick={() => onSheet({ kind: 'meeting', id: next.id })}>
              {next.open ? t('clubs.meeting.enter') : t('clubs.meeting.see')}
            </button>
          </div>
        )}
      </div>

      {stages.length > 0 && (
        <section className="col" style={{ gap: 12 }}>
          <h2 className="t-h2">{t('clubs.schedule')}</h2>
          {stages.map((s) => (
            <StageRow key={s.id} stage={s} state={stageState(s, stages)} due={dayLabel(s.dueOn, locale)} onClick={() => go({ name: 'clubs', clubId: c.id, stageId: s.id })} />
          ))}
        </section>
      )}

      {book && book.links.length > 0 && (
        <section className="col" style={{ gap: 8 }}>
          <h2 className="t-h3">{t('clubs.buy')}</h2>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            {book.links.map((l) => {
              // O nome vem do endereço (livraria conhecida) ou de quem criou o clube, nunca do rótulo digitado.
              const title = l.store ? t('clubs.buy.store', { store: l.store }) : c.owner ? t('clubs.buy.creator', { name: c.owner.displayName }) : t('clubs.buy.page')
              return (
                <span key={l.id} className="row" style={{ gap: 2, alignItems: 'center' }}>
                  <button
                    className="btn btn-secondary btn-sm"
                    title={l.url}
                    onClick={() => {
                      void countLinkClick(c.id, l.id).catch(() => {})
                      void window.folio.clubs.openExternal(l.url, 'link')
                    }}
                  >
                    <ExternalLink strokeWidth={2} aria-hidden />
                    {title}
                    {/* O domínio à vista: quem clica sabe onde vai cair. */}
                    <span className="t-caption c-secondary">{l.host || hostOf(l.url)}</span>
                    {l.partnership && <span className="t-caption c-secondary">· {t('clubs.buy.partner')}</span>}
                  </button>
                  {c.me.role !== 'owner' && (
                    <button className="icon-btn sm" aria-label={t('clubs.buy.report')} title={t('clubs.buy.report')} onClick={() => onSheet({ kind: 'reportLink', linkId: l.id })}>
                      <Flag strokeWidth={2} aria-hidden />
                    </button>
                  )}
                </span>
              )
            })}
          </div>
        </section>
      )}
    </div>
  )
}

// ---------- Etapa e conversa (Figma › WK2) ----------

function StageView({ clubId, stageId, onSheet }: { clubId: string; stageId: string; onSheet: (s: Sheet) => void }): ReactNode {
  const { t } = useI18n()
  const { go } = useApp()
  const locale = getIntlLocale()
  const club = useRemote(() => getClub(clubId), `club:${clubId}`)
  const menu = useClubMenu(club.data, onSheet)
  const c = club.data
  const stages = c?.book?.stages ?? []
  const stage = stages.find((s) => s.id === stageId)

  return (
    <>
      <aside className="clubs-list" aria-label={t('clubs.stage.list')}>
        <button className="back-link" onClick={() => go({ name: 'clubs', clubId })}>
          <ChevronLeft strokeWidth={2} aria-hidden />
          {t('clubs.title')}
        </button>
        {c ? (
          <>
            <h1 className="t-h2">{c.name}</h1>
            <People people={c.people} count={c.members} />
            <div className="col" style={{ gap: 12, marginTop: 8 }}>
              {stages.map((s) => (
                <StageRow
                  key={s.id}
                  stage={s}
                  state={stageState(s, stages)}
                  due={dayLabel(s.dueOn, locale)}
                  selected={s.id === stageId}
                  onClick={() => go({ name: 'clubs', clubId, stageId: s.id })}
                />
              ))}
            </div>
          </>
        ) : club.error ? (
          <ErrorCard error={club.error} onRetry={club.reload} />
        ) : (
          <div className="skeleton" style={{ height: 200 }} />
        )}
      </aside>
      <section className="talk-panel">
        {c && stage && c.book ? (
          <Conversation key={stage.id} club={c} stage={stage} onMenu={menu} onSheet={onSheet} />
        ) : (
          <div className="skeleton" style={{ flex: 1 }} />
        )}
      </section>
    </>
  )
}

function Conversation({ club, stage, onMenu, onSheet }: { club: ClubDetail; stage: Stage; onMenu: () => void; onSheet: (s: Sheet) => void }): ReactNode {
  const { t } = useI18n()
  const { go, toast } = useApp()
  const dialog = useDialog()
  const locale = getIntlLocale()
  const [reveal, setReveal] = useState(false)
  const page = useRemote(() => listPosts(club.id, stage.id, { reveal }), `posts:${club.id}:${stage.id}:${reveal ? 1 : 0}`)
  const [older, setOlder] = useState<Post[]>([])
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const listRef = useRef<HTMLDivElement>(null)
  const stickToEnd = useRef(true)

  const newest = page.data?.posts ?? []
  const posts = [...older, ...[...newest].reverse()].filter((p, i, all) => all.findIndex((x) => x.id === p.id) === i)
  const canWrite = club.status === 'active'
  const progress = club.me.progressChapter

  // Mensagem nova (ou a primeira leitura): a conversa desce até o fim.
  useLayoutEffect(() => {
    const el = listRef.current
    if (el && stickToEnd.current) el.scrollTop = el.scrollHeight
  }, [posts.length])

  const loadOlder = async (): Promise<void> => {
    const first = posts[0]
    if (!first) return
    stickToEnd.current = false
    try {
      const more = await listPosts(club.id, stage.id, { reveal, before: first.createdAt })
      setOlder([...[...more.posts].reverse(), ...older])
    } catch (err) {
      toast({ message: t(clubErrorKey(err)) })
    }
  }

  const send = async (): Promise<void> => {
    const body = text.trim()
    if (!body || sending) return
    setSending(true)
    try {
      await sendPost(club.id, stage.id, body)
      setText('')
      stickToEnd.current = true
      page.reload()
    } catch (err) {
      toast({ message: t(clubErrorKey(err)) })
    } finally {
      setSending(false)
    }
  }

  const react = async (post: Post, kind: ReactionKind): Promise<void> => {
    try {
      await toggleReaction(club.id, post.id, kind)
      stickToEnd.current = false
      page.reload()
    } catch (err) {
      toast({ message: t(clubErrorKey(err)) })
    }
  }

  const options = async (post: Post): Promise<void> => {
    if (post.hidden) return
    const name = post.author.displayName
    const id = await dialog.options({
      title: post.mine ? t('clubs.message.yours') : t('clubs.message.of', { name }),
      options: [
        { id: 'copy', label: t('clubs.message.copy'), icon: Copy },
        ...(post.mine
          ? [{ id: 'delete', label: t('clubs.message.delete'), icon: Trash2, destructive: true }]
          : [
              { id: 'block', label: t('clubs.message.block', { name }), icon: Ban },
              { id: 'report', label: t('clubs.message.report'), icon: Flag, destructive: true }
            ])
      ]
    })
    try {
      if (id === 'copy' && post.body) {
        await window.folio.clubs.copy(post.body)
        toast({ message: t('clubs.message.copied') })
      }
      if (id === 'delete') {
        await deletePost(club.id, post.id)
        setOlder(older.filter((p) => p.id !== post.id))
        page.reload()
      }
      if (id === 'block') {
        await blockPerson(post.author.publicId)
        toast({ message: t('clubs.message.blocked', { name }) })
        setOlder(older.filter((p) => p.author.publicId !== post.author.publicId))
        page.reload()
      }
      if (id === 'report') onSheet({ kind: 'report', post })
    } catch (err) {
      toast({ message: t(clubErrorKey(err)) })
    }
  }

  return (
    <>
      <header className="talk-head">
        <div className="col" style={{ minWidth: 0, flex: 1 }}>
          <h2 className="t-h2">{t('clubs.stage.chapters', { from: stage.firstChapter, to: stage.lastChapter })}</h2>
          <span className="t-caption c-secondary ellipsis">
            {club.book?.title} · {t('clubs.stage.due', { due: dayLabel(stage.dueOn, locale) })}
          </span>
        </div>
        <button className="icon-btn" aria-label={t('clubs.menu.title')} onClick={onMenu}>
          <Menu strokeWidth={2} />
        </button>
      </header>

      {page.data?.locked ? (
        <div className="talk-locked">
          <ArtHero
            art={underArt}
            title={progress ? t('clubs.locked.title', { n: progress }) : t('clubs.locked.titleStart')}
            text={t('clubs.locked.text', { to: stage.lastChapter })}
          >
            <button className="btn btn-secondary" onClick={() => go({ name: 'clubs', clubId: club.id })}>
              {t('clubs.locked.back')}
            </button>
            <button className="btn btn-primary" onClick={() => setReveal(true)}>
              {t('clubs.locked.reveal')}
            </button>
          </ArtHero>
        </div>
      ) : (
        <div
          ref={listRef}
          className="talk-list"
          aria-live="polite"
          onScroll={(e) => {
            const el = e.currentTarget
            stickToEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
          }}
        >
          {page.error && !page.data ? (
            <ErrorCard error={page.error} onRetry={page.reload} />
          ) : !page.data ? (
            <div className="skeleton" style={{ height: 160 }} />
          ) : posts.length === 0 ? (
            <ArtHero art={inviteArt} title="" text={t('clubs.stage.empty')} />
          ) : (
            <>
              {page.data.total > posts.length && (
                <button className="btn btn-text btn-sm" style={{ alignSelf: 'center' }} onClick={() => void loadOlder()}>
                  ···
                </button>
              )}
              {posts.map((p) => (
                <MessageBubble key={p.id} post={p} time={timeLabel(p.createdAt, locale)} onReact={(k) => void react(p, k)} onOptions={(x) => void options(x)} />
              ))}
            </>
          )}
        </div>
      )}

      {canWrite && !page.data?.locked && (
        <form
          className="talk-composer"
          onSubmit={(e) => {
            e.preventDefault()
            void send()
          }}
        >
          <textarea
            className="talk-input"
            rows={1}
            value={text}
            maxLength={2000}
            placeholder={t('clubs.stage.write')}
            aria-label={t('clubs.stage.write')}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              // Enter envia; Shift+Enter quebra a linha.
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                void send()
              }
            }}
          />
          <button className="talk-send" type="submit" aria-label={t('clubs.stage.send')} disabled={!text.trim() || sending}>
            <ArrowRight strokeWidth={2.5} />
          </button>
        </form>
      )}
    </>
  )
}
