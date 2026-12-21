/** B04 · Saúde do app. */

import { useState } from 'react'
import { BarList, StatTile } from '../components/charts.tsx'
import { PeriodPicker, Status } from '../components/PeriodPicker.tsx'
import { formatInt, label } from '../lib/format.ts'
import { fetchHealth, type Days } from '../lib/metrics.ts'
import { useLoad } from '../lib/useLoad.ts'

export function Health() {
  const [days, setDays] = useState<Days>(7)
  const { data, error, loading } = useLoad(() => fetchHealth(days), [days])

  return (
    <section className="page">
      <header className="page__head">
        <div>
          <h1 className="page__title">Saúde do app</h1>
          <p className="page__lede">Falhas por código estável. Nenhuma linha traz o livro, o arquivo ou a palavra.</p>
        </div>
        <PeriodPicker value={days} onChange={setDays} />
      </header>
      <Status loading={loading && !data} error={error} />
      {data && (
        <>
          <div className="grid">
            <StatTile label="Sincronizações" value={formatInt(data.sync.completed)} hint={`${formatInt(data.sync.failed)} falharam`} />
            <StatTile label="Sync p95" value={data.sync.p95Ms === null ? '—' : `${formatInt(Math.round(data.sync.p95Ms))} ms`} hint="Medido no servidor" />
            <StatTile label="Eventos recusados" value={formatInt(data.rejections.reduce((a, r) => a + r.count, 0))} hint="Fora da lista fechada ou do formato" />
          </div>
          <div className="grid grid--2">
            <div className="block">
              <h2 className="block__title">Falhas</h2>
              <BarList
                valueLabel="ocorrências"
                rows={data.failures.map((f) => ({
                  key: `${f.name}:${f.errorCode}`,
                  label: `${label(f.name)} · ${f.errorCode}`,
                  value: f.count,
                  hint: `${formatInt(f.installs)} instalações`,
                }))}
              />
            </div>
            <div className="block">
              <h2 className="block__title">Versões em uso (7 dias)</h2>
              <table className="table">
                <thead>
                  <tr><th>Plataforma</th><th>Versão</th><th className="num">Instalações</th></tr>
                </thead>
                <tbody>
                  {data.versions.map((v) => (
                    <tr key={`${v.platform}:${v.appVersion}`}>
                      <td>{label(v.platform)}</td>
                      <td className="mono">{v.appVersion}</td>
                      <td className="num">{formatInt(v.installs)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <div className="block">
            <h2 className="block__title">Eventos recusados pela API</h2>
            <p className="block__note">Contagem por motivo. O conteúdo recusado nunca é guardado.</p>
            {data.rejections.length === 0 ? (
              <p className="note">Nenhuma recusa no período.</p>
            ) : (
              <BarList valueLabel="recusas" rows={data.rejections.map((r) => ({ key: `${r.reason}:${r.eventName}`, label: `${r.reason} · ${r.eventName}`, value: r.count }))} />
            )}
          </div>
        </>
      )}
    </section>
  )
}
