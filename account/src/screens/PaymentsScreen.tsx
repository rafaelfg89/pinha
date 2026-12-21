import { PaymentRow } from '../components/Billing.tsx'
import { Card, Loading, Problem, Row } from '../components/Pieces.tsx'
import { loadBilling } from '../lib/billing.ts'
import { useLoad } from '../lib/useLoad.ts'

export function PaymentsScreen() {
  const { data, error, reload } = useLoad(loadBilling, ['billing'])
  if (error) return <Problem message={error} onRetry={reload} />
  if (!data) return <Loading />
  const sub = data.subscription
  return (
    <>
      <h1>Pagamentos e recibos</h1>
      {sub && (data.state === 'active' || data.state === 'past_due') && (
        <Card title="Forma de pagamento">
          <Row
            title={sub.method === 'pix' ? 'Pix' : `Cartão final ${sub.cardLastDigits ?? '••••'}`}
            detail={sub.method === 'pix' ? 'Pagamento único, válido por 12 meses' : 'Usado na renovação da assinatura'}
          />
        </Card>
      )}
      <Card title="Histórico">
        {data.payments.length === 0 && <p className="quiet">Seus pagamentos aparecem aqui.</p>}
        {data.payments.map((p) => (
          <PaymentRow key={p.id} billing={data} payment={p} />
        ))}
      </Card>
    </>
  )
}
