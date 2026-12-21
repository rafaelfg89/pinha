/** B01 · Visão geral. */

import { useState } from 'react'
import { BarList, Funnel, LineChart, StatTile } from '../components/charts.tsx'
import { PeriodPicker, Status } from '../components/PeriodPicker.tsx'
import { formatDate, formatDecimal, formatInt, formatPercent, label } from '../lib/format.ts'
import { fetchOverview, type Days } from '../lib/metrics.ts'
import { useLoad } from '../lib/useLoad.ts'

export function Overview() {
  const [days, setDays] = useState<Days>(30)
  const { data, error, loading } = useLoad(() => fetchOverview(days), [days])

  return (
    <section className="page">
      <header className="page__head">
        <div>
          <h1 className="page__title">Visão geral</h1>
          <p className="page__lede">Só de quem aceitou as estatísticas. Instalações contam por pseudônimo, nunca por pessoa.</p>
        </div>
        <PeriodPicker value={days} onChange={setDays} />
      </header>
      <Status loading={loading && !data} error={error} />
      {data && (
        <>
          <div className="grid">
            <StatTile label="Leitores ativos hoje" value={formatInt(data.activeReaders.day)} hint={`${formatInt(data.activeReaders.week)} na semana · ${formatInt(data.activeReaders.month)} no mês`} />
            <StatTile label="Retomadas certas" value={formatPercent(data.resumeAccuracy)} hint="Aberturas que retomaram e não voltaram ao início" />
            <StatTile label="Palavras por leitor" value={formatDecimal(data.wordsPerReader)} hint={`Consultas no período de ${days} dias`} />
            <StatTile label="Assinantes" value={formatInt(data.subscribers)} hint="Pinha Nuvem, assinatura viva" />
          </div>
          <div className="block">
            <h2 className="block__title">Leitores ativos por dia</h2>
            <LineChart
              unit="leitores"
              formatX={formatDate}
              series={[{ key: 'readers', label: 'Leitores', color: 'var(--series-1)', points: data.series.map((s) => ({ x: s.day, y: s.readers })) }]}
            />
          </div>
          <div className="grid grid--2">
            <div className="block">
              <h2 className="block__title">Funil de ativação</h2>
              <p className="block__note">Instalações novas no período. Cada passo conta só quem passou pelos anteriores.</p>
              <Funnel unit="instalações" steps={data.funnel.map((f) => ({ key: f.step, label: label(f.step), value: f.installs }))} />
            </div>
            <div className="block">
              <h2 className="block__title">Formatos abertos</h2>
              <BarList valueLabel="aberturas" rows={data.formats.map((f) => ({ key: f.format, label: (f.format ?? '—').toUpperCase(), value: f.opens }))} />
            </div>
          </div>
          <div className="block">
            <h2 className="block__title">Recursos mais usados</h2>
            <p className="block__note">Instalações que usaram cada recurso pelo menos uma vez.</p>
            <BarList
              valueLabel="instalações"
              rows={data.features.map((f) => ({ key: f.name, label: label(f.name), value: f.installs, hint: `${formatInt(f.count)} vezes no total` }))}
            />
          </div>
        </>
      )}
    </section>
  )
}
