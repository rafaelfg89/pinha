import { useMemo, useState } from 'react'
import { ArrowUpRight, BookOpen, FolderOpen, FolderPlus, Headphones, RotateCcw, Search, Volume2 } from 'lucide-react'
import type { Doc } from '@shared/types'
import { useApp } from '../app-context'
import { BookCover, Progress } from '../components/BookCover'
import { useQuery } from '../lib/store'
import { useImport } from '../lib/useImport'
import { docState, duration, greeting, progressOf, relativeTime } from '../lib/format'
import { pronounce } from '../lib/speech'
import { getIntlLocale, useI18n } from '../i18n'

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
  const next = list.filter((d) => d.id !== current?.id && docState(d) !== 'done').slice(0, 4)
  const [selNext, setSelNext] = useState<string | null>(null)
  const nextSel = next.find((d) => d.id === selNext) ?? next[0]
  const filtered = query
    ? list.filter((d) => `${d.title} ${d.author ?? ''}`.toLowerCase().includes(query.toLowerCase()))
    : list

  const name = userName.trim().split(' ')[0]
  const todayIdx = (new Date().getDay() + 6) % 7
  const maxSec = Math.max(1, ...(stats?.week.map((d) => d.seconds) ?? [1]))
  // Iniciais dos dias (segunda a domingo) no idioma do app; 1/1/2024 foi uma segunda-feira.
  const days = useMemo(() => {
    const short = new Intl.DateTimeFormat(getIntlLocale(), { weekday: 'narrow' })
    const long = new Intl.DateTimeFormat(getIntlLocale(), { weekday: 'long' })
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(2024, 0, 1 + i)
      return { short: short.format(d), long: long.format(d) }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locale])
  const hello = name ? t('home.greetingName', { greeting: greeting(), name }) : greeting()
  const year = new Date().getFullYear()

  return (
    <div className="screen">
      <div className="home-top">
        <label className="search-field">
          <Search />
          <input
            placeholder={t('home.search')}
            aria-label={t('home.search')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <div className="spacer" />
        <span className="t-body-s c-secondary">
          {t('home.myLibrary')} &nbsp;/&nbsp; {year}
        </span>
        <button className="btn btn-secondary" onClick={() => void importFolder()}>
          <FolderOpen /> {t('shell.importFolder')}
        </button>
        <button className="btn btn-primary" onClick={() => void importFiles()}>
          <FolderPlus /> {t('shell.openPdf')}
        </button>
      </div>

      {!list.length ? (
        <div className="card empty" style={{ flex: 1 }}>
          <h1 className="t-display-xl" style={{ color: 'var(--text-primary)', margin: 0 }}>
            {hello}
          </h1>
          <p className="t-body-m" style={{ maxWidth: 520 }}>
            {t('home.empty.intro')}
          </p>
          <div className="row">
            <button className="btn btn-primary" onClick={() => void importFiles()}>
              <FolderPlus /> {t('shell.openPdf')}
            </button>
            <button className="btn btn-secondary" onClick={() => void importFolder()}>
              <FolderOpen /> {t('home.empty.importFolder')}
            </button>
          </div>
          <p className="t-body-s c-tertiary">{t('home.empty.drag')}</p>
        </div>
      ) : (
        <>
          <div className="home-grid">
            <section className="card hero">
              <div className="col" style={{ gap: 6 }}>
                <h1 className="t-display-xl" style={{ margin: 0 }}>
                  {hello}
                </h1>
                <p className="t-body-m c-secondary" style={{ margin: 0 }}>
                  {current?.position && current.position.page > 1
                    ? t('home.resume', {
                        page: current.position.page,
                        title: current.title,
                        when: relativeTime(current.position.updatedAt)
                      })
                    : t('home.pickBook')}
                </p>
              </div>
              {current && (
                <div className="hero-book">
                  <BookCover doc={current} width={150} height={218} onClick={() => openBook(current.id)} />
                  <div className="hero-info">
                    <span className="t-label-s c-ink">{current.position ? t('home.continueReading') : t('home.startReading')}</span>
                    <div>
                      <div className="t-display-l">{current.title}</div>
                      <div className="t-body-s c-secondary">
                        {current.author ?? t('shell.unknownAuthor')}
                        {current.pageCount ? ` · ${t('home.pages', { count: current.pageCount })}` : ''}
                      </div>
                    </div>
                    <div className="row" style={{ marginTop: 'auto' }}>
                      <Progress value={progressOf(current)} width={300} />
                      <span className="t-label-m c-secondary">
                        {current.position
                          ? t('shell.pageOf', { page: current.position.page, total: current.pageCount ?? '?' })
                          : t('home.notStarted')}{' '}
                        ·{' '}
                        {Math.round(progressOf(current) * 100)}%
                      </span>
                    </div>
                    <div className="row" style={{ gap: 10 }}>
                      <button className="btn btn-primary" onClick={() => openBook(current.id)}>
                        <BookOpen />
                        {current.position && current.position.page > 1
                          ? t('home.continueFrom', { page: current.position.page })
                          : t('home.beginReading')}
                      </button>
                      <button className="btn btn-secondary" onClick={() => openBook(current.id)} title={t('home.listenHint')}>
                        <Headphones /> {t('home.listen')}
                      </button>
                      {current.position && current.position.page > 1 && (
                        <button className="btn btn-ghost" onClick={() => openBook(current.id, 1)}>
                          <RotateCcw /> {t('home.backToStart')}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </section>

            <div className="col" style={{ gap: 24 }}>
              <section className="card">
                <div className="card-header">
                  <span className="t-label-s">{t('home.upNext')}</span>
                  <div className="spacer" />
                  <button className="icon-btn sm" aria-label={t('home.viewLibrary')} onClick={() => go({ name: 'library' })}>
                    <ArrowUpRight />
                  </button>
                </div>
                {next.length ? (
                  <>
                    <div className="shelf">
                      {next.map((d) => (
                        <BookCover
                          key={d.id}
                          doc={d}
                          width={d.id === nextSel?.id ? 66 : 60}
                          height={d.id === nextSel?.id ? 96 : 88}
                          className={d.id === nextSel?.id ? 'sel' : ''}
                          onClick={() => (d.id === nextSel?.id ? openBook(d.id) : setSelNext(d.id))}
                        />
                      ))}
                    </div>
                    {nextSel && (
                      <div style={{ marginTop: 14 }}>
                        <div className="t-heading-m" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {nextSel.title}
                        </div>
                        <div className="t-body-s c-secondary">
                          {nextSel.author ?? t('shell.unknownAuthor')}
                          {nextSel.pageCount ? ` · ${t('home.pagesShort', { count: nextSel.pageCount })}` : ''} ·{' '}
                          {docState(nextSel) === 'new'
                            ? t('home.notStarted')
                            : t('home.percentRead', { pct: Math.round(progressOf(nextSel) * 100) })}
                        </div>
                      </div>
                    )}
                  </>
                ) : (
                  <p className="t-body-s c-secondary">{t('home.shelfEmpty')}</p>
                )}
              </section>

              <section className="card">
                <div className="card-header">
                  <span className="t-label-s">{t('home.week')}</span>
                  <div className="spacer" />
                  <button className="icon-btn sm" aria-label={t('home.viewStats')} onClick={() => go({ name: 'stats' })}>
                    <ArrowUpRight />
                  </button>
                </div>
                <div className="row" style={{ alignItems: 'flex-end' }}>
                  <div className="week-bars">
                    {days.map((d, i) => {
                      const s = stats?.week[i]?.seconds ?? 0
                      const future = i > todayIdx
                      return (
                        <div key={i} className={`day ${i === todayIdx ? 'today' : ''}`} title={`${d.long}: ${duration(s)}`}>
                          {i === todayIdx && s > 0 && <span className="t-label-m c-ink">{duration(s)}</span>}
                          <div
                            className="bar"
                            style={{
                              height: Math.max(8, (s / maxSec) * 84),
                              background: future || !s ? 'var(--border-default)' : i === todayIdx ? 'var(--accent-primary)' : undefined
                            }}
                          />
                          {d.short}
                        </div>
                      )
                    })}
                  </div>
                  <div className="spacer" />
                  <div className="col" style={{ alignItems: 'flex-end', gap: 8 }}>
                    <span className="t-body-s c-secondary">
                      {t('home.goalPercent', {
                        pct: stats ? Math.round((stats.finishedThisYear / stats.yearlyGoal) * 100) : 0,
                        year
                      })}
                    </span>
                    <div className="goal-grid">
                      {Array.from({ length: Math.min(25, stats?.yearlyGoal ?? 12) }, (_, i) => (
                        <span key={i} className={i < (stats?.finishedThisYear ?? 0) ? 'on' : ''} />
                      ))}
                    </div>
                    <span className="t-label-m">
                      {t('home.goalBooks', { done: stats?.finishedThisYear ?? 0, count: stats?.yearlyGoal ?? 12 })}
                    </span>
                  </div>
                </div>
              </section>
            </div>
          </div>

          <div className="home-grid">
            <section className="card">
              <div className="card-header">
                <span className="t-label-s">{query ? t('home.resultsFor', { query }) : t('nav.library')}</span>
                <div className="spacer" />
                <button className="link" onClick={() => go({ name: 'library' })}>
                  {t('home.viewAll', { count: list.length })}
                </button>
              </div>
              <div className="book-strip">
                {filtered.slice(0, 8).map((d) => {
                  const st = docState(d)
                  return (
                    <button key={d.id} className="book-tile" onClick={() => openBook(d.id)}>
                      <BookCover doc={d} width={86} height={124} />
                      <span className="name">{d.title}</span>
                      <span className="row" style={{ gap: 8 }}>
                        {st === 'reading' && <Progress value={progressOf(d)} width={56} height={4} />}
                        <span className={`t-body-s ${st === 'done' ? 'c-success' : 'c-tertiary'}`}>
                          {st === 'done' ? t('home.statusDone') : st === 'new' ? t('home.statusNew') : `${Math.round(progressOf(d) * 100)}%`}
                        </span>
                      </span>
                    </button>
                  )
                })}
              </div>
            </section>

            <section className="card">
              <div className="card-header">
                <span className="t-label-s">{t('home.savedWords')}</span>
                <div className="spacer" />
                <button className="link" onClick={() => go({ name: 'saved', tab: 'words' })}>
                  {t('home.viewAllWords', { count: vocab?.length ?? 0 })}
                </button>
              </div>
              <div className="col" style={{ gap: 10 }}>
                {vocab?.length ? (
                  vocab.slice(0, 2).map((v) => (
                    <div key={v.id} className="word-row" role="button" tabIndex={0} onClick={() => go({ name: 'saved', tab: 'words', term: v.term })}>
                      <div className="col" style={{ flex: 1, minWidth: 0, gap: 2 }}>
                        <div className="row" style={{ gap: 8, alignItems: 'baseline' }}>
                          <span className="term">{v.term}</span>
                          <span className="t-body-s c-tertiary">{v.ipa}</span>
                        </div>
                        <span className="t-body-s c-secondary meaning">{v.translation ?? v.entry?.meanings[0]?.definitions[0]?.definition}</span>
                      </div>
                      {v.occurrences[0]?.page && <span className="t-body-s c-tertiary">{t('home.pageShort', { page: v.occurrences[0].page })}</span>}
                      <button
                        className="play"
                        aria-label={t('home.listenWord', { word: v.term })}
                        onClick={(e) => {
                          e.stopPropagation()
                          pronounce(v.entry, v.term, 'us')
                        }}
                      >
                        <Volume2 />
                      </button>
                    </div>
                  ))
                ) : (
                  <p className="t-body-s c-secondary" style={{ margin: 0 }}>
                    {t('home.wordsEmpty')}
                  </p>
                )}
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  )
}
