import { BookOpen, Clock, Flame, Languages, Target } from 'lucide-react'
import type { Doc } from '@shared/types'
import { useApp } from '../app-context'
import { Progress } from '../components/BookCover'
import { useQuery } from '../lib/store'
import { docState, duration, plural, progressOf } from '../lib/format'
import { getIntlLocale, useI18n } from '../i18n'

/** Nome do dia da semana no idioma do app ("Seg", "Mon", "Lun"), a partir de "YYYY-MM-DD". */
function weekday(day: string, style: 'short' | 'long'): string {
  const s = new Date(day + 'T12:00:00').toLocaleDateString(getIntlLocale(), { weekday: style }).replace(/\.$/, '')
  return s.charAt(0).toLocaleUpperCase(getIntlLocale()) + s.slice(1)
}

export function Stats({ docs }: { docs: Doc[] | undefined }): React.ReactNode {
  const { openBook } = useApp()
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

  const kpis = [
    {
      icon: <Clock />,
      label: t('stats.kpi.time'),
      value: duration(s.weekSeconds),
      sub: delta == null ? t('stats.kpi.timeFirstWeek') : t('stats.kpi.timeDelta', { delta: `${delta >= 0 ? '+' : ''}${delta}` }),
      good: delta != null && delta >= 0
    },
    {
      icon: <BookOpen />,
      label: t('stats.kpi.pages'),
      value: String(s.weekPages),
      sub: t('stats.kpi.pagesPerDay', { count: Math.round(s.weekPages / Math.max(1, todayIdx + 1)) })
    },
    {
      icon: <Flame />,
      label: t('stats.kpi.streak'),
      value: plural(s.streak, 'stats.kpi.streakDays'),
      sub: plural(s.bestStreak, 'stats.kpi.best')
    },
    {
      icon: <Languages />,
      label: t('stats.kpi.words'),
      value: String(s.wordsThisWeek),
      sub: t('stats.kpi.wordsKnown', { count: s.vocab.known })
    }
  ]

  return (
    <div className="screen">
      <div className="col" style={{ gap: 4 }}>
        <h1 className="t-display-xl" style={{ margin: 0 }}>
          {t('stats.title')}
        </h1>
        <span className="t-body-m c-secondary">{t('stats.weekRange', { from: fmt(monday), to: fmt(sunday) })}</span>
      </div>

      <div className="kpis">
        {kpis.map((k) => (
          <div key={k.label} className="card kpi">
            <div className="row" style={{ gap: 8 }}>
              <span className="ic">{k.icon}</span>
              <span className="t-label-m c-secondary">{k.label}</span>
            </div>
            <span className="t-display-l">{k.value}</span>
            <span className={`t-body-s ${k.good ? 'c-success' : 'c-secondary'}`}>{k.sub}</span>
          </div>
        ))}
      </div>

      <div className="home-grid">
        <section className="card" style={{ padding: '24px 28px' }}>
          <div className="row" style={{ marginBottom: 16 }}>
            <span className="t-heading-m" style={{ flex: 1 }}>
              {t('stats.chart.title')}
            </span>
            <span className="legend">
              <i style={{ background: 'var(--accent-primary)' }} /> {t('stats.chart.today')}
            </span>
            <span className="legend">
              <i style={{ background: 'var(--bg-inverse)' }} /> {t('stats.chart.previous')}
            </span>
            <span className="legend">
              <i style={{ height: 2, width: 14, background: 'var(--text-tertiary)' }} />{' '}
              {t('stats.chart.goal', { minutes: s.dailyGoalMinutes })}
            </span>
          </div>
          <div className="chart">
            <div className="goal" style={{ bottom: 28 + (goalSec / max) * 192 }} />
            {s.week.map((d, i) => {
              const h = (d.seconds / max) * 192
              return (
                <div key={d.day} className="col">
                  {d.seconds > 0 && (
                    <span className={`t-label-m ${i === todayIdx ? 'c-ink' : 'c-secondary'}`}>{Math.round(d.seconds / 60)}</span>
                  )}
                  <div
                    className={`b ${i === todayIdx ? 'today' : ''} ${!d.seconds ? 'zero' : ''}`}
                    style={{ height: Math.max(4, h) }}
                    title={t('stats.chart.barTitle', { day: weekday(d.day, 'long'), time: duration(d.seconds), count: d.pages })}
                  />
                  <span className={`t-label-m ${i === todayIdx ? '' : 'c-tertiary'}`} style={{ position: 'absolute', bottom: 0 }}>
                    {weekday(d.day, 'short')}
                  </span>
                </div>
              )
            })}
          </div>
        </section>

        <section className="card" style={{ padding: '24px 28px' }}>
          <div className="row" style={{ marginBottom: 16 }}>
            <span className="t-heading-m" style={{ flex: 1 }}>
              {t('stats.year.title', { year: new Date().getFullYear() })}
            </span>
            <Target size={18} color="var(--accent-ink)" />
          </div>
          <div className="row" style={{ alignItems: 'flex-end', gap: 20 }}>
            <div
              className="big-goal"
              role="img"
              aria-label={t('stats.year.label', { done: s.finishedThisYear, goal: s.yearlyGoal })}
            >
              {Array.from({ length: Math.min(30, s.yearlyGoal) }, (_, i) => (
                <span key={i} className={i < s.finishedThisYear ? 'on' : ''} />
              ))}
            </div>
            <div className="col" style={{ gap: 6 }}>
              <div className="row" style={{ gap: 8, alignItems: 'baseline' }}>
                <span className="t-display-l">{s.finishedThisYear}</span>
                <span className="t-body-m c-secondary">{t('stats.year.books', { goal: s.yearlyGoal })}</span>
              </div>
              <span className="t-body-s c-secondary">{t('stats.year.hint')}</span>
            </div>
          </div>
        </section>
      </div>

      <div className="home-grid">
        <section className="card" style={{ padding: '24px 28px' }}>
          <div className="t-heading-m" style={{ marginBottom: 16 }}>
            {t('stats.reading.title')}
          </div>
          <div className="col" style={{ gap: 12 }}>
            {reading.length ? (
              reading.map((d) => {
                const sec = s.perBook.find((b) => b.documentId === d.id)?.seconds ?? 0
                return (
                  <button key={d.id} className="row" style={{ gap: 16, textAlign: 'left' }} onClick={() => openBook(d.id)}>
                    <span className="t-label-m" style={{ width: 220, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {d.title}
                    </span>
                    <Progress value={progressOf(d)} width={200} />
                    <span className="t-label-m c-ink" style={{ width: 40 }}>
                      {Math.round(progressOf(d) * 100)}%
                    </span>
                    <span className="spacer" />
                    <span className="t-body-s c-tertiary">
                      {d.position?.page}/{d.pageCount} · {sec ? t('stats.reading.thisWeek', { time: duration(sec) }) : t('stats.reading.noneThisWeek')}
                    </span>
                  </button>
                )
              })
            ) : (
              <span className="t-body-s c-secondary">{t('stats.reading.empty')}</span>
            )}
          </div>
        </section>

        <section className="card" style={{ padding: '24px 28px' }}>
          <div className="t-heading-m" style={{ marginBottom: 16 }}>
            {t('stats.vocab.title')}
          </div>
          {vocabTotal ? (
            <div className="col" style={{ gap: 14 }}>
              <div className="stack">
                <div style={{ flex: s.vocab.new || 0.0001, background: 'var(--accent-primary)' }} />
                <div style={{ flex: s.vocab.learning || 0.0001, background: 'var(--accent-ink)' }} />
                <div style={{ flex: s.vocab.known || 0.0001, background: 'var(--status-success)' }} />
              </div>
              <div className="row" style={{ gap: 12, flexWrap: 'wrap' }}>
                <span className="legend">
                  <i style={{ background: 'var(--accent-primary)' }} /> {t('stats.vocab.new', { count: s.vocab.new })}
                </span>
                <span className="legend">
                  <i style={{ background: 'var(--accent-ink)' }} /> {t('stats.vocab.learning', { count: s.vocab.learning })}
                </span>
                <span className="legend">
                  <i style={{ background: 'var(--status-success)' }} /> {t('stats.vocab.known', { count: s.vocab.known })}
                </span>
              </div>
            </div>
          ) : (
            <span className="t-body-s c-secondary">{t('stats.vocab.empty')}</span>
          )}
        </section>
      </div>
    </div>
  )
}
