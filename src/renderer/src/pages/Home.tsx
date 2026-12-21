import { useMemo, useState } from 'react'
import { FolderOpen, Languages, Search } from 'lucide-react'
import type { Doc } from '@shared/types'
import { useApp } from '../app-context'
import { BookCover, Progress } from '../components/BookCover'
import { PrimaryButton } from '../components/PrimaryButton'
import { WordCard } from '../components/WordCard'
import { ActiveSessionCard } from '../components/paper'
import { useQuery } from '../lib/store'
import { useImport } from '../lib/useImport'
import { docState, duration, greeting, plural, progressOf, relativeTime } from '../lib/format'
import { getIntlLocale, useI18n } from '../i18n'
import welcomeArt from '../assets/illustrations/reader-among-books.webp'

/** "Domingo, 20 de dezembro" no idioma do app. */
function todayLine(): string {
  const s = new Date().toLocaleDateString(getIntlLocale(), { weekday: 'long', day: 'numeric', month: 'long' })
  return s.charAt(0).toLocaleUpperCase(getIntlLocale()) + s.slice(1)
}

export function Home({ docs, userName }: { docs: Doc[] | undefined; userName: string }): React.ReactNode {
  const { openBook, go } = useApp()
  const { t, locale } = useI18n()
  const { importFiles, importFolder } = useImport()
  const { data: vocab } = useQuery('vocab', () => window.folio.vocab.list())
  const { data: stats } = useQuery('stats', () => window.folio.stats.summary())
  const [query, setQuery] = useState('')

  const list = docs ?? []
  const current = useMemo(
    () => list.find((d) => d.lastOpenedAt && docState(d) !== 'done' && !d.missing) ?? list.find((d) => !d.missing),
    [list]
  )
  const next = list.filter((d) => d.id !== current?.id && docState(d) !== 'done').slice(0, 3)
  const results = query
    ? list.filter((d) => `${d.title} ${d.author ?? ''}`.toLowerCase().includes(query.toLowerCase())).slice(0, 8)
    : null

  const name = userName.trim().split(' ')[0]
  const hello = name ? t('home.greetingName', { greeting: greeting(), name }) : greeting()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const dateLine = useMemo(todayLine, [locale])
  const todayIdx = (new Date().getDay() + 6) % 7
  const maxSec = Math.max(1, ...(stats?.week.map((d) => d.seconds) ?? [1]))

  if (!list.length && docs) {
    return (
      <div className="screen">
        <div className="welcome">
          <div className="copy">
            <span className="t-label c-secondary">{dateLine}</span>
            <h1 className="t-display">{hello}</h1>
            <p className="t-hand c-ember">{t('home.empty.hand')}</p>
            <p className="t-body">{t('home.empty.intro')}</p>
            <div className="row" style={{ flexWrap: 'wrap' }}>
              <PrimaryButton wide onClick={() => void importFiles()}>
                {t('shell.openPdf')}
              </PrimaryButton>
              <button className="btn btn-secondary btn-wide" onClick={() => void importFolder()}>
                <FolderOpen /> {t('home.empty.importFolder')}
              </button>
            </div>
            <p className="t-caption c-secondary">{t('home.empty.drag')}</p>
          </div>
          <img className="art" src={welcomeArt} alt="" width={360} height={360} />
        </div>
      </div>
    )
  }

  const page = current?.position?.page ?? 1
  const resumed = !!current?.position && page > 1
  const pct = current ? Math.round(progressOf(current) * 100) : 0
  const streak = stats?.streak ?? 0

  return (
    <div className="screen">
      <div className="home-grid">
        <div className="home-main">
          <span className="t-label c-secondary">{dateLine}</span>
          <h1 className="t-display">{hello}</h1>
          <ActiveSessionCard />

          {current && (
            <section className="card hero" aria-label={resumed ? t('home.continueReading') : t('home.startReading')}>
              <div className="hero-book">
                <BookCover doc={current} width={132} height={189} onClick={() => openBook(current.id)} />
                <div className="hero-info">
                  <span className="t-hand c-ember">{resumed ? t('home.continueHand') : t('home.startHand')}</span>
                  <h2 className="t-h1 ellipsis" title={current.title}>
                    {current.title}
                  </h2>
                  <p className="t-body c-secondary">
                    {resumed
                      ? t('home.resumeLine', { page, when: relativeTime(current.position!.updatedAt) })
                      : t('home.newLine')}
                  </p>
                  <Progress value={progressOf(current)} width="min(340px, 100%)" label={t('home.progressLabel')} />
                  <span className="t-caption c-secondary">
                    {current.position
                      ? t('home.progressLine', { page, total: current.pageCount ?? '?', pct })
                      : current.pageCount
                        ? `${t('home.notStarted')} · ${plural(current.pageCount, 'home.pages')}`
                        : t('home.notStarted')}
                  </span>
                </div>
              </div>
              <div className="hero-actions">
                <PrimaryButton wide onClick={() => openBook(current.id)}>
                  {resumed ? t('home.continueFrom', { page }) : t('home.beginReading')}
                </PrimaryButton>
                {resumed && (
                  <button className="btn btn-secondary btn-wide" onClick={() => openBook(current.id, 1)}>
                    {t('home.backToStart')}
                  </button>
                )}
              </div>
            </section>
          )}

          <button className="card-forest week-card" onClick={() => go({ name: 'stats' })} aria-label={t('home.viewStats')}>
            <span className="text">
              <span className="t-h2">{streak >= 1 ? plural(streak, 'home.streak') : t('home.streakNone')}</span>
              <span className="t-label">
                {t('home.weekLine', {
                  time: duration(stats?.weekSeconds ?? 0),
                  goal: stats?.dailyGoalMinutes ?? 20,
                  done: stats?.finishedThisYear ?? 0,
                  total: stats?.yearlyGoal ?? 12
                })}
              </span>
            </span>
            <span className="week-bars" aria-hidden>
              {Array.from({ length: 7 }, (_, i) => {
                const s = stats?.week[i]?.seconds ?? 0
                return (
                  <span
                    key={i}
                    className={`bar ${i === todayIdx ? 'today' : ''} ${!s && i !== todayIdx ? 'idle' : ''}`}
                    style={{ height: Math.max(4, Math.round((s / maxSec) * 62)) }}
                  />
                )
              })}
            </span>
          </button>
        </div>

        <div className="home-side">
          <label className="search-field">
            <Search />
            <input
              placeholder={t('home.search')}
              aria-label={t('home.search')}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>

          <div className="section-head">
            <h2 className="t-h2 ellipsis">{results ? t('home.resultsFor', { query }) : t('home.upNext')}</h2>
            <button className="link" onClick={() => go({ name: 'library' })}>
              {t('home.viewLibrary')}
            </button>
          </div>
          {results ? (
            results.length ? (
              <div className="shelf">
                {results.map((d) => (
                  <BookCover key={d.id} doc={d} width={112} height={161} onClick={() => openBook(d.id)} />
                ))}
              </div>
            ) : (
              <p className="t-body c-secondary">{t('home.noResults')}</p>
            )
          ) : next.length ? (
            <div className="shelf">
              {next.map((d) => (
                <BookCover key={d.id} doc={d} width={112} height={161} onClick={() => openBook(d.id)} />
              ))}
            </div>
          ) : (
            <p className="t-body c-secondary">{t('home.shelfEmpty')}</p>
          )}

          <div className="section-head" style={{ marginTop: 8 }}>
            <h2 className="t-h2">{t('home.savedWords')}</h2>
            {!!vocab?.length && (
              <button className="link" onClick={() => go({ name: 'saved', tab: 'words' })}>
                {t('home.viewAllWords', { count: vocab.length })}
              </button>
            )}
          </div>
          {vocab?.length ? (
            <div className="word-list">
              {vocab.slice(0, 2).map((v) => (
                <WordCard key={v.id} item={v} onSelect={() => go({ name: 'saved', tab: 'words', term: v.term })} />
              ))}
            </div>
          ) : (
            <div className="card row" style={{ alignItems: 'flex-start' }}>
              <Languages size={22} color="var(--ember)" style={{ flex: 'none', marginTop: 1 }} aria-hidden />
              <p className="t-body c-secondary">{t('home.wordsEmpty')}</p>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
