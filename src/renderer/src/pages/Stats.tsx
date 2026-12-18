import { BookOpen, Clock, Flame, Languages, Target } from 'lucide-react'
import type { Doc } from '@shared/types'
import { useApp } from '../app-context'
import { Progress } from '../components/BookCover'
import { useQuery } from '../lib/store'
import { docState, duration, progressOf } from '../lib/format'

const DAYS = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom']

export function Stats({ docs }: { docs: Doc[] | undefined }): React.ReactNode {
  const { openBook } = useApp()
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
  const fmt = (d: Date): string => d.toLocaleDateString('pt-BR', { day: 'numeric', month: 'long' })

  const kpis = [
    {
      icon: <Clock />,
      label: 'Tempo de leitura',
      value: duration(s.weekSeconds),
      sub: delta == null ? 'primeira semana registrada' : `${delta >= 0 ? '+' : ''}${delta}% vs. semana passada`,
      good: delta != null && delta >= 0
    },
    { icon: <BookOpen />, label: 'Páginas lidas', value: String(s.weekPages), sub: `≈ ${Math.round(s.weekPages / Math.max(1, todayIdx + 1))} por dia` },
    { icon: <Flame />, label: 'Sequência', value: `${s.streak} ${s.streak === 1 ? 'dia' : 'dias'}`, sub: `Seu recorde: ${s.bestStreak} dias` },
    { icon: <Languages />, label: 'Palavras novas', value: String(s.wordsThisWeek), sub: `${s.vocab.known} já dominadas no total` }
  ]

  return (
    <div className="screen">
      <div className="col" style={{ gap: 4 }}>
        <h1 className="t-display-xl" style={{ margin: 0 }}>
          Estatísticas
        </h1>
        <span className="t-body-m c-secondary">
          Semana de {fmt(monday)} a {fmt(sunday)}
        </span>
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
              Minutos por dia
            </span>
            <span className="legend">
              <i style={{ background: 'var(--accent-primary)' }} /> Hoje
            </span>
            <span className="legend">
              <i style={{ background: 'var(--bg-inverse)' }} /> Dias anteriores
            </span>
            <span className="legend">
              <i style={{ height: 2, width: 14, background: 'var(--text-tertiary)' }} /> Meta: {s.dailyGoalMinutes} min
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
                    title={`${DAYS[i]}: ${duration(d.seconds)} · ${d.pages} págs`}
                  />
                  <span className={`t-label-m ${i === todayIdx ? '' : 'c-tertiary'}`} style={{ position: 'absolute', bottom: 0 }}>
                    {DAYS[i]}
                  </span>
                </div>
              )
            })}
          </div>
        </section>

        <section className="card" style={{ padding: '24px 28px' }}>
          <div className="row" style={{ marginBottom: 16 }}>
            <span className="t-heading-m" style={{ flex: 1 }}>
              Meta de {new Date().getFullYear()}
            </span>
            <Target size={18} color="var(--accent-ink)" />
          </div>
          <div className="row" style={{ alignItems: 'flex-end', gap: 20 }}>
            <div className="big-goal">
              {Array.from({ length: Math.min(30, s.yearlyGoal) }, (_, i) => (
                <span key={i} className={i < s.finishedThisYear ? 'on' : ''} />
              ))}
            </div>
            <div className="col" style={{ gap: 6 }}>
              <div className="row" style={{ gap: 8, alignItems: 'baseline' }}>
                <span className="t-display-l">{s.finishedThisYear}</span>
                <span className="t-body-m c-secondary">de {s.yearlyGoal} livros</span>
              </div>
              <span className="t-body-s c-secondary">Ajuste a meta em Ajustes.</span>
            </div>
          </div>
        </section>
      </div>

      <div className="home-grid">
        <section className="card" style={{ padding: '24px 28px' }}>
          <div className="t-heading-m" style={{ marginBottom: 16 }}>
            Livros em andamento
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
                      {d.position?.page}/{d.pageCount} · {sec ? `${duration(sec)} esta semana` : 'sem leitura esta semana'}
                    </span>
                  </button>
                )
              })
            ) : (
              <span className="t-body-s c-secondary">Nenhum livro em andamento.</span>
            )}
          </div>
        </section>

        <section className="card" style={{ padding: '24px 28px' }}>
          <div className="t-heading-m" style={{ marginBottom: 16 }}>
            Vocabulário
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
                  <i style={{ background: 'var(--accent-primary)' }} /> Novas {s.vocab.new}
                </span>
                <span className="legend">
                  <i style={{ background: 'var(--accent-ink)' }} /> Aprendendo {s.vocab.learning}
                </span>
                <span className="legend">
                  <i style={{ background: 'var(--status-success)' }} /> Dominadas {s.vocab.known}
                </span>
              </div>
            </div>
          ) : (
            <span className="t-body-s c-secondary">As palavras que você salvar aparecem aqui.</span>
          )}
        </section>
      </div>
    </div>
  )
}
