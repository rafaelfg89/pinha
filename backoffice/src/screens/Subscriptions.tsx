/** B05 · Assinaturas. */

import { BarList, LineChart, StatTile } from '../components/charts.tsx'
import { Status } from '../components/PeriodPicker.tsx'
import { formatDate, formatInt, formatMoney, label } from '../lib/format.ts'
import { fetchSubscriptions } from '../lib/metrics.ts'
import { useLoad } from '../lib/useLoad.ts'

/** A cor acompanha a loja, não a posição: filtrar uma não repinta as outras. */
const STORE_COLOR: Record<string, string> = {
  // A venda é no site; as lojas ficaram só no histórico. Nunca houve venda na App Store.
  web: 'var(--series-1)',
  google: 'var(--series-2)',
  microsoft: 'var(--series-3)',
}

export function Subscriptions() {
  const { data, error, loading } = useLoad(fetchSubscriptions, [])
  const live = data?.byStore.reduce((a, r) => a + r.live, 0) ?? 0

  return (
    <section className="page">
      <header className="page__head">
        <div>
          <h1 className="page__title">Assinaturas</h1>
          <p className="page__lede">Só o que as lojas confirmaram, em produção. A receita é estimada pelo preço de tabela, sem imposto nem a parte da loja.</p>
        </div>
      </header>
      <Status loading={loading && !data} error={error} />
      {data && (
        <>
          <div className="grid">
            <StatTile label="Assinaturas vivas" value={formatInt(live)} />
            {Object.entries(data.mrrCents).map(([currency, cents]) => (
              <StatTile key={currency} label={`Receita recorrente mensal (${currency})`} value={formatMoney(cents, currency)} hint="Estimativa" />
            ))}
          </div>
          <div className="block">
            <h2 className="block__title">Assinantes por loja</h2>
            <LineChart
              unit="assinantes"
              formatX={formatDate}
              series={['web', 'google', 'microsoft']
                .filter((s) => data.trend.some((t) => t.store === s))
                .map((s) => ({
                  key: s,
                  label: label(s),
                  color: STORE_COLOR[s]!,
                  points: data.trend.filter((t) => t.store === s).map((t) => ({ x: t.day, y: t.subscribers })),
                }))}
            />
            <p className="block__note">Uma foto por dia, tirada pelo laço de manutenção. A série começa no primeiro dia em que a API rodou.</p>
          </div>
          <div className="grid grid--2">
            <div className="block">
              <h2 className="block__title">Por loja e plano</h2>
              <BarList
                valueLabel="assinaturas"
                rows={data.byStore.map((r) => ({
                  key: `${r.store}:${r.productId}`,
                  label: `${label(r.store)} · ${r.period === 'yearly' ? 'anual' : r.period === 'monthly' ? 'mensal' : r.productId}`,
                  value: r.live,
                }))}
              />
            </div>
            <div className="block">
              <h2 className="block__title">Motivos de cancelamento (90 dias)</h2>
              <BarList
                valueLabel="cancelamentos"
                rows={data.cancellations.map((c) => ({ key: `${c.reason}:${c.store}`, label: `${c.reason} · ${label(c.store)}`, value: c.count }))}
              />
              <p className="block__note">A Microsoft Store não informa motivo.</p>
            </div>
          </div>
        </>
      )}
    </section>
  )
}
