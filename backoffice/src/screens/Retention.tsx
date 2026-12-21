/** B02 · Retenção e funis. */

import { useState } from 'react'
import { BarList, CohortHeatmap, Funnel } from '../components/charts.tsx'
import { Status } from '../components/PeriodPicker.tsx'
import { formatDate, formatInt, formatPercent } from '../lib/format.ts'
import { fetchRetention } from '../lib/metrics.ts'
import { useLoad } from '../lib/useLoad.ts'

export function Retention() {
  const [weeks, setWeeks] = useState(8)
  const { data, error, loading } = useLoad(() => fetchRetention(weeks), [weeks])

  return (
    <section className="page">
      <header className="page__head">
        <div>
          <h1 className="page__title">Retenção e funis</h1>
          <p className="page__lede">Coortes pela semana da primeira abertura. Uma instalação conta como ativa na semana em que manda qualquer evento.</p>
        </div>
        <div className="segmented" role="group" aria-label="Semanas">
          {[8, 12, 26].map((w) => (
            <button key={w} type="button" aria-pressed={weeks === w} onClick={() => setWeeks(w)}>
              {w} semanas
            </button>
          ))}
        </div>
      </header>
      <Status loading={loading && !data} error={error} />
      {data && (
        <>
          <div className="block">
            <h2 className="block__title">Coortes semanais</h2>
            <CohortHeatmap cohorts={data.cohorts} formatCohort={formatDate} />
          </div>
          <div className="grid grid--2">
            <div className="block">
              <h2 className="block__title">Funil da assinatura</h2>
              <Funnel
                unit=""
                steps={[
                  { key: 'paywall', label: 'Viu a oferta', value: data.subscriptionFunnel.paywall },
                  { key: 'checkout', label: 'Começou a compra', value: data.subscriptionFunnel.checkout },
                  { key: 'subscribed', label: 'Assinou', value: data.subscriptionFunnel.subscribed },
                ]}
              />
              <p className="block__note">"Assinou" conta assinaturas confirmadas pela loja; os dois primeiros passos, instalações.</p>
            </div>
            <div className="block">
              <h2 className="block__title">Retenção na semana 4 × dicionário</h2>
              <BarList
                valueLabel="retidas"
                rows={[...data.dictionaryRetention]
                  .sort((a, b) => Number(b.usedDictionary) - Number(a.usedDictionary))
                  .map((d) => ({
                    key: String(d.usedDictionary),
                    label: d.usedDictionary ? 'Usou o dicionário na 1ª semana' : 'Não usou',
                    value: Math.round(d.retainedWeek4 * 1000),
                    display: formatPercent(d.retainedWeek4),
                    hint: `${formatInt(d.installs)} instalações`,
                  }))}
              />
            </div>
          </div>
        </>
      )}
    </section>
  )
}
