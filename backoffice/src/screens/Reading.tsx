/**
 * B07 · Leitura: o que e quanto se lê, somado.
 *
 * Única tela com título de livro, e só de livro com o mínimo de leitores que a
 * API define (`minGroup`): abaixo disso o número falaria de alguém.
 */

import { useState } from 'react'
import { BarList, StatTile } from '../components/charts.tsx'
import { PeriodPicker, Status } from '../components/PeriodPicker.tsx'
import { formatDecimal, formatInt, formatPercent, plural } from '../lib/format.ts'
import { fetchReading, type Days } from '../lib/metrics.ts'
import { useLoad } from '../lib/useLoad.ts'

const average = (v: number | null, unit = '') => (v === null ? '—' : `${formatDecimal(v)}${unit}`)

export function Reading() {
  const [days, setDays] = useState<Days>(30)
  const { data, error, loading } = useLoad(() => fetchReading(days), [days])

  return (
    <section className="page">
      <header className="page__head">
        <div>
          <h1 className="page__title">Leitura</h1>
          <p className="page__lede">Só contas que aceitaram os termos e mantêm o compartilhamento ligado. Tudo somado, nunca por pessoa.</p>
        </div>
        <PeriodPicker value={days} onChange={setDays} />
      </header>
      <Status loading={loading && !data} error={error} />
      {data && (
        <>
          {data.accounts < data.minGroup && (
            <p className="note" role="status">
              As médias aparecem a partir de {data.minGroup} contas. Neste período, {plural(data.accounts, 'conta compartilha', 'contas compartilham')} hábitos.
            </p>
          )}
          <div className="grid">
            <StatTile label="Tempo médio por dia de leitura" value={average(data.averages.minutesPerActiveDay, ' min')} hint={`${plural(data.accounts, 'conta', 'contas')} no período`} />
            <StatTile label="Dias lidos em 30" value={average(data.averages.activeDays30)} hint="Média por conta, dias com pelo menos 1 minuto" />
            <StatTile label="Livros por conta" value={average(data.averages.books)} hint="Digitais e de papel" />
            <StatTile label="Concluídos no ano" value={average(data.averages.booksFinishedYear)} hint="Média por conta" />
          </div>
          <div className="grid grid--2">
            <div className="block">
              <h2 className="block__title">Quantos livros cada conta tem</h2>
              <BarList valueLabel="contas" rows={data.booksPerAccount.map((b) => ({ key: b.key, label: `${b.key} livros`, value: b.accounts }))} />
            </div>
            <div className="block">
              <h2 className="block__title">Minutos por dia de leitura</h2>
              <BarList valueLabel="contas" rows={data.minutesPerActiveDay.map((b) => ({ key: b.key, label: `${b.key} min`, value: b.accounts }))} />
            </div>
          </div>
          <div className="block">
            <h2 className="block__title">Livros mais lidos</h2>
            <p className="block__note">
              Só livros com {data.minGroup} leitores ou mais.
              {data.booksBelowMinimum > 0 && ` ${plural(data.booksBelowMinimum, 'livro ficou', 'livros ficaram')} de fora por ter menos.`}
            </p>
            {data.topBooks.length === 0 ? (
              <p className="note empty">Nenhum livro chegou a {data.minGroup} leitores no período.</p>
            ) : (
              <table className="table">
                <thead>
                  <tr>
                    <th>Livro</th><th>Autor</th><th className="num">Leitores</th><th className="num">Concluíram</th><th className="num">Em papel</th><th className="num">Andamento médio</th><th className="num">Tempo médio</th>
                  </tr>
                </thead>
                <tbody>
                  {data.topBooks.map((b) => (
                    <tr key={`${b.title}:${b.author}`}>
                      <td>{b.title}</td>
                      <td>{b.author ?? '—'}</td>
                      <td className="num">{formatInt(b.readers)}</td>
                      <td className="num">{formatInt(b.finished)}</td>
                      <td className="num">{formatInt(b.paper)}</td>
                      <td className="num">{formatPercent(b.avgProgress / 100)}</td>
                      <td className="num">{formatInt(b.avgMinutes)} min</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}
    </section>
  )
}
