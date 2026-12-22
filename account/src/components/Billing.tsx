/** O que Visão geral, Assinatura e Pagamentos mostram do mesmo jeito. */
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import type { Billing } from '../lib/billing.ts'
import { longDay, money } from '../lib/format.ts'
import { PLAN_NAME, periodLabel, periodOf, priceOf } from '../lib/planName.ts'
import { PlanCard, Row } from './Pieces.tsx'

export function PlanStatus({ billing, action }: { billing: Billing; action?: ReactNode }) {
  const { state, subscription: sub } = billing
  if (!sub || state === 'none' || state === 'ended' || state === 'refunded') {
    const lead =
      state === 'refunded'
        ? 'Pedimos a devolução do valor. Sua conta gratuita continua com você.'
        : state === 'ended' && sub
          ? `Sua assinatura terminou. Os livros na nuvem ficam para baixar até ${longDay(sub.cloudReadableUntil)}.`
          : `Sua página, notas e palavras já vão para todos os aparelhos. Para guardar também os livros na nuvem, conheça a ${PLAN_NAME}.`
    return (
      <PlanCard
        tone="ended"
        tag="Gratuita"
        title="Conta gratuita"
        action={billing.open ? <Link className="button button--ember" to="/subscribe">Assinar a {PLAN_NAME}</Link> : undefined}
      >
        {lead}
      </PlanCard>
    )
  }
  if (state === 'past_due') {
    return (
      <PlanCard
        tone="attention"
        tag="Pagamento pendente"
        title="Seu cartão não passou na renovação"
        action={
          <div className="plan-card__actions">
            <Link className="button button--ink" to="/subscription" state={{ step: 'card' }}>Trocar o cartão</Link>
            {sub.payUrl && <a className="link" href={sub.payUrl}>Tentar no mesmo cartão</a>}
          </div>
        }
      >
        Tudo segue funcionando até {longDay(sub.graceUntil!)}. Troque o cartão ou tente de novo no mesmo até lá.
      </PlanCard>
    )
  }
  if (state === 'cancelled') {
    return (
      <PlanCard
        tone="ended"
        tag="Cancelada"
        title={`Tudo continua até ${longDay(sub.paidUntil)}`}
        action={billing.open ? <Link className="button button--ink" to="/subscribe">Voltar a assinar</Link> : undefined}
      >
        Não haverá outra cobrança. Enviamos o comprovante por e-mail.
      </PlanCard>
    )
  }
  const price = priceOf(billing, sub.nextProductId ?? sub.productId)
  return (
    <PlanCard tone="live" tag="Ativa" title={`${PLAN_NAME}, ${periodLabel[periodOf(billing, sub.productId)]}`} action={action}>
      {sub.renews
        ? `Renova em ${longDay(sub.paidUntil)}${price ? ` por ${money(price)}` : ''}${sub.cardLastDigits ? `, no cartão final ${sub.cardLastDigits}` : ''}.`
        : `Vale até ${longDay(sub.paidUntil)}. Você pagou por Pix, e ela não renova sozinha.`}
    </PlanCard>
  )
}

export function PaymentRow({ billing, payment }: { billing: Billing; payment: Billing['payments'][number] }) {
  const note = { paid: '', refunding: ' · devolução a caminho', refunded: ' · devolvido', disputed: ' · contestado no cartão' }[payment.status]
  return (
    <Row
      title={payment.paidAt ? longDay(payment.paidAt) : 'Pagamento'}
      detail={`${PLAN_NAME}, ${periodLabel[periodOf(billing, payment.productId)]}${note}`}
      value={money(payment.amountCents)}
      action={payment.receiptUrl ? <a href={payment.receiptUrl} target="_blank" rel="noreferrer">Ver recibo</a> : undefined}
    />
  )
}
