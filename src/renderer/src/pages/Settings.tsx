import { useEffect, useId, useState, type ReactNode } from 'react'
import { ArrowRight, Bell, BookA, Check, Cloud, FolderOpen, Goal, Info, LibraryBig, Monitor, Moon, Palette, ShieldCheck, Sun, UserRound, type LucideIcon } from 'lucide-react'
import { LOCALES, intlLocale } from '@shared/i18n'
import type { AccountState, LanguageSetting, Settings, ThemeSetting, TranslateTarget } from '@shared/types'
import { useApp, type SettingsSection } from '../app-context'
import { Avatar } from '../components/Avatar'
import { useDialog } from '../components/Dialog'
import { useLegal } from '../components/Legal'
import { getIntlLocale, useI18n } from '../i18n'
import { useAccount } from '../lib/account'
import { useCloud } from '../lib/cloud'
import { ipcErrorMessage, plural } from '../lib/format'
import { invalidate, useQuery } from '../lib/store'
import { useImport } from '../lib/useImport'
import { clubErrorKey, getNoticePreferences, listBlocks, setNoticePreferences, unblockPerson, useRemote } from '../lib/clubs'
import { ClubAvatar } from '../components/clubs'
import type { NoticePreferences } from '@shared/clubs'

const SECTIONS: { id: SettingsSection; icon: LucideIcon }[] = [
  { id: 'account', icon: UserRound },
  { id: 'cloud', icon: Cloud },
  { id: 'notices', icon: Bell },
  { id: 'appearance', icon: Palette },
  { id: 'goals', icon: Goal },
  { id: 'dictionary', icon: BookA },
  { id: 'library', icon: LibraryBig },
  { id: 'privacy', icon: ShieldCheck },
  { id: 'about', icon: Info }
]

const PROJECT_URL = 'https://github.com/rafaelfg89/pinha'

/** Único lugar do app que diz de onde vêm os dados. */
const CREDITS = [
  { id: 'dictionary', name: 'Free Dictionary API', url: 'https://dictionaryapi.dev' },
  { id: 'translation', name: 'MyMemory', url: 'https://mymemory.translated.net' },
  { id: 'books', name: 'Open Library', url: 'https://openlibrary.org' }
]

// ---------- Peças da página ----------

/** Cartão de ajustes do mesmo assunto, um por linha. */
function Group({ title, desc, children }: { title?: string; desc?: string; children?: ReactNode }): ReactNode {
  return (
    <section className="set-group">
      {title && (
        <div className="col" style={{ gap: 2 }}>
          <h3 className="t-h3">{title}</h3>
          {desc && <p className="t-caption c-secondary">{desc}</p>}
        </div>
      )}
      {children && <div className="set-rows">{children}</div>}
    </section>
  )
}

function Row({ title, desc, labelId, children }: { title: string; desc?: string; labelId?: string; children?: ReactNode }): ReactNode {
  return (
    <div className="set-row">
      <div className="set-text">
        <span className="t-body-strong" id={labelId}>
          {title}
        </span>
        {desc && (
          <span className="t-caption c-secondary" id={labelId && `${labelId}-desc`}>
            {desc}
          </span>
        )}
      </div>
      {children}
    </div>
  )
}

function SwitchRow({ title, desc, on, onChange }: { title: string; desc: string; on: boolean; onChange: (on: boolean) => void }): ReactNode {
  const id = useId()
  return (
    <Row title={title} desc={desc} labelId={id}>
      <button className="switch" role="switch" aria-checked={on} aria-labelledby={id} aria-describedby={`${id}-desc`} onClick={() => onChange(!on)}>
        <span aria-hidden />
      </button>
    </Row>
  )
}

function Choice<T extends string>({ value, options, labelledBy, onChange }: {
  value: T
  options: { id: T; label: string; lang?: string; icon?: ReactNode }[]
  labelledBy: string
  onChange: (v: T) => void
}): ReactNode {
  return (
    <div className="segmented" role="group" aria-labelledby={labelledBy}>
      {options.map((o) => (
        <button key={o.id} lang={o.lang} className={value === o.id ? 'on' : ''} aria-pressed={value === o.id} onClick={() => onChange(o.id)}>
          {o.icon} {o.label}
        </button>
      ))}
    </div>
  )
}

function NumberRow({ title, desc, unit, min, max, value, onSave }: {
  title: string
  desc?: string
  unit: string
  min: number
  max: number
  value: number
  onSave: (v: number) => void
}): ReactNode {
  const [draft, setDraft] = useState(String(value))
  useEffect(() => setDraft(String(value)), [value])
  const commit = (): void => {
    const n = Number(draft)
    if (!draft.trim() || !Number.isFinite(n)) return setDraft(String(value))
    const next = Math.min(max, Math.max(min, Math.round(n)))
    setDraft(String(next))
    if (next !== value) onSave(next)
  }
  return (
    <Row title={title} desc={desc}>
      <div className="row" style={{ gap: 8 }}>
        <input
          type="number"
          aria-label={`${title} (${unit})`}
          min={min}
          max={max}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.key === 'Enter' && commit()}
        />
        <span className="t-caption c-secondary">{unit}</span>
      </div>
    </Row>
  )
}

// ---------- Página ----------

export function SettingsPage({ section: asked = 'account' }: { section?: SettingsSection }): ReactNode {
  const { go } = useApp()
  const { t } = useI18n()
  const state = useAccount()
  const { data } = useQuery('settings', () => window.folio.settings.get())
  const [form, setForm] = useState<Settings | null>(null)
  useEffect(() => {
    if (data) setForm(data)
  }, [data])

  const save = async (patch: Partial<Settings>): Promise<void> => {
    setForm(await window.folio.settings.set(patch))
    invalidate('settings', 'stats')
  }

  if (!form || !state) return <div className="screen" />
  // A Pinha Cloud é da conta: sem ninguém dentro, a seção não aparece.
  const sections = SECTIONS.filter((s) => (s.id !== 'cloud' && s.id !== 'notices') || state.account)
  const section: SettingsSection = sections.some((s) => s.id === asked) ? asked : 'account'

  return (
    <div className="screen settings-page">
      <div className="titles col" style={{ gap: 6 }}>
        <h1 className="t-h1">{t('settings.title')}</h1>
        <p className="t-hand c-ember">{t('settings.subtitle')}</p>
      </div>
      <ProfileCard state={state} name={form.userName} />
      <div className="settings-layout">
        <nav className="settings-nav" aria-label={t('settings.nav')}>
          {sections.map(({ id, icon: Icon }) => (
            <button
              key={id}
              className={section === id ? 'on' : ''}
              aria-current={section === id ? 'true' : undefined}
              onClick={() => go({ name: 'settings', section: id })}
            >
              <Icon size={20} aria-hidden />
              {t(`settings.section.${id}`)}
            </button>
          ))}
        </nav>
        <div className="settings-panel">
          <h2 className="t-h2">{t(`settings.section.${section}`)}</h2>
          {section === 'account' && <AccountSection state={state} form={form} save={save} />}
          {section === 'cloud' && <CloudSection state={state} />}
          {section === 'notices' && <NoticesSection />}
          {section === 'appearance' && <AppearanceSection form={form} save={save} />}
          {section === 'goals' && <GoalsSection form={form} save={save} />}
          {section === 'dictionary' && <DictionarySection form={form} save={save} />}
          {section === 'library' && <LibrarySection />}
          {section === 'privacy' && <PrivacySection state={state} form={form} save={save} />}
          {section === 'about' && <AboutSection />}
        </div>
      </div>
    </div>
  )
}

interface SectionProps {
  form: Settings
  save: (patch: Partial<Settings>) => Promise<void>
}

function ProfileCard({ state, name }: { state: AccountState; name: string }): ReactNode {
  const { go } = useApp()
  const { t } = useI18n()
  const { account } = state
  return (
    <section className="profile-card" aria-label={t('nav.account')}>
      <Avatar name={name || account?.email} size={72} />
      <div className="profile-text">
        <span className="t-h2 ellipsis">{name || account?.email?.split('@')[0] || t('account.guest')}</span>
        {account && (
          <>
            <span className="t-body c-secondary ellipsis">{account.email ?? t('account.hiddenEmail')}</span>
            <span className="t-caption c-secondary">
              {t('account.since', { date: new Date(account.createdAt).toLocaleDateString(getIntlLocale(), { month: 'long', year: 'numeric' }) })}
            </span>
          </>
        )}
      </div>
      {account ? (
        <span className="plan-tag t-label">{t(`account.plan.${account.plan}`)}</span>
      ) : (
        <button className="btn btn-primary" onClick={() => go({ name: 'signIn' })}>
          {t('account.signIn')}
        </button>
      )}
    </section>
  )
}

function AccountSection({ state, form, save }: SectionProps & { state: AccountState }): ReactNode {
  const { toast } = useApp()
  const { t } = useI18n()
  const dialog = useDialog()
  const [name, setName] = useState(form.userName)
  const [busy, setBusy] = useState(false)
  const { account } = state

  const signOut = async (): Promise<void> => {
    const yes = await dialog.confirm({
      title: t('account.signOut.title'),
      message: t('account.signOut.body'),
      confirm: t('account.signOut.confirm'),
      cancel: t('account.signOut.cancel')
    })
    if (!yes) return
    await window.folio.account.signOut()
    toast({ message: t('account.signedOut') })
  }

  const remove = async (): Promise<void> => {
    const yes = await dialog.confirm({
      kind: 'destructive',
      title: t('account.delete.title'),
      message: t('account.delete.body'),
      confirm: t('account.delete.confirm'),
      cancel: t('account.delete.cancel')
    })
    if (!yes) return
    setBusy(true)
    try {
      await window.folio.account.remove()
      toast({ message: t('account.deleted') })
    } catch (e) {
      await dialog.info({ title: t('account.errorTitle'), message: ipcErrorMessage(e) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Group>
        <Row title={t('settings.name.title')}>
          <input
            type="text"
            aria-label={t('settings.name.title')}
            maxLength={60}
            value={name}
            placeholder={t('settings.name.placeholder')}
            onChange={(e) => setName(e.target.value)}
            onBlur={() => name !== form.userName && void save({ userName: name.trim() })}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          />
        </Row>
        {account && (
          <>
            <Row
              title={t('account.email')}
              desc={t('account.email.desc', { provider: account.providers.map((p) => t(`account.provider.${p}`)).join(' + ') })}
            >
              <span className="t-body set-value ellipsis">{account.email ?? t('account.hiddenEmail')}</span>
            </Row>
            <Row title={t('account.plan')}>
              <span className="t-body set-value">{t(`account.plan.${account.plan}`)}</span>
            </Row>
          </>
        )}
      </Group>
      {account && (
        <Group>
          <SwitchRow title={t('account.sync')} desc={t('account.sync.desc')} on={form.syncReading} onChange={(on) => void save({ syncReading: on })} />
        </Group>
      )}
      {account && (
        <Group>
          <Row title={t('account.signOut')}>
            <button className="btn btn-secondary btn-sm" onClick={() => void signOut()}>
              {t('account.signOut.confirm')}
            </button>
          </Row>
          <Row title={t('account.delete')}>
            <button className="btn btn-sm btn-danger-text" disabled={busy} onClick={() => void remove()}>
              {t('account.delete.button')}
            </button>
          </Row>
        </Group>
      )}
    </>
  )
}

/** Bytes em MB ou GB, com o número do idioma ("1,2 GB"). */
function size(bytes: number): string {
  const gb = bytes >= 1e9
  return new Intl.NumberFormat(getIntlLocale(), {
    style: 'unit',
    unit: gb ? 'gigabyte' : 'megabyte',
    unitDisplay: 'short',
    maximumFractionDigits: gb ? 1 : 0
  }).format(bytes / (gb ? 1e9 : 1e6))
}

/** Ajustes › Pinha Cloud (Figma › W02, W03): assinante, assinatura encerrada ou sem assinatura. */
function CloudSection({ state }: { state: AccountState }): ReactNode {
  const { t } = useI18n()
  const { toast } = useApp()
  const cloud = useCloud()
  const [busy, setBusy] = useState(false)
  const info = state.account?.cloud
  const mode = info?.mode ?? 'none'

  if (mode === 'none') {
    return (
      <>
        <div className="col" style={{ gap: 8 }}>
          <h3 className="t-h2">{t('cloud.none.title')}</h3>
          <p className="t-body">{t('cloud.none.body')}</p>
        </div>
        <Group>
          <ul className="cloud-benefits t-body" style={{ padding: '12px 0' }}>
            {(['benefit1', 'benefit2', 'benefit3'] as const).map((b) => (
              <li key={b}>
                <Check size={20} aria-hidden /> {t(`cloud.none.${b}`)}
              </li>
            ))}
          </ul>
        </Group>
        <button className="btn btn-primary" style={{ alignSelf: 'flex-start' }} onClick={() => void window.folio.cloud.openPlans()}>
          {t('cloud.none.button')} <ArrowRight aria-hidden />
        </button>
      </>
    )
  }

  const usage = info?.usage
  const files = cloud.files || usage?.files || 0
  const sending = cloud.uploading ? cloud.uploading.total - cloud.uploading.done : 0
  const remote = cloud.remote.length
  const downloading = busy || Object.keys(cloud.downloads).length > 0

  const downloadAll = async (): Promise<void> => {
    setBusy(true)
    try {
      await window.folio.cloud.downloadAll()
      invalidate('docs')
      toast({ message: t('cloud.downloadAll.done') })
    } finally {
      setBusy(false)
    }
  }

  const downloadRow = (
    <Row title={t('cloud.downloadAll')} desc={remote ? undefined : t('cloud.downloadAll.none')}>
      <button className="btn btn-secondary btn-sm" disabled={!remote || downloading} onClick={() => void downloadAll()}>
        {downloading ? t('cloud.downloadAll.busy') : t('cloud.downloadAll.button')}
      </button>
    </Row>
  )

  if (mode === 'read_only') {
    const until = info?.readOnlyUntil
      ? new Date(info.readOnlyUntil).toLocaleDateString(getIntlLocale(), { day: 'numeric', month: 'long', year: 'numeric' })
      : null
    return (
      <>
        <span className="cloud-status ended">{t('cloud.status.ended')}</span>
        <div className="col" style={{ gap: 8 }}>
          {until && <h3 className="t-h2">{t('cloud.ended.title', { date: until })}</h3>}
          <p className="t-body">{t('cloud.ended.body')}</p>
        </div>
        <Group title={plural(files, 'cloud.files')} desc={usage ? size(usage.usedBytes) : undefined} />
        <Group>{downloadRow}</Group>
        <p className="t-caption c-secondary">{t('cloud.ended.resubscribe')}</p>
      </>
    )
  }

  return (
    <>
      <span className="cloud-status">{t('cloud.status.active')}</span>
      <h3 className="t-h2">{t('cloud.active.title')}</h3>
      <section className="set-group" style={{ padding: 20, gap: 10 }}>
        {usage && <span className="t-h3">{t('cloud.usage', { used: size(usage.usedBytes), quota: size(usage.quotaBytes) })}</span>}
        {usage && (
          <div className="cloud-usage" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((usage.usedBytes / usage.quotaBytes) * 100)}>
            <span style={{ width: `${Math.min(100, (usage.usedBytes / usage.quotaBytes) * 100)}%` }} />
          </div>
        )}
        <span className="t-caption c-secondary">
          {[plural(files, 'cloud.files'), sending ? plural(sending, 'cloud.sending') : null].filter(Boolean).join(' · ')}
        </span>
        {cloud.full && <span className="t-caption c-secondary">{t('cloud.active.full')}</span>}
      </section>
      <Group>{downloadRow}</Group>
      <p className="t-caption c-secondary">{t('cloud.active.manage')}</p>
    </>
  )
}

function AppearanceSection({ form, save }: SectionProps): ReactNode {
  const { t } = useI18n()
  return (
    <Group>
      <Row title={t('settings.theme.title')} labelId="lbl-theme">
        <Choice<ThemeSetting>
          labelledBy="lbl-theme"
          value={form.theme}
          onChange={(theme) => void save({ theme })}
          options={[
            { id: 'light', label: t('settings.theme.light'), icon: <Sun size={14} aria-hidden /> },
            { id: 'dark', label: t('settings.theme.dark'), icon: <Moon size={14} aria-hidden /> },
            { id: 'system', label: t('settings.theme.system'), icon: <Monitor size={14} aria-hidden /> }
          ]}
        />
      </Row>
      <Row title={t('settings.language.title')} labelId="lbl-language">
        <Choice<LanguageSetting>
          labelledBy="lbl-language"
          value={form.language}
          onChange={(language) => void save({ language })}
          options={[
            { id: 'system', label: t('settings.language.system') },
            // Cada idioma aparece no próprio idioma, com lang para o leitor de tela pronunciar certo.
            ...LOCALES.map((l) => ({ id: l.id, label: l.native, lang: intlLocale(l.id) }))
          ]}
        />
      </Row>
    </Group>
  )
}

function GoalsSection({ form, save }: SectionProps): ReactNode {
  const { t } = useI18n()
  return (
    <Group>
      <NumberRow
        title={t('settings.dailyGoal.title')}
        unit={t('settings.dailyGoal.unit')}
        min={5}
        max={600}
        value={form.dailyGoalMinutes}
        onSave={(dailyGoalMinutes) => void save({ dailyGoalMinutes })}
      />
      <NumberRow
        title={t('settings.yearlyGoal.title')}
        unit={t('settings.yearlyGoal.unit')}
        min={1}
        max={365}
        value={form.yearlyGoal}
        onSave={(yearlyGoal) => void save({ yearlyGoal })}
      />
    </Group>
  )
}

function DictionarySection({ form, save }: SectionProps): ReactNode {
  const { toast } = useApp()
  const { t } = useI18n()
  const targets: { id: TranslateTarget; label: string; lang?: string }[] = [
    { id: 'auto', label: t('settings.translateTo.auto') },
    { id: 'pt-BR', label: 'Português (Brasil)', lang: 'pt-BR' },
    { id: 'es', label: 'Español', lang: 'es-ES' },
    { id: 'none', label: t('settings.translateTo.none') }
  ]
  return (
    <Group>
      <Row title={t('settings.translateTo.title')} labelId="lbl-translate">
        <select aria-labelledby="lbl-translate" value={form.translateTo} onChange={(e) => void save({ translateTo: e.target.value as TranslateTarget })}>
          {targets.map((o) => (
            <option key={o.id} value={o.id} lang={o.lang}>
              {o.label}
            </option>
          ))}
        </select>
      </Row>
      <Row title={t('settings.dictionary.title')}>
        <button
          className="btn btn-secondary btn-sm"
          onClick={async () => {
            await window.folio.dictionary.clearCache()
            toast({ message: t('settings.dictionary.cleared') })
          }}
        >
          {t('settings.dictionary.clear')}
        </button>
      </Row>
    </Group>
  )
}

/** Clubes e avisos (Figma › K18): que avisos chegam e quem está bloqueado. */
function NoticesSection(): ReactNode {
  const { t } = useI18n()
  const { toast } = useApp()
  const prefs = useRemote(getNoticePreferences, 'noticePrefs')
  const blocks = useRemote(listBlocks, 'blocks')
  const kinds: (keyof NoticePreferences)[] = ['meetings', 'roomOpen', 'messages', 'invites']

  const change = async (key: keyof NoticePreferences, on: boolean): Promise<void> => {
    const before = prefs.data
    if (!before) return
    prefs.setData({ ...before, [key]: on })
    try {
      prefs.setData(await setNoticePreferences({ [key]: on }))
    } catch (err) {
      prefs.setData(before)
      toast({ message: t(clubErrorKey(err)) })
    }
  }

  return (
    <>
      <Group title={t('clubs.notices.clubs')}>
        {prefs.error && !prefs.data ? (
          <Row title={t(clubErrorKey(prefs.error))} />
        ) : (
          kinds.map((k) => (
            <SwitchRow key={k} title={t(`clubs.notices.${k}`)} desc={t(`clubs.notices.${k}.desc`)} on={!!prefs.data?.[k]} onChange={(on) => void change(k, on)} />
          ))
        )}
      </Group>
      <Group title={t('clubs.blocks.title')}>
        {(blocks.data ?? []).length === 0 ? (
          <Row title={t('clubs.blocks.none')} />
        ) : (
          blocks.data!.map((p) => (
            <div key={p.publicId} className="set-row">
              <ClubAvatar avatar={p.avatar} size={40} />
              <span className="set-text t-body-strong">{p.displayName}</span>
              <button
                className="btn btn-secondary btn-sm"
                onClick={() =>
                  void unblockPerson(p.publicId).then(
                    () => blocks.reload(),
                    (err: unknown) => toast({ message: t(clubErrorKey(err)) })
                  )
                }
              >
                {t('clubs.blocks.unblock')}
              </button>
            </div>
          ))
        )}
      </Group>
    </>
  )
}

function LibrarySection(): ReactNode {
  const { t } = useI18n()
  const { importFolder } = useImport()
  return (
    <Group>
      <Row title={t('settings.folder.title')}>
        <button className="btn btn-secondary btn-sm" onClick={() => void importFolder()}>
          <FolderOpen /> {t('settings.folder.button')}
        </button>
      </Row>
      <Row title={t('settings.data.title')}>
        <button className="btn btn-secondary btn-sm" onClick={() => void window.folio.settings.openDataFolder()}>
          <FolderOpen /> {t('settings.data.open')}
        </button>
      </Row>
    </Group>
  )
}

function PrivacySection({ state, form, save }: SectionProps & { state: AccountState }): ReactNode {
  const { toast } = useApp()
  const { t } = useI18n()
  const dialog = useDialog()
  const { openLegal, legalModal } = useLegal()
  const [busy, setBusy] = useState(false)

  const attempt = async (action: () => Promise<string | null>): Promise<void> => {
    setBusy(true)
    try {
      const message = await action()
      if (message) toast({ message })
    } catch (e) {
      await dialog.info({ title: t('account.errorTitle'), message: ipcErrorMessage(e) })
    } finally {
      setBusy(false)
    }
  }
  const exportData = (): Promise<void> => attempt(async () => ((await window.folio.account.exportData()) ? t('privacy.export.done') : null))
  const forget = async (): Promise<void> => {
    const yes = await dialog.confirm({
      kind: 'destructive',
      title: t('privacy.forget.title'),
      message: t('privacy.forget.body'),
      confirm: t('privacy.forget.confirm'),
      cancel: t('privacy.forget.cancel')
    })
    if (!yes) return
    await attempt(async () => {
      await window.folio.sharing.forget()
      return t('privacy.forget.done')
    })
  }

  return (
    <>
      <Group title={t('privacy.share.title')} desc={state.account ? t('privacy.share.desc') : `${t('privacy.share.desc')} ${t('privacy.share.signedOut')}`}>
        <SwitchRow title={t('privacy.books')} desc={t('privacy.books.desc')} on={form.shareBooks} onChange={(shareBooks) => void save({ shareBooks })} />
        <SwitchRow title={t('privacy.habits')} desc={t('privacy.habits.desc')} on={form.shareHabits} onChange={(shareHabits) => void save({ shareHabits })} />
        <SwitchRow title={t('privacy.usage')} desc={t('privacy.usage.desc')} on={form.shareUsage} onChange={(shareUsage) => void save({ shareUsage })} />
      </Group>
      {state.account && (
        <Group title={t('privacy.data.title')}>
          <Row title={t('privacy.export')}>
            <button className="btn btn-secondary btn-sm" disabled={busy} onClick={() => void exportData()}>
              {t('privacy.export.button')}
            </button>
          </Row>
          <Row title={t('privacy.forget')}>
            <button className="btn btn-sm btn-danger-text" disabled={busy} onClick={() => void forget()}>
              {t('privacy.forget.button')}
            </button>
          </Row>
        </Group>
      )}
      <Group title={t('privacy.lookup.title')} desc={t('privacy.lookup.desc')} />
      <Group title={t('privacy.documents')}>
        <div className="set-row">
          <button className="link" onClick={() => openLegal('policy')}>
            {t('legal.policy')}
          </button>
          <button className="link" onClick={() => openLegal('terms')}>
            {t('legal.terms')}
          </button>
        </div>
      </Group>
      {legalModal}
    </>
  )
}

function AboutSection(): ReactNode {
  const { t } = useI18n()
  const { data: version } = useQuery('version', () => window.folio.appVersion())
  return (
    <>
    <Group>
      <Row title="Pinha Book" desc={t('about.madeBy')}>
        <span className="t-body set-value">{version && t('about.version', { version })}</span>
      </Row>
      <Row title={t('about.site')}>
        <a className="btn btn-secondary btn-sm" href={PROJECT_URL} target="_blank" rel="noreferrer">
          {t('about.site.button')}
        </a>
      </Row>
    </Group>
    <Group title={t('about.credits')}>
      {CREDITS.map((c) => (
        <Row key={c.id} title={t(`about.credits.${c.id}`)}>
          <a className="link" href={c.url} target="_blank" rel="noreferrer">
            {c.name}
          </a>
        </Row>
      ))}
    </Group>
    </>
  )
}
