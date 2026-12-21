import { Link } from 'react-router-dom'
import { PaymentRow, PlanStatus } from '../components/Billing.tsx'
import { Card, Loading, Problem } from '../components/Pieces.tsx'
import { loadBilling } from '../lib/billing.ts'
import { useLoad } from '../lib/useLoad.ts'

export function OverviewScreen() {
  const { data, error, reload } = useLoad(loadBilling, ['billing'])
  if (error) return <Problem message={error} onRetry={reload} />
  if (!data) return <Loading />
  const last = data.payments[0]
  return (
    <>
      <div>
        <h1>Que bom ver você.</h1>
        {data.state === 'active' && <p className="hand">está tudo em dia por aqui.</p>}
      </div>
      <PlanStatus billing={data} action={<Link className="button button--ember" to="/subscription">Ver assinatura</Link>} />
      {last && (
        <Card title="Último pagamento">
          <PaymentRow billing={data} payment={last} />
        </Card>
      )}
    </>
  )
}
