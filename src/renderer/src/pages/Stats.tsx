import { BookOpen, ChevronLeft, Clock, Flame, Languages, Target } from 'lucide-react'
import { streakTexts } from '@shared/streak'
import type { Doc } from '@shared/types'
import { useApp } from '../app-context'
import { Progress } from '../components/BookCover'
import { StreakDays } from '../components/StreakDays'
import { useQuery } from '../lib/store'
import { docState, duration, plural, progressOf } from '../lib/format'
import { getIntlLocale, useI18n } from '../i18n'
import forestArt from '../assets/illustrations/forest-books.webp'

/** Nome do dia da semana no idioma do app ("Seg", "Mon", "Lun"), a partir de "YYYY-MM-DD". */
function weekday(day: string, style: 'short' | 'long'): string {
  const s = new Date(day + 'T12:00:00').toLocaleDateString(getIntlLocale(), { weekday: style }).replace(/\.$/, '')
  return s.charAt(0).toLocaleUpperCase(getIntlLocale()) + s.slice(1)
}

export function Stats({ docs }: { docs: Doc[] | undefined }): React.ReactNode {
  const { openBook, go } = useApp()
  const { t } = useI18n()
  const { data: s } = useQuery('stats', () => window.folio.stats.summary())
  if (!s) return <div className="screen" />

  const todayIdx = (new Date().getDay() + 6) % 7
  const goalSec = s.dailyGoalMinutes * 60
  const max = Math.max(goalSec * 1.4, ...s.week.map((d) => d.seconds), 60)
  const delta = s.lastWeekSeconds ? Math.round(((s.weekSeconds - s.lastWeekSeconds) / s.lastWeekSeconds) * 100) : null
  const reading = (docs ?? []).filter((d) => docState(d) === 'reading').slice(0, 5)
  const vocabTotal = s.vocab.new + s.vocab.learning + s.vocab.known
  const monday = new Date(s.week[0].day + 'T12:00:00')
  const sunday = new Date(s.week[6].day + 'T12:00:00')
  const fmt = (d: Date): string => d.toLocaleDateString(getIntlLocale(), { day: 'numeric', month: 'long' })

  const streak = streakTexts(s.streak)

  const kpis = [
    {
      icon: <Clock strokeWidth={2} />,
      label: t('stats.kpi.time'),
      value: duration(s.weekSeconds),
      sub: delta == null ? t('stats.kpi.timeFirstWeek') : t('stats.kpi.timeDelta', { delta: `${delta >= 0 ? '+' : ''}${delta}` }),
      good: delta != null && delta >= 0
    },
    {
      icon: <BookOpen strokeWidth={2} />,
      label: t('stats.kpi.pages'),
      value: String(s.weekPages),
      sub: t('stats.kpi.pagesPerDay', { count: Math.round(s.weekPages / Math.max(1, todayIdx + 1)) })
    },
    {
      icon: <Flame strokeWidth={2} />,
      label: t('stats.kpi.streak'),
      value: plural(s.streak.current, 'stats.kpi.streakDays'),
      sub: plural(s.streak.best, 'stats.kpi.best')
    },
    {
      icon: <Languages strokeWidth={2} />,
      label: t('stats.kpi.words'),
      value: String(s.wordsThisWeek),
      sub: t('stats.kpi.wordsKnown', { count: s.vocab.known })
    }
  ]

  return (
    <div className="screen">
      <div className="screen-head">
        <div className="titles">
          <button className="back-link" onClick={() => go({ name: 'home' })}>
            <ChevronLeft strokeWidth={2} aria-hidden />
            {t('nav.home')}
          </button>
          <h1 className="t-h1">{t('stats.title')}</h1>
          <span className="t-hand c-ember">{t('stats.weekRange', { from: fmt(monday), to: fmt(sunday) })}</span>
        </div>
      </div>

      <div className="kpis">
        {kpis.map((k) => (
          <div key={k.label} className="card kpi">
            <div className="row" style={{ gap: 8 }}>
              <span className="ic" aria-hidden>
                {k.icon}
              </span>
              <span className="t-label c-secondary">{k.label}</span>
            </div>
            <span className="t-h1">{k.value}</span>
            <span className={`t-caption ${k.good ? 'c-success' : 'c-secondary'}`}>{k.sub}</span>
          </div>
        ))}
      </div>

      <section className="card streak-card">
        <div className="col" style={{ gap: 8, flex: 1 }}>
          <h2 className="t-h2">{t(streak.title.key, { count: streak.title.count })}</h2>
          <p className="t-hand c-ember">{t(streak.line.key, { count: streak.line.count })}</p>
          <p className="t-label c-secondary">{t('streak.next', { count: s.streak.next })}</p>
        </div>
        <StreakDays streak={s.streak} weeks={5} label={t('streak.monthLabel', { count: s.streak.calendar.filter((d) => d.read).length })} />
      </section>

      <div className="two-col">
        <section className="card-forest">
          <div className="row" style={{ marginBottom: 16, flexWrap: 'wrap' }}>
            <h2 className="t-h2" style={{ flex: 1 }}>
              {t('stats.chart.title')}
            </h2>
            <span className="legend">
              <i style={{ background: 'var(--ember)' }} /> {t('stats.chart.today')}
            </span>
            <span className="legend">
              <i style={{ background: 'var(--paper-sage)' }} /> {t('stats.chart.previous')}
            </span>
            <span className="legend">
              <i style={{ height: 2, width: 14, background: 'currentColor' }} /> {t('stats.chart.goal', { minutes: s.dailyGoalMinutes })}
            </span>
          </div>
          <div className="chart">
            <div className="goal" style={{ bottom: 28 + (goalSec / max) * 192 }} />
            {s.week.map((d, i) => {
              const h = (d.seconds / max) * 192
              return (
                <div key={d.day} className="col">
                  {d.seconds > 0 && <span className="t-label">{Math.round(d.seconds / 60)}</span>}
                  <div
                    className={`b ${i === todayIdx ? 'today' : ''} ${!d.seconds && i !== todayIdx ? 'zero' : ''}`}
                    style={{ height: Math.max(4, h) }}
                    title={t('stats.chart.barTitle', { day: weekday(d.day, 'long'), time: duration(d.seconds), count: d.pages })}
                  />
                  <span className="t-label" style={{ position: 'absolute', bottom: 0, fontWeight: i === todayIdx ? 700 : 500 }}>
                    {weekday(d.day, 'short')}
                  </span>
                </div>
              )
            })}
          </div>
        </section>

        <section className="card">
          <div className="row" style={{ marginBottom: 16 }}>
            <h2 className="t-h2" style={{ flex: 1 }}>
              {t('stats.year.title', { year: new Date().getFullYear() })}
            </h2>
            <Target size={22} color="var(--ember)" aria-hidden />
          </div>
          <div className="row" style={{ alignItems: 'flex-end', gap: 20, flexWrap: 'wrap' }}>
            <div className="big-goal" role="img" aria-label={t('stats.year.label', { done: s.finishedThisYear, goal: s.yearlyGoal })}>
              {Array.from({ length: Math.min(30, s.yearlyGoal) }, (_, i) => (
                <span key={i} className={i < s.finishedThisYear ? 'on' : ''} />
              ))}
            </div>
            <div className="col" style={{ gap: 6 }}>
              <div className="row" style={{ gap: 8, alignItems: 'baseline' }}>
                <span className="t-display">{s.finishedThisYear}</span>
                <span className="t-body c-secondary">{t('stats.year.books', { goal: s.yearlyGoal })}</span>
              </div>
              <button className="link" style={{ alignSelf: 'flex-start' }} onClick={() => go({ name: 'finished' })}>
                {t('library.finishedLink')}
              </button>
            </div>
          </div>
        </section>
      </div>

      <div className="two-col">
        <section className="card">
          <h2 className="t-h2" style={{ marginBottom: 12 }}>
            {t('stats.reading.title')}
          </h2>
          <div className="col" style={{ gap: 4 }}>
            {reading.length ? (
              reading.map((d) => {
                const sec = s.perBook.find((b) => b.documentId === d.id)?.seconds ?? 0
                return (
                  <button key={d.id} className="book-row" onClick={() => openBook(d.id)}>
                    <span className="col" style={{ minWidth: 0 }}>
                      <span className="t-label ellipsis">{d.title}</span>
                      <span className="t-caption c-secondary ellipsis">
                        {t('shell.pageOf', { page: d.position?.page ?? 1, total: d.pageCount ?? '?' })} ·{' '}
                        {sec ? t('stats.reading.thisWeek', { time: duration(sec) }) : t('stats.reading.noneThisWeek')}
                      </span>
                    </span>
                    <Progress value={progressOf(d)} width="100%" />
                    <span className="t-label c-ember">{Math.round(progressOf(d) * 100)}%</span>
                  </button>
                )
              })
            ) : (
              <span className="t-body c-secondary">{t('stats.reading.empty')}</span>
            )}
          </div>
        </section>

        <section className="card">
          <h2 className="t-h2" style={{ marginBottom: 16 }}>
            {t('stats.vocab.title')}
          </h2>
          {vocabTotal ? (
            <div className="col" style={{ gap: 14 }}>
              <div className="stack" aria-hidden>
                <div style={{ flex: s.vocab.new || 0.0001, background: 'var(--paper-butter)' }} />
                <div style={{ flex: s.vocab.learning || 0.0001, background: 'var(--ember)' }} />
                <div style={{ flex: s.vocab.known || 0.0001, background: 'var(--status-success)' }} />
              </div>
              <div className="row" style={{ gap: 14, flexWrap: 'wrap' }}>
                <span className="legend">
                  <i style={{ background: 'var(--paper-butter)' }} /> {t('stats.vocab.new', { count: s.vocab.new })}
                </span>
                <span className="legend">
                  <i style={{ background: 'var(--ember)' }} /> {t('stats.vocab.learning', { count: s.vocab.learning })}
                </span>
                <span className="legend">
                  <i style={{ background: 'var(--status-success)' }} /> {t('stats.vocab.known', { count: s.vocab.known })}
                </span>
              </div>
            </div>
          ) : (
            <div className="row" style={{ alignItems: 'center', gap: 16 }}>
              <img className="art" src={forestArt} alt="" width={96} height={96} />
              <span className="t-body c-secondary">{t('stats.vocab.empty')}</span>
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
