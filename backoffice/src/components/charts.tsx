/**
 * Os gráficos do backoffice, em HTML e SVG puros — sem biblioteca.
 *
 * As regras vêm da skill de visualização, e cada uma tem um porquê:
 * - uma série, uma cor (`--series-1`); várias, na ordem fixa das séries, e a
 *   cor acompanha a entidade, nunca a posição;
 * - barras finas, ponta de dados arredondada, encostadas na linha de base;
 * - toda marca tem dica no passar do mouse, com o número exato;
 * - todo gráfico tem "Ver como tabela": cor nunca é o único canal.
 */

import { useState, type ReactNode } from 'react'
import { formatInt, formatPercent } from '../lib/format.ts'
import './charts.css'

export function StatTile(props: { label: string; value: string; hint?: string }) {
  return (
    <div className="block stat">
      <span className="stat__label">{props.label}</span>
      <span className="stat__value">{props.value}</span>
      {props.hint && <span className="note">{props.hint}</span>}
    </div>
  )
}

/** A tabela por trás de todo gráfico. Fechada por padrão; o leitor de tela a alcança. */
export function TableView(props: { columns: string[]; rows: Array<Array<string | number>> }) {
  return (
    <details className="tableview">
      <summary>Ver como tabela</summary>
      <table className="table">
        <thead>
          <tr>
            {props.columns.map((c, i) => (
              <th key={c} className={i > 0 ? 'num' : undefined}>{c}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {props.rows.map((row, r) => (
            <tr key={r}>
              {row.map((cell, i) => (
                <td key={i} className={i > 0 ? 'num' : undefined}>
                  {typeof cell === 'number' ? formatInt(cell) : cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  )
}

export function Empty(props: { children?: ReactNode }) {
  return <p className="note empty">{props.children ?? 'Sem dados no período.'}</p>
}

type BarRow = { key: string; label: string; value: number; display?: string; hint?: string }

/**
 * Barras horizontais de uma série. O valor vai escrito na ponta (rótulo
 * direto), e a dica traz a parte do total.
 */
export function BarList(props: { rows: BarRow[]; valueLabel: string; caption?: string }) {
  const [hover, setHover] = useState<string | null>(null)
  const max = Math.max(1, ...props.rows.map((r) => r.value))
  const total = props.rows.reduce((a, r) => a + r.value, 0)
  if (props.rows.length === 0) return <Empty />

  return (
    <figure className="chart">
      {props.caption && <figcaption className="note">{props.caption}</figcaption>}
      <ul className="bars" role="list">
        {props.rows.map((r) => (
          <li
            key={r.key}
            className="bars__row"
            data-active={hover === r.key}
            onMouseEnter={() => setHover(r.key)}
            onMouseLeave={() => setHover(null)}
            onFocus={() => setHover(r.key)}
            onBlur={() => setHover(null)}
            tabIndex={0}
            aria-label={`${r.label}: ${r.display ?? formatInt(r.value)} ${props.valueLabel}`}
          >
            <span className="bars__label">{r.label}</span>
            <span className="bars__track">
              <span className="bars__bar" style={{ width: `${(r.value / max) * 100}%` }} />
            </span>
            <span className="bars__value num">{r.display ?? formatInt(r.value)}</span>
            {hover === r.key && (
              <span className="tip" role="tooltip">
                <strong>{r.label}</strong>
                <span className="num">
                  {r.display ?? formatInt(r.value)} {props.valueLabel}
                  {total > 0 && !r.display ? ` · ${formatPercent(r.value / total)} do total` : ''}
                </span>
                {r.hint && <span>{r.hint}</span>}
              </span>
            )}
          </li>
        ))}
      </ul>
      <TableView columns={['', props.valueLabel]} rows={props.rows.map((r) => [r.label, r.display ?? r.value])} />
    </figure>
  )
}

/** Funil: cada passo como barra do primeiro, e a conversão do passo anterior. */
export function Funnel(props: { steps: Array<{ key: string; label: string; value: number }>; unit: string }) {
  if (props.steps.length === 0 || props.steps[0]!.value === 0) return <Empty />
  const first = props.steps[0]!.value
  return (
    <BarList
      valueLabel={props.unit}
      rows={props.steps.map((s, i) => ({
        key: s.key,
        label: s.label,
        value: s.value,
        display: `${formatInt(s.value)} · ${formatPercent(s.value / first)}`,
        hint: i > 0 && props.steps[i - 1]!.value > 0 ? `${formatPercent(s.value / props.steps[i - 1]!.value)} do passo anterior` : undefined,
      }))}
    />
  )
}

type Series = { key: string; label: string; color: string; points: Array<{ x: string; y: number }> }

/**
 * Linhas no tempo, com uma régua vertical e dica no passar do mouse. Um eixo
 * só, sempre: duas grandezas de escala diferente viram dois gráficos.
 */
export function LineChart(props: { series: Series[]; unit: string; formatX: (x: string) => string }) {
  const [hoverIndex, setHoverIndex] = useState<number | null>(null)
  const xs = [...new Set(props.series.flatMap((s) => s.points.map((p) => p.x)))].sort()
  if (xs.length < 2) return <Empty />

  const W = 640
  const H = 220
  const pad = { l: 44, r: 96, t: 12, b: 28 }
  const maxY = Math.max(1, ...props.series.flatMap((s) => s.points.map((p) => p.y)))
  const niceMax = Math.ceil(maxY / 5) * 5 || 5
  const x = (i: number) => pad.l + (i / (xs.length - 1)) * (W - pad.l - pad.r)
  const y = (v: number) => pad.t + (1 - v / niceMax) * (H - pad.t - pad.b)
  const ticks = [0, niceMax / 2, niceMax]
  const valueAt = (s: Series, i: number) => s.points.find((p) => p.x === xs[i])?.y ?? 0
  const labelEvery = Math.ceil(xs.length / 6)

  return (
    <figure className="chart">
      {props.series.length > 1 && (
        <div className="legend">
          {props.series.map((s) => (
            <span key={s.key} className="legend__item">
              <span className="legend__swatch" style={{ background: s.color }} />
              {s.label}
            </span>
          ))}
        </div>
      )}
      <div className="line">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label={`Série de ${xs.length} dias, em ${props.unit}`}
          onMouseLeave={() => setHoverIndex(null)}
          onMouseMove={(e) => {
            const box = e.currentTarget.getBoundingClientRect()
            const px = ((e.clientX - box.left) / box.width) * W
            const i = Math.round(((px - pad.l) / (W - pad.l - pad.r)) * (xs.length - 1))
            setHoverIndex(Math.max(0, Math.min(xs.length - 1, i)))
          }}
        >
          {ticks.map((t) => (
            <g key={t}>
              <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} stroke={t === 0 ? 'var(--axis)' : 'var(--grid)'} strokeWidth="1" />
              <text x={pad.l - 8} y={y(t) + 4} textAnchor="end" className="axis num">{formatInt(t)}</text>
            </g>
          ))}
          {xs.map((d, i) =>
            i % labelEvery === 0 ? (
              <text key={d} x={x(i)} y={H - 8} textAnchor="middle" className="axis">{props.formatX(d)}</text>
            ) : null,
          )}
          {props.series.map((s) => {
            const path = xs.map((_, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(valueAt(s, i)).toFixed(1)}`).join('')
            const last = xs.length - 1
            return (
              <g key={s.key}>
                <path d={path} fill="none" stroke={s.color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
                {/* Rótulo direto no fim da linha: a identidade não depende só da cor. */}
                <text x={x(last) + 8} y={y(valueAt(s, last)) + 4} className="axis endlabel">
                  {s.label} · {formatInt(valueAt(s, last))}
                </text>
              </g>
            )
          })}
          {hoverIndex !== null && (
            <g>
              <line x1={x(hoverIndex)} x2={x(hoverIndex)} y1={pad.t} y2={H - pad.b} stroke="var(--axis)" strokeWidth="1" />
              {props.series.map((s) => (
                <circle key={s.key} cx={x(hoverIndex)} cy={y(valueAt(s, hoverIndex))} r="4.5" fill={s.color} stroke="var(--bg-surface)" strokeWidth="2" />
              ))}
            </g>
          )}
        </svg>
        {hoverIndex !== null && (
          <div className="tip tip--line" style={{ left: `${(x(hoverIndex) / W) * 100}%` }} role="tooltip">
            <strong>{props.formatX(xs[hoverIndex]!)}</strong>
            {props.series.map((s) => (
              <span key={s.key} className="num">
                <span className="legend__swatch" style={{ background: s.color }} /> {s.label}: {formatInt(valueAt(s, hoverIndex))} {props.unit}
              </span>
            ))}
          </div>
        )}
      </div>
      <TableView
        columns={['Dia', ...props.series.map((s) => s.label)]}
        rows={xs.map((d, i) => [props.formatX(d), ...props.series.map((s) => valueAt(s, i))])}
      />
    </figure>
  )
}

/** Coortes semanais: célula na rampa sequencial, com o número escrito nela. */
export function CohortHeatmap(props: {
  cohorts: Array<{ cohort: string; size: number; retention: number[] }>
  formatCohort: (c: string) => string
}) {
  if (props.cohorts.length === 0) return <Empty />
  const weeks = Math.max(...props.cohorts.map((c) => c.retention.length))
  const steps = ['--seq-150', '--seq-250', '--seq-350', '--seq-450', '--seq-550', '--seq-650']
  const cell = (v: number) => steps[Math.min(steps.length - 1, Math.floor(v * steps.length))]!
  return (
    <figure className="chart">
      <div className="cohort" style={{ gridTemplateColumns: `auto auto repeat(${weeks}, minmax(40px, 1fr))` }}>
        <span className="cohort__head">Semana de entrada</span>
        <span className="cohort__head num">Instalações</span>
        {Array.from({ length: weeks }, (_, i) => (
          <span key={i} className="cohort__head num">S{i}</span>
        ))}
        {props.cohorts.map((c) => (
          <CohortRow key={c.cohort} cohort={c} weeks={weeks} cell={cell} formatCohort={props.formatCohort} />
        ))}
      </div>
      <TableView
        columns={['Semana', 'Instalações', ...Array.from({ length: weeks }, (_, i) => `S${i}`)]}
        rows={props.cohorts.map((c) => [props.formatCohort(c.cohort), c.size, ...c.retention.map((r) => formatPercent(r))])}
      />
    </figure>
  )
}

function CohortRow(props: {
  cohort: { cohort: string; size: number; retention: number[] }
  weeks: number
  cell: (v: number) => string
  formatCohort: (c: string) => string
}) {
  const { cohort } = props
  return (
    <>
      <span className="cohort__label">{props.formatCohort(cohort.cohort)}</span>
      <span className="cohort__label num">{formatInt(cohort.size)}</span>
      {Array.from({ length: props.weeks }, (_, i) => {
        const v = cohort.retention[i]
        if (v === undefined || (v === 0 && i > 0)) return <span key={i} className="cohort__cell cohort__cell--empty" />
        const step = props.cell(v)
        const dark = step >= '--seq-450'
        return (
          <span
            key={i}
            className="cohort__cell num"
            style={{ background: `var(${step})`, color: dark ? '#ffffff' : '#1b1a18' }}
            title={`${props.formatCohort(cohort.cohort)} · semana ${i}: ${formatPercent(v)} de ${formatInt(cohort.size)}`}
          >
            {formatPercent(v)}
          </span>
        )
      })}
    </>
  )
}
