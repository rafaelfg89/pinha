import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { ArrowDown, ArrowRight, ArrowUp, Bell, CalendarClock, Check, ChevronLeft, ChevronRight, Copy, ExternalLink, Globe, KeyRound, Lock, Minus, Plus, Search, ShoppingBag, Trash2, UserCheck, UserMinus, UserRound, X } from 'lucide-react'
import { coverUrl, type BookMatch } from '@shared/bookLookup'
import { storeOf } from '@shared/bookStores'
import {
  AVATAR_COUNT,
  JOIN_POLICIES,
  LINK_REPORT_REASONS,
  MAX_LINKS,
  MAX_UPCOMING,
  REPORT_REASONS,
  hostOf,
  inviteCode,
  inviteLink,
  safeExternalUrl,
  splitSchedule,
  type ClubDetail,
  type Meeting,
  type MeetingReminders,
  type JoinPolicy,
  type Membership,
  type NewClub,
  type NewLink,
  type PickedBook,
  type Post,
  type Profile,
  type LinkReportReason,
  type ReportReason
} from '@shared/clubs'
import { Modal, useDialog } from './Dialog'
import { BookSearch } from './BookSearch'
import { ArtHero, ClubAvatar, ClubBookCover, People, avatarUrl } from './clubs'
import { getIntlLocale, useI18n } from '../i18n'
import { useApp } from '../app-context'
import {
  acceptInvite,
  approveMember,
  blockPerson,
  clubErrorKey,
  clubsChanged,
  closeRoom,
  createClub,
  createInvite,
  createMeeting,
  dayLabel,
  declineMember,
  discoverClubs,
  getMeeting,
  getProfile,
  joinListedClub,
  listInvites,
  listMembers,
  meetingLabel,
  openRoom,
  previewInvite,
  publicClub,
  removeMember,
  reportLink,
  reportPost,
  revokeInvite,
  rsvp,
  saveProfile,
  setBookLinks,
  setUpcomingBooks,
  startNextBook,
  updateClubSettings,
  useRemote,
  ClubError
} from '../lib/clubs'
import inviteArt from '../assets/illustrations/reader-opens-invite.webp'
import bellArt from '../assets/illustrations/reader-and-bell.webp'
import meetingArt from '../assets/illustrations/reader-waves-meeting.webp'

// Janelas dos clubes no Windows. Seguem as telas do celular (K06–K30) dentro da
// moldura de diálogo do app: véu de tinta, foco preso, Esc fecha.

function Frame({ title, sub, onClose, wide, children, footer }: { title: string; sub?: string; onClose: () => void; wide?: boolean; children: ReactNode; footer?: ReactNode }): ReactNode {
  const { t } = useI18n()
  const titleId = useId()
  return (
    <Modal className={`club-dialog ${wide ? 'wide' : ''}`} labelledBy={titleId} onClose={onClose}>
      <div className="club-dialog-head">
        <div className="dialog-texts">
          {sub && <span className="t-hand c-ember">{sub}</span>}
          <h2 id={titleId} className="t-h2">
            {title}
          </h2>
        </div>
        <button className="icon-btn" aria-label={t('clubs.dialog.close')} onClick={onClose}>
          <X strokeWidth={2} />
        </button>
      </div>
      <div className="club-dialog-body">{children}</div>
      {footer && <div className="dialog-actions">{footer}</div>}
    </Modal>
  )
}

function ErrorLine({ error }: { error: unknown }): ReactNode {
  const { t } = useI18n()
  if (!error) return null
  return (
    <p className="t-caption field-error" role="alert">
      {t(clubErrorKey(error))}
    </p>
  )
}

// ---------- Perfil e combinados (K14, K15) ----------

export function ProfileDialog({ initial, onClose, onSaved }: { initial: Profile | null; onClose: () => void; onSaved: (p: Profile) => void }): ReactNode {
  const { t } = useI18n()
  const [step, setStep] = useState<1 | 2>(1)
  const [name, setName] = useState(initial?.displayName ?? '')
  const [avatar, setAvatar] = useState(initial?.avatar ?? 1)
  const [adult, setAdult] = useState(!!initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const trimmed = name.trim()
  const nameOk = trimmed.length >= 2 && trimmed.length <= 30 && !/https?:|www\./i.test(trimmed)
  const [touched, setTouched] = useState(false)

  const save = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      onSaved(await saveProfile(trimmed, avatar))
    } catch (err) {
      setError(err)
      setBusy(false)
    }
  }

  if (step === 1) {
    return (
      <Frame
        title={t('clubs.profile.title')}
        onClose={onClose}
        footer={
          <button
            className="btn btn-primary btn-wide"
            onClick={() => {
              setTouched(true)
              if (nameOk) setStep(2)
            }}
          >
            {t('clubs.continue')}
          </button>
        }
      >
        <p className="t-body c-secondary">{t('clubs.profile.text')}</p>
        <label className="form-field">
          <span className="t-label">{t('clubs.profile.name')}</span>
          <input
            className={`text-input ${touched && !nameOk ? 'invalid' : ''}`}
            value={name}
            maxLength={30}
            placeholder={t('clubs.profile.namePlaceholder')}
            onChange={(e) => setName(e.target.value)}
            onBlur={() => setTouched(true)}
            autoFocus
          />
          {touched && !nameOk && <span className="t-caption field-error">{t('clubs.profile.nameError')}</span>}
        </label>
        <fieldset className="form-field">
          <legend className="t-label">{t('clubs.profile.avatar')}</legend>
          <div className="avatar-picker" role="radiogroup">
            {Array.from({ length: AVATAR_COUNT }, (_, i) => i + 1).map((n) => (
              <button
                key={n}
                role="radio"
                aria-checked={avatar === n}
                aria-label={t('clubs.profile.avatarN', { n })}
                className={avatar === n ? 'on' : ''}
                onClick={() => setAvatar(n)}
              >
                <img src={avatarUrl(n)} alt="" width={60} height={60} draggable={false} />
              </button>
            ))}
          </div>
        </fieldset>
      </Frame>
    )
  }

  const rules = ['spoilers', 'respect', 'links', 'report'] as const
  return (
    <Frame
      title={t('clubs.rules.title')}
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-secondary" onClick={() => setStep(1)}>
            <ChevronLeft strokeWidth={2} aria-hidden />
            {t('clubs.back')}
          </button>
          <button className="btn btn-primary btn-wide" disabled={!adult || busy} onClick={() => void save()}>
            {t('clubs.rules.accept')}
          </button>
        </>
      }
    >
      <ol className="club-rules">
        {rules.map((r) => (
          <li key={r}>
            <span className="t-body-strong">{t(`clubs.rules.${r}.title`)}</span>
            <span className="t-body c-secondary">{t(`clubs.rules.${r}.text`)}</span>
          </li>
        ))}
      </ol>
      <label className="check-row">
        <input type="checkbox" checked={adult} onChange={(e) => setAdult(e.target.checked)} />
        <span className="t-body">{t('clubs.rules.adult')}</span>
      </label>
      <ErrorLine error={error} />
    </Frame>
  )
}

// ---------- Convite recebido (K06) ----------

export function JoinDialog({
  code: initialCode,
  onClose,
  onJoined,
  needProfile
}: {
  code?: string
  onClose: () => void
  onJoined: (clubId: string) => void
  /** O servidor pediu o perfil: abre o perfil e tenta de novo depois. */
  needProfile: (retry: () => void) => void
}): ReactNode {
  const { t } = useI18n()
  const [text, setText] = useState('')
  const [code, setCode] = useState(initialCode ?? null)
  const [bad, setBad] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [result, setResult] = useState<Exclude<Membership, 'active' | 'removed'> | null>(null)
  const preview = useRemote(() => (code ? previewInvite(code) : Promise.resolve(null)), `invite:${code ?? ''}`)

  const accept = async (): Promise<void> => {
    if (!code) return
    setBusy(true)
    setError(null)
    try {
      const r = await acceptInvite(code)
      clubsChanged()
      if (r.membership === 'pending' || r.membership === 'waitlisted') setResult(r.membership)
      else onJoined(r.clubId)
    } catch (err) {
      if (err instanceof ClubError && err.code === 'PROFILE_REQUIRED') needProfile(() => void accept())
      else setError(err)
    } finally {
      setBusy(false)
    }
  }

  if (!code) {
    return (
      <Frame
        title={t('clubs.join.title')}
        onClose={onClose}
        footer={
          <button
            className="btn btn-primary btn-wide"
            onClick={() => {
              const c = inviteCode(text)
              setBad(!c)
              if (c) setCode(c)
            }}
          >
            {t('clubs.continue')}
          </button>
        }
      >
        <p className="t-body c-secondary">{t('clubs.join.text')}</p>
        <label className="form-field">
          <span className="t-label">{t('clubs.join.code')}</span>
          <input className={`text-input ${bad ? 'invalid' : ''}`} value={text} onChange={(e) => setText(e.target.value)} autoFocus />
          {bad && <span className="t-caption field-error">{t('clubs.join.error')}</span>}
        </label>
      </Frame>
    )
  }

  if (result) {
    return (
      <Frame title={t(result === 'pending' ? 'clubs.invite.pendingTitle' : 'clubs.invite.waitlistTitle')} onClose={onClose} footer={<button className="btn btn-primary btn-wide" onClick={onClose}>{t('clubs.invite.toClubs')}</button>}>
        <ArtHero art={inviteArt} title="" text={t(result === 'pending' ? 'clubs.invite.pendingText' : 'clubs.invite.waitlistText')} />
      </Frame>
    )
  }

  const p = preview.data
  return (
    <Frame
      title={t('clubs.invite.title')}
      onClose={onClose}
      footer={
        p && (
          <button className="btn btn-primary btn-wide" disabled={busy} onClick={() => void accept()}>
            {t('clubs.invite.join')}
          </button>
        )
      }
    >
      {preview.error ? (
        <ErrorLine error={preview.error} />
      ) : !p ? (
        <div className="skeleton" style={{ height: 160 }} />
      ) : (
        <div className="invite-card">
          {p.book && <ClubBookCover book={p.book} width={96} />}
          <div className="col" style={{ gap: 6, minWidth: 0 }}>
            <h3 className="t-h3">{p.name}</h3>
            {p.book && <span className="t-label c-secondary">{p.book.title}</span>}
            {p.owner && (
              <span className="row" style={{ gap: 8 }}>
                <ClubAvatar avatar={p.owner.avatar} size={28} />
                <span className="t-caption">{t('clubs.invite.from', { name: p.owner.displayName })}</span>
              </span>
            )}
            <span className="t-caption c-secondary">
              {t('clubs.people', { count: p.members })}
              {p.joinPolicy === 'approval' ? ` · ${t('clubs.invite.approval')}` : ''}
            </span>
            {p.about && <p className="t-body c-secondary">{p.about}</p>}
          </div>
        </div>
      )}
      <ErrorLine error={error} />
    </Frame>
  )
}

// ---------- Convidar (menu do clube) ----------

export function InviteDialog({ club, onClose }: { club: ClubDetail; onClose: () => void }): ReactNode {
  const { t } = useI18n()
  const { toast } = useApp()
  const invite = useRemote(() => createInvite(club.id), `newInvite:${club.id}`)
  // Depois do convite novo: a lista inclui ele, e um código que vazou dá para revogar daqui.
  const active = useRemote(() => (invite.data ? listInvites(club.id) : Promise.resolve([])), `invites:${club.id}:${invite.data?.code ?? ''}`)
  const revoke = async (inviteId: string): Promise<void> => {
    try {
      await revokeInvite(club.id, inviteId)
      toast({ message: t('clubs.invite.revoked') })
      active.reload()
    } catch (err) {
      toast({ message: t(clubErrorKey(err)) })
    }
  }
  const code = invite.data?.code
  const message = code ? t('clubs.invite.share', { club: club.name, link: inviteLink(code), code }) : ''
  return (
    <Frame
      title={t('clubs.invite.shareTitle', { club: club.name })}
      onClose={onClose}
      footer={
        <button
          className="btn btn-primary btn-wide"
          disabled={!code}
          onClick={() => {
            void window.folio.clubs.copy(message).then(() => toast({ message: t('clubs.invite.copied') }))
          }}
        >
          <Copy strokeWidth={2} aria-hidden />
          {t('clubs.invite.copy')}
        </button>
      }
    >
      <p className="t-body c-secondary">{t('clubs.invite.shareText')}</p>
      {invite.error ? (
        <ErrorLine error={invite.error} />
      ) : (
        <div className="invite-code">
          <span className="t-caption c-secondary">{t('clubs.invite.codeLabel')}</span>
          <span className="t-h2 tabular" style={{ userSelect: 'all' }}>
            {code ?? '············'}
          </span>
        </div>
      )}
      {(active.data?.length ?? 0) > 0 && (
        <section className="col" style={{ gap: 4 }}>
          <h3 className="t-label c-secondary">{t('clubs.invite.active')}</h3>
          {active.data!.map((i) => {
            const until = dayLabel(i.expiresAt, getIntlLocale())
            return (
              <div key={i.id} className="member-row">
                <span className="t-body" style={{ flex: 1 }}>
                  {t('clubs.invite.activeItem', { uses: i.uses, max: i.maxUses, until })}
                </span>
                <button className="btn btn-secondary btn-sm" aria-label={t('clubs.invite.revokeA11y', { until })} onClick={() => void revoke(i.id)}>
                  {t('clubs.invite.revoke')}
                </button>
              </div>
            )
          })}
        </section>
      )}
    </Frame>
  )
}

// ---------- Pedaços que o criar clube e as janelas de quem cuida dividem ----------

const pickedFrom = (m: BookMatch): PickedBook => ({ title: m.title, author: m.author, isbn: m.isbn, coverUrl: m.coverId ? coverUrl(m.coverId, 'M') : null })

/** Um livro numa linha: capa pequena, título e autor, e as ações à direita. */
function BookLine({ book, detail, children }: { book: { title: string; author: string | null; coverUrl: string | null }; detail?: string; children?: ReactNode }): ReactNode {
  return (
    <div className="book-line">
      <ClubBookCover book={book} width={44} />
      <span className="col" style={{ flex: 1, minWidth: 0 }}>
        <span className="t-body-strong ellipsis">{book.title}</span>
        {(detail ?? book.author) && <span className="t-caption c-secondary ellipsis">{detail ?? book.author}</span>}
      </span>
      {children}
    </div>
  )
}

/** A fila dos próximos livros: subir, descer, tirar e adicionar pela busca de livros. */
function BookQueue({ books, onChange, busy }: { books: PickedBook[]; onChange: (next: PickedBook[]) => void; busy?: boolean }): ReactNode {
  const { t } = useI18n()
  const [adding, setAdding] = useState(false)
  const move = (i: number, by: number): void => {
    const next = [...books]
    const [b] = next.splice(i, 1)
    next.splice(i + by, 0, b)
    onChange(next)
  }
  return (
    <div className="col" style={{ gap: 8 }}>
      {books.map((b, i) => (
        <BookLine key={`${b.title}-${i}`} book={b}>
          <button className="icon-btn sm" aria-label={t('clubs.new.up', { title: b.title })} disabled={busy || i === 0} onClick={() => move(i, -1)}>
            <ArrowUp strokeWidth={2} />
          </button>
          <button className="icon-btn sm" aria-label={t('clubs.new.down', { title: b.title })} disabled={busy || i === books.length - 1} onClick={() => move(i, 1)}>
            <ArrowDown strokeWidth={2} />
          </button>
          <button className="icon-btn sm" aria-label={t('clubs.new.remove', { title: b.title })} disabled={busy} onClick={() => onChange(books.filter((_, j) => j !== i))}>
            <Trash2 strokeWidth={2} />
          </button>
        </BookLine>
      ))}
      {adding ? (
        <BookSearch
          onPick={(m) => {
            onChange([...books, pickedFrom(m)])
            setAdding(false)
          }}
        />
      ) : (
        books.length < MAX_UPCOMING && (
          <button className="btn btn-text btn-sm add-row" disabled={busy} onClick={() => setAdding(true)}>
            <Plus strokeWidth={2} aria-hidden />
            {t('clubs.new.addNext')}
          </button>
        )
      )}
    </div>
  )
}

/** O ritmo: quantas etapas e de quanto em quanto tempo, com a prévia das datas. */
function ScheduleEditor({
  chapters,
  stages,
  count,
  every,
  onCount,
  onEvery
}: {
  chapters: number
  stages: NewClub['stages']
  count: number
  every: 7 | 14
  onCount: (n: number) => void
  onEvery: (d: 7 | 14) => void
}): ReactNode {
  const { t } = useI18n()
  const maxStages = Math.min(30, chapters || 30)
  return (
    <>
      <p className="t-body c-secondary">{t('clubs.new.scheduleText', { count: chapters })}</p>
      <div className="row" style={{ gap: 16, flexWrap: 'wrap' }}>
        <div className="stepper">
          <button className="icon-btn outline sm" aria-label={t('clubs.new.fewer')} disabled={count <= 1} onClick={() => onCount(count - 1)}>
            <Minus strokeWidth={2} />
          </button>
          <span className="t-body-strong tabular" aria-live="polite">
            {t('clubs.new.stages', { count })}
          </span>
          <button className="icon-btn outline sm" aria-label={t('clubs.new.more')} disabled={count >= maxStages} onClick={() => onCount(count + 1)}>
            <Plus strokeWidth={2} />
          </button>
        </div>
        <div className="segmented" role="radiogroup">
          {([7, 14] as const).map((d) => (
            <button key={d} role="radio" aria-checked={every === d} className={every === d ? 'on' : ''} onClick={() => onEvery(d)}>
              {t(`clubs.new.every${d}`)}
            </button>
          ))}
        </div>
      </div>
      <ol className="schedule-preview">
        {stages.map((s, i) => (
          <li key={i}>
            <span className="stage-badge" aria-hidden>
              {i + 1}
            </span>
            <span className="t-body-strong">{t('clubs.stage.chapters', { from: s.firstChapter, to: s.lastChapter })}</span>
            <span className="t-caption c-secondary">{t('clubs.stage.due', { due: dayLabel(s.dueOn, getIntlLocale()) })}</span>
          </li>
        ))}
      </ol>
    </>
  )
}

const ACCESS_ICON: Record<JoinPolicy, typeof Globe> = { open: Globe, invite: KeyRound, approval: UserCheck }

/** Quem participa (Figma › v2/Opção de acesso): aberto, por convite ou com aprovação. */
function AccessChoice({ value, onChange }: { value: JoinPolicy; onChange: (p: JoinPolicy) => void }): ReactNode {
  const { t } = useI18n()
  return (
    <div className="choice-list" role="radiogroup" aria-label={t('clubs.settings.access')}>
      {JOIN_POLICIES.map((p) => {
        const Icon = ACCESS_ICON[p]
        return (
          <button key={p} role="radio" aria-checked={value === p} className={`choice-card ${value === p ? 'on' : ''}`} onClick={() => onChange(p)}>
            <Icon strokeWidth={2} aria-hidden />
            <span className="col" style={{ flex: 1, minWidth: 0 }}>
              <span className="t-body-strong">{t(`clubs.access.${p}`)}</span>
              <span className="t-caption c-secondary">{t(`clubs.access.${p}Text`)}</span>
            </span>
            <span className="choice-dot" aria-hidden />
          </button>
        )
      })}
    </div>
  )
}

/** Uma escolha liga/desliga com a explicação ao lado (Figma › v2/Linha com interruptor). */
function SwitchRow({ title, text, checked, onChange, children }: { title: string; text: string; checked: boolean; onChange: (v: boolean) => void; children?: ReactNode }): ReactNode {
  return (
    <div className="switch-card">
      <span className="set-text">
        <span className="t-body-strong">{title}</span>
        <span className="t-caption c-secondary">{text}</span>
        {children}
      </span>
      <button className="switch" role="switch" aria-checked={checked} aria-label={title} onClick={() => onChange(!checked)}>
        <span />
      </button>
    </div>
  )
}

/** O nome que o botão de compra vai ter: o da livraria, ou o de quem criou o clube. */
function linkTitle(t: (key: string, vars?: Record<string, string | number>) => string, url: string, ownerName: string | null): string {
  const store = storeOf(url)
  if (store) return t('clubs.buy.store', { store })
  return ownerName ? t('clubs.buy.creator', { name: ownerName }) : t('clubs.buy.page')
}

/** Onde comprar (Figma › WK5): até três lugares, com a prévia do botão que quem participa vai ver. */
function LinksEditor({ links, onChange, ownerName }: { links: NewLink[]; onChange: (next: NewLink[]) => void; ownerName: string | null }): ReactNode {
  const { t } = useI18n()
  const [url, setUrl] = useState('')
  const [partnership, setPartnership] = useState(false)
  const [bad, setBad] = useState(false)
  const add = (): void => {
    const href = safeExternalUrl(url.trim())
    setBad(!href)
    if (!href || links.length >= MAX_LINKS) return
    onChange([...links, { url: href, partnership }])
    setUrl('')
    setPartnership(false)
  }
  return (
    <div className="col" style={{ gap: 12 }}>
      {links.length === 0 && <p className="t-caption c-secondary">{t('clubs.links.none')}</p>}
      {links.map((l, i) => {
        const title = linkTitle(t, l.url, ownerName)
        return (
          <div key={`${l.url}-${i}`} className="link-line">
            {storeOf(l.url) ? <ShoppingBag strokeWidth={2} aria-hidden /> : <UserRound strokeWidth={2} aria-hidden />}
            <span className="col" style={{ flex: 1, minWidth: 0 }}>
              <span className="t-body-strong ellipsis">{title}</span>
              <span className="t-caption c-secondary ellipsis">
                {hostOf(l.url)}
                {l.partnership ? ` · ${t('clubs.buy.partner')}` : ''}
              </span>
            </span>
            <button className="icon-btn sm" aria-label={t('clubs.links.remove', { title })} onClick={() => onChange(links.filter((_, j) => j !== i))}>
              <Trash2 strokeWidth={2} />
            </button>
          </div>
        )
      })}
      {links.length < MAX_LINKS ? (
        <>
          <label className="form-field">
            <span className="t-label">{t('clubs.links.address')}</span>
            <input
              className={`text-input ${bad ? 'invalid' : ''}`}
              value={url}
              placeholder="https://"
              inputMode="url"
              onChange={(e) => {
                setUrl(e.target.value)
                setBad(false)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') add()
              }}
            />
            <span className={`t-caption ${bad ? 'field-error' : 'c-secondary'}`}>{bad ? t('clubs.links.addressError') : t('clubs.links.addressHelp')}</span>
          </label>
          <SwitchRow title={t('clubs.links.partner')} text={t('clubs.links.partnerText')} checked={partnership} onChange={setPartnership} />
          <button className="btn btn-text btn-sm add-row" disabled={!url.trim()} onClick={add}>
            <Plus strokeWidth={2} aria-hidden />
            {t('clubs.links.add')}
          </button>
        </>
      ) : (
        <p className="t-caption c-secondary">{t('clubs.links.full')}</p>
      )}
    </div>
  )
}

// ---------- Criar clube em 5 passos (Figma › K20–K24, WK3) ----------

export function NewClubDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (clubId: string) => void }): ReactNode {
  const { t } = useI18n()
  const profile = useRemote(getProfile, 'profile:new-club')
  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5>(1)
  const [name, setName] = useState('')
  const [about, setAbout] = useState('')
  const [book, setBook] = useState<PickedBook | null>(null)
  const [chapters, setChapters] = useState('')
  const [upcoming, setUpcoming] = useState<PickedBook[]>([])
  const [count, setCount] = useState(4)
  const [every, setEvery] = useState<7 | 14>(7)
  const [policy, setPolicy] = useState<JoinPolicy>('invite')
  const [listed, setListed] = useState(false)
  const [rules, setRules] = useState(false)
  const [links, setLinks] = useState<NewLink[]>([])
  const [touched, setTouched] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const searchRef = useRef<HTMLInputElement>(null)

  const nameOk = name.trim().length >= 3 && name.trim().length <= 60
  const n = Number(chapters)
  const chaptersOk = Number.isInteger(n) && n >= 1 && n <= 500
  const stages = useMemo(() => (chaptersOk ? splitSchedule(n, count, new Date(), every) : []), [chaptersOk, n, count, every])

  const create = async (withLinks: boolean): Promise<void> => {
    if (!book) return
    setBusy(true)
    setError(null)
    try {
      const r = await createClub({
        name: name.trim(),
        about: about.trim() || null,
        joinPolicy: policy,
        listed,
        book: { ...book, chapters: n },
        stages,
        upcoming,
        links: withLinks ? links : []
      })
      clubsChanged()
      onCreated(r.clubId)
    } catch (err) {
      setError(err)
      setBusy(false)
    }
  }

  // Cada passo só avança com o que ele pede; o aviso aparece depois da primeira tentativa.
  const ready = step === 1 ? nameOk : step === 2 ? !!book && chaptersOk : step === 4 ? rules : true
  const next = (): void => {
    setTouched(true)
    if (!ready) return
    setTouched(false)
    if (step === 2) setCount(Math.min(count, n))
    setStep((step + 1) as typeof step)
  }
  const back = step > 1 && (
    <button className="btn btn-secondary" disabled={busy} onClick={() => setStep((step - 1) as typeof step)}>
      <ChevronLeft strokeWidth={2} aria-hidden />
      {t('clubs.back')}
    </button>
  )
  const titles = { 1: 'clubs.new.title', 2: 'clubs.new.booksTitle', 3: 'clubs.new.scheduleTitle', 4: 'clubs.new.accessTitle', 5: 'clubs.new.linksTitle' } as const

  return (
    <Frame
      wide
      title={t(titles[step])}
      sub={t('clubs.new.step', { n: step })}
      onClose={onClose}
      footer={
        step < 5 ? (
          <>
            {back}
            <button className="btn btn-primary btn-wide" onClick={next}>
              {t('clubs.continue')}
            </button>
          </>
        ) : (
          <>
            {back}
            <button className="btn btn-text" disabled={busy} onClick={() => void create(false)}>
              {t('clubs.new.skip')}
            </button>
            <button className="btn btn-ember btn-wide" disabled={busy} onClick={() => void create(true)}>
              {t('clubs.new.create')}
            </button>
          </>
        )
      }
    >
      {step === 1 && (
        <>
          <label className="form-field">
            <span className="t-label">{t('clubs.new.name')}</span>
            <input className={`text-input ${touched && !nameOk ? 'invalid' : ''}`} value={name} maxLength={60} placeholder={t('clubs.new.namePlaceholder')} onChange={(e) => setName(e.target.value)} autoFocus />
            {touched && !nameOk && <span className="t-caption field-error">{t('clubs.new.nameError')}</span>}
          </label>
          <label className="form-field">
            <span className="t-label">{t('clubs.new.about')}</span>
            <textarea className="text-input note-input" style={{ minHeight: 80 }} value={about} maxLength={280} placeholder={t('clubs.new.aboutPlaceholder')} onChange={(e) => setAbout(e.target.value)} />
          </label>
        </>
      )}
      {step === 2 && (
        <>
          <div className="form-field">
            <span className="t-label">{t('clubs.new.now')}</span>
            {book ? (
              <BookLine book={book}>
                <button className="btn btn-secondary btn-sm" onClick={() => setBook(null)}>
                  {t('clubs.new.change')}
                </button>
              </BookLine>
            ) : (
              <>
                <BookSearch inputRef={searchRef} onPick={(m) => setBook(pickedFrom(m))} />
                {touched && <span className="t-caption field-error">{t('clubs.new.bookError')}</span>}
              </>
            )}
          </div>
          <label className="form-field">
            <span className="t-label">{t('clubs.new.chapters')}</span>
            <input
              className={`text-input ${touched && !chaptersOk ? 'invalid' : ''}`}
              style={{ width: 140 }}
              inputMode="numeric"
              value={chapters}
              onChange={(e) => setChapters(e.target.value.replace(/\D/g, '').slice(0, 3))}
            />
            <span className={`t-caption ${touched && !chaptersOk ? 'field-error' : 'c-secondary'}`}>{touched && !chaptersOk ? t('clubs.new.chaptersError') : t('clubs.new.chaptersNote')}</span>
          </label>
          <section className="form-field">
            <span className="t-label">{t('clubs.new.next')}</span>
            <span className="t-caption c-secondary">{t('clubs.new.nextNote')}</span>
            <BookQueue books={upcoming} onChange={setUpcoming} />
          </section>
        </>
      )}
      {step === 3 && <ScheduleEditor chapters={n} stages={stages} count={count} every={every} onCount={setCount} onEvery={setEvery} />}
      {step === 4 && (
        <>
          <AccessChoice value={policy} onChange={setPolicy} />
          <SwitchRow title={t('clubs.access.listed')} text={t('clubs.access.listedText')} checked={listed} onChange={setListed} />
          <label className="check-row">
            <input type="checkbox" checked={rules} onChange={(e) => setRules(e.target.checked)} />
            <span className="t-body">{t('clubs.new.rulesAccept')}</span>
          </label>
          {touched && !rules && <span className="t-caption field-error">{t('clubs.new.rulesError')}</span>}
        </>
      )}
      {step === 5 && (
        <>
          <p className="t-body c-secondary">{t('clubs.links.text')}</p>
          <LinksEditor links={links} onChange={setLinks} ownerName={profile.data?.displayName ?? null} />
        </>
      )}
      <ErrorLine error={error} />
    </Frame>
  )
}

// ---------- Livros do clube (Figma › K25) ----------

export function ClubBooksDialog({ club, onClose }: { club: ClubDetail; onClose: () => void }): ReactNode {
  const { t } = useI18n()
  const { toast } = useApp()
  const [queue, setQueue] = useState<PickedBook[]>(club.upcoming.map((b) => ({ title: b.title, author: b.author, isbn: null, coverUrl: b.coverUrl })))
  const [starting, setStarting] = useState(false)
  const [chapters, setChapters] = useState('')
  const [count, setCount] = useState(4)
  const [every, setEvery] = useState<7 | 14>(7)
  const [touched, setTouched] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const n = Number(chapters)
  const chaptersOk = Number.isInteger(n) && n >= 1 && n <= 500
  const stages = useMemo(() => (chaptersOk ? splitSchedule(n, Math.min(count, n), new Date(), every) : []), [chaptersOk, n, count, every])

  // A fila é gravada a cada mudança: subir, descer, tirar ou pôr um livro.
  const saveQueue = async (next: PickedBook[]): Promise<void> => {
    const before = queue
    setQueue(next)
    setBusy(true)
    setError(null)
    try {
      await setUpcomingBooks(club.id, next)
      clubsChanged()
    } catch (err) {
      setQueue(before)
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  const start = async (): Promise<void> => {
    setTouched(true)
    if (!chaptersOk) return
    setBusy(true)
    setError(null)
    try {
      await startNextBook(club.id, n, stages)
      clubsChanged()
      toast({ message: t('clubs.books.started', { title: queue[0]?.title ?? '' }) })
      onClose()
    } catch (err) {
      setError(err)
      setBusy(false)
    }
  }

  if (starting && queue[0]) {
    return (
      <Frame
        wide
        title={t('clubs.books.startTitle', { title: queue[0].title })}
        onClose={onClose}
        footer={
          <>
            <button className="btn btn-secondary" disabled={busy} onClick={() => setStarting(false)}>
              <ChevronLeft strokeWidth={2} aria-hidden />
              {t('clubs.back')}
            </button>
            <button className="btn btn-primary btn-wide" disabled={busy} onClick={() => void start()}>
              {t('clubs.books.start')}
            </button>
          </>
        }
      >
        <p className="t-body c-secondary">{t('clubs.books.startText')}</p>
        <label className="form-field">
          <span className="t-label">{t('clubs.new.chapters')}</span>
          <input
            className={`text-input ${touched && !chaptersOk ? 'invalid' : ''}`}
            style={{ width: 140 }}
            inputMode="numeric"
            value={chapters}
            autoFocus
            onChange={(e) => setChapters(e.target.value.replace(/\D/g, '').slice(0, 3))}
          />
          <span className={`t-caption ${touched && !chaptersOk ? 'field-error' : 'c-secondary'}`}>{touched && !chaptersOk ? t('clubs.new.chaptersError') : t('clubs.new.chaptersNote')}</span>
        </label>
        {chaptersOk && <ScheduleEditor chapters={n} stages={stages} count={Math.min(count, n)} every={every} onCount={setCount} onEvery={setEvery} />}
        <ErrorLine error={error} />
      </Frame>
    )
  }

  return (
    <Frame
      title={t('clubs.books.title')}
      onClose={onClose}
      footer={
        <button className="btn btn-secondary btn-wide" disabled={busy || queue.length === 0} onClick={() => setStarting(true)}>
          {t('clubs.books.start')}
          <ArrowRight strokeWidth={2} aria-hidden />
        </button>
      }
    >
      {club.book && (
        <section className="col" style={{ gap: 8 }}>
          <h3 className="t-label c-secondary">{t('clubs.books.now')}</h3>
          <BookLine book={club.book} />
        </section>
      )}
      <section className="col" style={{ gap: 8 }}>
        <h3 className="t-label c-secondary">{t('clubs.books.next')}</h3>
        {queue.length === 0 && <p className="t-caption c-secondary">{t('clubs.books.emptyNext')}</p>}
        <BookQueue books={queue} busy={busy} onChange={(next) => void saveQueue(next)} />
      </section>
      {club.shelf.length > 0 && (
        <section className="col" style={{ gap: 8 }}>
          <h3 className="t-label c-secondary">{t('clubs.books.shelf')}</h3>
          {club.shelf.map((b) => (
            <BookLine key={b.id} book={b} />
          ))}
        </section>
      )}
      <ErrorLine error={error} />
    </Frame>
  )
}

// ---------- Onde comprar (Figma › K26, WK5) ----------

export function ClubLinksDialog({ club, onClose }: { club: ClubDetail; onClose: () => void }): ReactNode {
  const { t } = useI18n()
  const { toast } = useApp()
  const [links, setLinks] = useState<NewLink[]>((club.book?.links ?? []).map((l) => ({ url: l.url, partnership: l.partnership })))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const save = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      const r = await setBookLinks(club.id, links)
      clubsChanged()
      toast({ message: t(r.affiliateWarning ? 'clubs.links.affiliate' : 'clubs.links.saved') })
      onClose()
    } catch (err) {
      setError(err)
      setBusy(false)
    }
  }
  return (
    <Frame
      title={t('clubs.links.title')}
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-text" onClick={onClose}>
            {t('dialog.cancel')}
          </button>
          <button className="btn btn-primary btn-wide" disabled={busy} onClick={() => void save()}>
            {t('clubs.save')}
          </button>
        </>
      }
    >
      <p className="t-body c-secondary">{club.book ? t('clubs.links.textFor', { title: club.book.title }) : t('clubs.links.text')}</p>
      <LinksEditor links={links} onChange={setLinks} ownerName={club.owner?.displayName ?? null} />
      <ErrorLine error={error} />
    </Frame>
  )
}

// ---------- Ajustes do clube (Figma › K27) ----------

export function ClubSettingsDialog({ club, onClose }: { club: ClubDetail; onClose: () => void }): ReactNode {
  const { t } = useI18n()
  const { toast } = useApp()
  const wasListed = club.listing === 'pending' || club.listing === 'listed'
  const [name, setName] = useState(club.name)
  const [about, setAbout] = useState(club.about ?? '')
  const [policy, setPolicy] = useState<JoinPolicy>(club.joinPolicy)
  const [listed, setListed] = useState(wasListed)
  const [touched, setTouched] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const nameOk = name.trim().length >= 3 && name.trim().length <= 60
  // A situação na busca só faz sentido para o que está guardado; mudou o interruptor, ela espera o salvar.
  const status = listed === wasListed && club.listing !== 'hidden' ? club.listing : null

  const save = async (): Promise<void> => {
    setTouched(true)
    if (!nameOk) return
    setBusy(true)
    setError(null)
    const patch: { name?: string; about?: string | null; joinPolicy?: JoinPolicy; listed?: boolean } = {}
    if (name.trim() !== club.name) patch.name = name.trim()
    if ((about.trim() || null) !== club.about) patch.about = about.trim() || null
    if (policy !== club.joinPolicy) patch.joinPolicy = policy
    if (listed !== wasListed) patch.listed = listed
    try {
      if (Object.keys(patch).length) await updateClubSettings(club.id, patch)
      clubsChanged()
      toast({ message: t('clubs.settings.saved') })
      onClose()
    } catch (err) {
      setError(err)
      setBusy(false)
    }
  }

  return (
    <Frame
      title={t('clubs.settings.title')}
      onClose={onClose}
      footer={
        <button className="btn btn-primary btn-wide" disabled={busy} onClick={() => void save()}>
          {t('clubs.save')}
        </button>
      }
    >
      <label className="form-field">
        <span className="t-label">{t('clubs.new.name')}</span>
        <input className={`text-input ${touched && !nameOk ? 'invalid' : ''}`} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
        {touched && !nameOk && <span className="t-caption field-error">{t('clubs.new.nameError')}</span>}
      </label>
      <label className="form-field">
        <span className="t-label">{t('clubs.new.about')}</span>
        <textarea className="text-input note-input" style={{ minHeight: 80 }} value={about} maxLength={280} onChange={(e) => setAbout(e.target.value)} />
      </label>
      <section className="form-field">
        <span className="t-label">{t('clubs.settings.access')}</span>
        <AccessChoice value={policy} onChange={setPolicy} />
      </section>
      <SwitchRow title={t('clubs.access.listed')} text={t('clubs.access.listedText')} checked={listed} onChange={setListed}>
        {status && <span className={`t-caption listing-${status}`}>{t(`clubs.listing.${status}`)}</span>}
      </SwitchRow>
      <ErrorLine error={error} />
    </Frame>
  )
}

// ---------- Descobrir clubes (Figma › K28–K30, WK4) ----------

export function DiscoverDialog({
  clubId: initialId,
  autoJoin,
  onClose,
  onOpenClub,
  needProfile
}: {
  clubId?: string
  /** Voltou do perfil: entra no clube escolhido sem pedir o clique de novo. */
  autoJoin?: boolean
  onClose: () => void
  onOpenClub: (clubId: string) => void
  /** O servidor pediu o perfil: abre o perfil e volta para este clube. */
  needProfile: (clubId: string) => void
}): ReactNode {
  const { t } = useI18n()
  const [q, setQ] = useState('')
  const [query, setQuery] = useState('')
  const [access, setAccess] = useState<'all' | 'open' | 'approval'>('all')
  const [selected, setSelected] = useState<string | null>(initialId ?? null)
  useEffect(() => {
    const timer = setTimeout(() => setQuery(q), 300)
    return () => clearTimeout(timer)
  }, [q])
  const list = useRemote(() => discoverClubs(query, access), `discover:${access}:${query}`)

  if (selected) return <DiscoveredClub clubId={selected} autoJoin={autoJoin} onBack={() => setSelected(null)} onClose={onClose} onOpenClub={onOpenClub} needProfile={needProfile} />

  const clubs = list.data ?? []
  return (
    <Frame wide title={t('clubs.discover')} onClose={onClose}>
      <label className="search-field">
        <Search strokeWidth={2} aria-hidden />
        <input value={q} placeholder={t('clubs.discover.search')} aria-label={t('clubs.discover.search')} onChange={(e) => setQ(e.target.value)} autoFocus />
      </label>
      <div className="segmented" role="radiogroup">
        {(['all', 'open', 'approval'] as const).map((a) => (
          <button key={a} role="radio" aria-checked={access === a} className={access === a ? 'on' : ''} onClick={() => setAccess(a)}>
            {t(`clubs.discover.filter.${a}`)}
          </button>
        ))}
      </div>
      {list.error ? (
        <ErrorLine error={list.error} />
      ) : !list.data ? (
        <div className="skeleton" style={{ height: 120 }} />
      ) : clubs.length === 0 ? (
        <p className="t-body c-secondary">{t(query.trim() ? 'clubs.discover.empty' : 'clubs.discover.none')}</p>
      ) : (
        <div className="col discover-list" style={{ gap: 12 }}>
          {clubs.map((c) => (
            <button key={c.id} className="club-card discover-card" onClick={() => setSelected(c.id)}>
              {c.book && <ClubBookCover book={c.book} width={64} />}
              <span className="col" style={{ gap: 4, minWidth: 0, flex: 1 }}>
                <span className="t-h3 ellipsis">{c.name}</span>
                {c.book && <span className="t-caption c-secondary ellipsis">{c.book.title}</span>}
                <span className="t-caption c-secondary">
                  {t('clubs.people', { count: c.members })} · {t(c.joinPolicy === 'open' ? 'clubs.access.open' : 'clubs.discover.filter.approval')}
                </span>
              </span>
            </button>
          ))}
        </div>
      )}
    </Frame>
  )
}

function DiscoveredClub({
  clubId,
  autoJoin,
  onBack,
  onClose,
  onOpenClub,
  needProfile
}: {
  clubId: string
  autoJoin?: boolean
  onBack: () => void
  onClose: () => void
  onOpenClub: (clubId: string) => void
  needProfile: (clubId: string) => void
}): ReactNode {
  const { t } = useI18n()
  const club = useRemote(() => publicClub(clubId), `public:${clubId}`)
  const [result, setResult] = useState<Membership | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const tried = useRef(false)

  const join = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      const r = await joinListedClub(clubId)
      clubsChanged()
      if (r.membership === 'active') onOpenClub(r.clubId)
      else setResult(r.membership)
    } catch (err) {
      if (err instanceof ClubError && err.code === 'PROFILE_REQUIRED') needProfile(clubId)
      else setError(err)
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => {
    if (autoJoin && !tried.current) {
      tried.current = true
      void join()
    }
    // Só na abertura: voltou do perfil, tenta entrar uma vez.
  }, [autoJoin])

  const c = club.data
  const membership = result ?? c?.membership ?? null
  const footer = c && (
    <>
      <button className="btn btn-secondary" onClick={onBack}>
        <ChevronLeft strokeWidth={2} aria-hidden />
        {t('clubs.back')}
      </button>
      {membership === 'active' ? (
        <button className="btn btn-primary btn-wide" onClick={() => onOpenClub(clubId)}>
          {t('clubs.discover.openClub')}
        </button>
      ) : membership === 'pending' || membership === 'waitlisted' ? (
        <button className="btn btn-secondary btn-wide" disabled>
          {t('clubs.discover.sent')}
        </button>
      ) : (
        <button className="btn btn-ember btn-wide" disabled={busy} onClick={() => void join()}>
          {t(c.joinPolicy === 'open' ? 'clubs.discover.join' : 'clubs.discover.ask')}
        </button>
      )}
    </>
  )

  return (
    <Frame wide title={c?.name ?? t('clubs.discover')} onClose={onClose} footer={footer}>
      {club.error ? (
        <ErrorLine error={club.error} />
      ) : !c ? (
        <div className="skeleton" style={{ height: 200 }} />
      ) : (
        <>
          <div className="invite-card">
            {c.book && <ClubBookCover book={c.book} width={84} />}
            <div className="col" style={{ gap: 6, minWidth: 0 }}>
              <span className="t-caption c-secondary">
                {t('clubs.people', { count: c.members })}
                {c.owner ? ` · ${t('clubs.discover.with', { name: c.owner.displayName })}` : ''}
              </span>
              {c.about && <p className="t-body c-secondary">{c.about}</p>}
              <span className="row t-label" style={{ gap: 8 }}>
                {c.joinPolicy === 'open' ? <Globe size={18} strokeWidth={2} aria-hidden /> : <Lock size={18} strokeWidth={2} aria-hidden />}
                {t(c.joinPolicy === 'open' ? 'clubs.discover.open' : 'clubs.discover.closed')}
              </span>
            </div>
          </div>
          {c.book && (
            <section className="col" style={{ gap: 8 }}>
              <h3 className="t-label c-secondary">{t('clubs.books.now')}</h3>
              <BookLine book={c.book} />
            </section>
          )}
          {c.upcoming.length > 0 && (
            <section className="col" style={{ gap: 8 }}>
              <h3 className="t-label c-secondary">{t('clubs.books.next')}</h3>
              {c.upcoming.map((b, i) => (
                <BookLine key={`${b.title}-${i}`} book={b} />
              ))}
            </section>
          )}
          <p className="t-caption c-secondary" role="status">
            {membership === 'pending' ? t('clubs.discover.pending') : membership === 'waitlisted' ? t('clubs.discover.waitlisted') : membership === 'active' ? '' : t('clubs.discover.afterJoin')}
          </p>
        </>
      )}
      <ErrorLine error={error} />
    </Frame>
  )
}

// ---------- Quem participa ----------

export function MembersDialog({ club, onClose }: { club: ClubDetail; onClose: () => void }): ReactNode {
  const { t } = useI18n()
  const dialog = useDialog()
  const members = useRemote(() => listMembers(club.id), `members:${club.id}`)
  const [error, setError] = useState<unknown>(null)
  const manager = club.me.role !== 'member'

  const act = async (fn: () => Promise<void>): Promise<void> => {
    setError(null)
    try {
      await fn()
      members.reload()
      clubsChanged()
    } catch (err) {
      setError(err)
    }
  }

  const groups = (['pending', 'waitlisted', 'active'] as const).map((status) => ({ status, list: (members.data ?? []).filter((m) => m.status === status) }))
  return (
    <Frame title={t('clubs.members.title')} onClose={onClose}>
      <ErrorLine error={members.error ?? error} />
      {groups.map(
        (g) =>
          g.list.length > 0 && (
            <section key={g.status} className="col" style={{ gap: 4 }}>
              <h3 className="t-label c-secondary">{t(`clubs.members.${g.status}`)}</h3>
              {g.list.map((m) => (
                <div key={m.publicId} className="member-row">
                  <ClubAvatar avatar={m.avatar} size={40} />
                  <span className="col" style={{ flex: 1, minWidth: 0 }}>
                    <span className="t-body-strong ellipsis">{m.displayName}</span>
                    {m.role !== 'member' && <span className="t-caption c-secondary">{t(m.role === 'owner' ? 'clubs.role.owner' : 'clubs.role.moderator')}</span>}
                  </span>
                  {manager && g.status !== 'active' && (
                    <>
                      <button className="icon-btn outline sm" aria-label={t('clubs.members.decline', { name: m.displayName })} onClick={() => void act(() => declineMember(club.id, m.publicId))}>
                        <X strokeWidth={2} />
                      </button>
                      <button className="icon-btn active sm" aria-label={t('clubs.members.approve', { name: m.displayName })} onClick={() => void act(() => approveMember(club.id, m.publicId))}>
                        <Check strokeWidth={2.5} />
                      </button>
                    </>
                  )}
                  {manager && g.status === 'active' && m.role === 'member' && (
                    <button
                      className="icon-btn sm"
                      aria-label={t('clubs.members.removeTitle', { name: m.displayName })}
                      onClick={() =>
                        void dialog
                          .confirm({ kind: 'destructive', title: t('clubs.members.removeTitle', { name: m.displayName }), message: t('clubs.members.removeText'), confirm: t('clubs.members.remove'), cancel: t('dialog.cancel') })
                          .then((yes) => {
                            if (yes) void act(() => removeMember(club.id, m.publicId))
                          })
                      }
                    >
                      <UserMinus strokeWidth={2} />
                    </button>
                  )}
                </div>
              ))}
            </section>
          )
      )}
    </Frame>
  )
}

// ---------- Encontro (K10, K11, K12) ----------

export function MeetingDialog({ club, meetingId, onClose }: { club: ClubDetail; meetingId: string; onClose: () => void }): ReactNode {
  const { t } = useI18n()
  const locale = getIntlLocale()
  const meeting = useRemote(() => getMeeting(club.id, meetingId), `meeting:${club.id}:${meetingId}`)
  const [reminders, setReminders] = useState<MeetingReminders | null>(null)
  const [roomUrl, setRoomUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const manager = club.me.role !== 'member'
  const m = meeting.data

  useEffect(() => {
    void window.folio.clubs.reminders(meetingId).then(setReminders)
  }, [meetingId])

  const remember = (choice: MeetingReminders, mt: Meeting = m!): void => {
    void window.folio.clubs.setReminders({ id: mt.id, clubId: club.id, clubName: club.name, startsAt: mt.startsAt }, choice).then(setReminders)
  }

  const act = async (fn: () => Promise<void>): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      await fn()
      meeting.reload()
      clubsChanged()
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  const answer = (going: boolean): void =>
    void act(async () => {
      await rsvp(club.id, meetingId, going)
      // Vai: os dois lembretes ligam sozinhos; não vai: saem.
      if (m) remember(going ? { dayBefore: true, quarterBefore: true } : { dayBefore: false, quarterBefore: false }, m)
    })

  const stage = m?.stageId ? club.book?.stages.find((s) => s.id === m.stageId) : undefined
  return (
    <Frame title={m ? meetingLabel(m.startsAt, locale) : t('clubs.meeting.title')} sub={club.name} onClose={onClose} wide>
      {meeting.error ? (
        <ErrorLine error={meeting.error} />
      ) : !m ? (
        <div className="skeleton" style={{ height: 200 }} />
      ) : (
        <>
          {stage && <p className="t-body">{t('clubs.meeting.about', { from: stage.firstChapter, to: stage.lastChapter })}</p>}
          {m.note && <p className="t-body c-secondary">{m.note}</p>}
          {m.people.length > 0 && <People people={m.people} count={m.going} />}

          {m.state === 'open' && m.roomUrl ? (
            <div className="meeting-open">
              <img className="art" src={meetingArt} alt="" width={96} height={96} />
              <div className="col" style={{ gap: 8, flex: 1 }}>
                <span className="t-h3">{t('clubs.meeting.openNow')}</span>
                <button className="btn btn-primary" onClick={() => void window.folio.clubs.openExternal(m.roomUrl!, 'room')}>
                  <ExternalLink strokeWidth={2} aria-hidden />
                  {t('clubs.meeting.enter')}
                </button>
              </div>
            </div>
          ) : m.state === 'closed' || m.state === 'cancelled' ? (
            <p className="t-body c-secondary">{t('clubs.meeting.over')}</p>
          ) : null}

          {m.state !== 'closed' && m.state !== 'cancelled' && (
            <div className="segmented" role="radiogroup" aria-label={t('clubs.meeting.title')}>
              <button role="radio" aria-checked={m.myRsvp === true} className={m.myRsvp === true ? 'on' : ''} aria-busy={busy} onClick={() => !busy && answer(true)}>
                {t('clubs.meeting.yes')}
              </button>
              <button role="radio" aria-checked={m.myRsvp === false} className={m.myRsvp === false ? 'on' : ''} aria-busy={busy} onClick={() => !busy && answer(false)}>
                {t('clubs.meeting.no')}
              </button>
            </div>
          )}

          {m.myRsvp === true && m.state === 'scheduled' && (
            <div className="set-group">
              <div className="col" style={{ paddingBottom: 0 }}>
                <span className="row t-label" style={{ gap: 8 }}>
                  <Bell size={18} aria-hidden />
                  {t('clubs.meeting.reminders')}
                </span>
              </div>
              {(['dayBefore', 'quarterBefore'] as const).map((k) => {
                const on = !!reminders?.[k]
                return (
                  <div key={k} className="set-row" style={{ minHeight: 56 }}>
                    <span className="set-text t-body">{t(`clubs.meeting.${k}`)}</span>
                    <button
                      className="switch"
                      role="switch"
                      aria-checked={on}
                      aria-label={t(`clubs.meeting.${k}`)}
                      onClick={() => remember({ dayBefore: !!reminders?.dayBefore, quarterBefore: !!reminders?.quarterBefore, [k]: !on })}
                    >
                      <span />
                    </button>
                  </div>
                )
              })}
            </div>
          )}

          {manager && m.state === 'scheduled' && (
            <div className="form-field">
              <span className="t-label">{t('clubs.meeting.roomUrl')}</span>
              <div className="row" style={{ gap: 10 }}>
                <input className="text-input" value={roomUrl} placeholder="https://" onChange={(e) => setRoomUrl(e.target.value)} />
                <button className="btn btn-secondary" disabled={busy || !/^https:\/\//i.test(roomUrl.trim())} onClick={() => void act(() => openRoom(club.id, meetingId, roomUrl.trim()))}>
                  {t('clubs.meeting.open')}
                </button>
              </div>
              <span className="t-caption c-secondary">{t('clubs.meeting.roomNote')}</span>
            </div>
          )}
          {manager && m.state === 'open' && (
            <button className="btn btn-secondary" style={{ alignSelf: 'flex-start' }} disabled={busy} onClick={() => void act(() => closeRoom(club.id, meetingId))}>
              {t('clubs.meeting.closeRoom')}
            </button>
          )}
          <ErrorLine error={error} />
        </>
      )}
    </Frame>
  )
}

// ---------- Marcar encontro ----------

const pad = (n: number): string => String(n).padStart(2, '0')

export function NewMeetingDialog({ club, onClose, onCreated }: { club: ClubDetail; onClose: () => void; onCreated: (meetingId: string) => void }): ReactNode {
  const { t } = useI18n()
  const locale = getIntlLocale()
  const days = useMemo(() => {
    const today = new Date()
    return Array.from({ length: 28 }, (_, i) => new Date(today.getFullYear(), today.getMonth(), today.getDate() + i))
  }, [])
  const [dayIndex, setDayIndex] = useState(7)
  const [minutes, setMinutes] = useState(19 * 60 + 30)
  const stages = club.book?.stages ?? []
  const [stageId, setStageId] = useState<string | null>(stages.find((s) => s.current)?.id ?? stages[0]?.id ?? null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)

  const day = days[dayIndex]
  const startsAt = new Date(day.getFullYear(), day.getMonth(), day.getDate(), Math.floor(minutes / 60), minutes % 60)
  const past = startsAt.getTime() < Date.now() + 5 * 60_000

  const create = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      const r = await createMeeting(club.id, startsAt.toISOString(), stageId)
      clubsChanged()
      onCreated(r.id)
    } catch (err) {
      setError(err)
      setBusy(false)
    }
  }

  return (
    <Frame
      wide
      title={t('clubs.meeting.newTitle')}
      sub={club.name}
      onClose={onClose}
      footer={
        <button className="btn btn-primary btn-wide" disabled={busy || past} onClick={() => void create()}>
          <CalendarClock strokeWidth={2} aria-hidden />
          {t('clubs.meeting.create')}
        </button>
      }
    >
      <div className="form-field">
        <span className="t-label">{t('clubs.meeting.day')}</span>
        <div className="day-picker" role="radiogroup">
          {days.map((d, i) => (
            <button key={i} role="radio" aria-checked={i === dayIndex} className={i === dayIndex ? 'on' : ''} onClick={() => setDayIndex(i)}>
              <span className="t-caption">{d.toLocaleDateString(locale, { weekday: 'short' }).replace('.', '')}</span>
              <span className="t-body-strong tabular">{d.getDate()}</span>
            </button>
          ))}
        </div>
        <span className="t-caption c-secondary">{day.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' })}</span>
      </div>
      <div className="form-field">
        <span className="t-label">{t('clubs.meeting.time')}</span>
        <div className="stepper">
          <button className="icon-btn outline sm" aria-label={t('clubs.meeting.earlier')} disabled={minutes <= 0} onClick={() => setMinutes(minutes - 15)}>
            <ChevronLeft strokeWidth={2} />
          </button>
          <span className="t-h3 tabular" aria-live="polite">
            {pad(Math.floor(minutes / 60))}:{pad(minutes % 60)}
          </span>
          <button className="icon-btn outline sm" aria-label={t('clubs.meeting.later')} disabled={minutes >= 23 * 60 + 45} onClick={() => setMinutes(minutes + 15)}>
            <ChevronRight strokeWidth={2} />
          </button>
        </div>
      </div>
      {stages.length > 0 && (
        <div className="form-field">
          <span className="t-label">{t('clubs.meeting.stage')}</span>
          <div className="segmented sm" role="radiogroup">
            {stages.map((s) => (
              <button key={s.id} role="radio" aria-checked={stageId === s.id} className={stageId === s.id ? 'on' : ''} onClick={() => setStageId(s.id)}>
                {t('clubs.stage.chapters', { from: s.firstChapter, to: s.lastChapter })}
              </button>
            ))}
          </div>
        </div>
      )}
      {past && <p className="t-caption field-error">{t('clubs.error.MEETING_TIME_INVALID')}</p>}
      <ErrorLine error={error} />
    </Frame>
  )
}

// ---------- Denúncia (K16, K17) ----------

/** Denúncia de mensagem ou, sem `post`, do link de compra `linkId`. */
export function ReportDialog({ clubId, post, linkId, onClose }: { clubId: string; post?: Post; linkId?: string; onClose: () => void }): ReactNode {
  const { t } = useI18n()
  const [reason, setReason] = useState<string | null>(null)
  const [sent, setSent] = useState(false)
  const [block, setBlock] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const name = post?.author.displayName ?? ''
  const reasons: string[] = post ? REPORT_REASONS : LINK_REPORT_REASONS

  const send = async (): Promise<void> => {
    if (!reason) return
    setBusy(true)
    setError(null)
    try {
      if (post) await reportPost(clubId, post.id, reason as ReportReason)
      else if (linkId) await reportLink(clubId, linkId, reason as LinkReportReason)
      setSent(true)
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  const finish = async (): Promise<void> => {
    if (block && post) {
      try {
        await blockPerson(post.author.publicId)
        clubsChanged()
      } catch (err) {
        setError(err)
        return
      }
    }
    onClose()
  }

  if (sent) {
    return (
      <Frame title={t('clubs.report.sentTitle')} onClose={onClose} footer={<button className="btn btn-primary btn-wide" onClick={() => void finish()}>{t(post ? 'clubs.report.backToTalk' : 'clubs.report.backToClub')}</button>}>
        <ArtHero art={bellArt} title="" text={t('clubs.report.sentText')} />
        {post && <div className="set-row" style={{ borderTop: '1px solid var(--line-soft)' }}>
          <span className="set-text">
            <span className="t-body-strong">{t('clubs.message.block', { name })}</span>
            <span className="t-caption c-secondary">{t('clubs.report.blockNote', { name })}</span>
          </span>
          <button className="switch" role="switch" aria-checked={block} aria-label={t('clubs.message.block', { name })} onClick={() => setBlock(!block)}>
            <span />
          </button>
        </div>}
        <ErrorLine error={error} />
      </Frame>
    )
  }

  return (
    <Frame
      title={t(post ? 'clubs.report.title' : 'clubs.report.linkTitle')}
      onClose={onClose}
      footer={
        <button className="btn btn-primary btn-wide" disabled={!reason || busy} onClick={() => void send()}>
          {t('clubs.report.send')}
        </button>
      }
    >
      {post?.body && <blockquote className="report-quote t-body">{post.body}</blockquote>}
      <div className="option-list" role="radiogroup">
        {reasons.map((r) => (
          <button key={r} role="radio" aria-checked={reason === r} className="option-item" onClick={() => setReason(r)}>
            {t(`clubs.report.reason.${r}`)}
            {reason === r && <Check className="option-check" strokeWidth={2.5} aria-hidden />}
          </button>
        ))}
      </div>
      <ErrorLine error={error} />
    </Frame>
  )
}
