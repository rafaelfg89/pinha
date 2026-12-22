import { useState, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { PlanStatus } from '../components/Billing.tsx'
import { Icon } from '../components/Icon.tsx'
import { Card, Dialog, Loading, Problem, Row } from '../components/Pieces.tsx'
import { messageOf, type Account } from '../lib/api.ts'
import { cancelSubscription, changePlan, loadBilling, requestRefund, startCardChange, type Billing } from '../lib/billing.ts'
import { longDay, money } from '../lib/format.ts'
import { periodLabel, periodOf } from '../lib/planName.ts'
import { useLoad } from '../lib/useLoad.ts'

type Step = 'cancel' | 'refund' | 'change' | 'card'

export function SubscriptionScreen({ account }: { account: Account }) {
  const loaded = useLoad(loadBilling, ['billing'])
  const [changed, setChanged] = useState<Billing | null>(null)
  // Vindo do aviso de renovação recusada, a troca de cartão já abre.
  const asked = (useLocation().state as { step?: Step } | null)?.step === 'card' ? 'card' : null
  const [step, setStep] = useState<Step | null>(asked)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const billing = changed ?? loaded.data
  if (loaded.error) return <Problem message={loaded.error} onRetry={loaded.reload} />
  if (!billing) return <Loading />

  const sub = billing.subscription
  const running = sub !== null && ['active', 'past_due', 'cancelled'].includes(billing.state)
  const other = running && sub.renews ? billing.plans.find((p) => p.productId !== sub.productId) : undefined
  const yearly = (productId: string) => periodOf(billing, productId) === 'yearly'
  const cardChangeable = running && sub.method === 'card' && sub.renews && (billing.state === 'active' || billing.state === 'past_due')

  // O cartão novo é digitado na página de pagamento; daqui só saímos para lá.
  const openCardPage = () => {
    setBusy(true)
    setError(null)
    startCardChange().then(
      ({ url }) => window.location.assign(url),
      (e: unknown) => {
        setError(messageOf(e))
        setBusy(false)
      },
    )
  }

  const run = (action: () => Promise<Billing>) => {
    setBusy(true)
    setError(null)
    action()
      .then(
        (next) => {
          setChanged(next)
          setStep(null)
        },
        (e: unknown) => setError(messageOf(e)),
      )
      .finally(() => setBusy(false))
  }
  const close = () => {
    if (busy) return
    setStep(null)
    setError(null)
  }
  const confirm = (label: string, action: () => Promise<Billing>, danger = false) => (
    <>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="dialog__actions">
        <button className="button button--line" onClick={close} disabled={busy} autoFocus>
          {danger ? 'Manter assinatura' : 'Agora não'}
        </button>
        <button className={`button ${danger ? 'button--danger' : 'button--ink'}`} onClick={() => run(action)} disabled={busy}>
          {busy ? 'Um instante…' : label}
        </button>
      </div>
    </>
  )

  return (
    <>
      <h1>Assinatura</h1>
      <PlanStatus billing={billing} />

      {running && billing.state !== 'cancelled' && (
        <Card title="Detalhes">
          <Row
            title="Plano"
            detail={
              sub.nextProductId
                ? `${yearly(sub.productId) ? 'Anual' : 'Mensal'}. Muda para o ${periodLabel[periodOf(billing, sub.nextProductId)]} em ${longDay(sub.paidUntil)}.`
                : yearly(sub.productId) ? 'Anual, pago uma vez por ano' : 'Mensal'
            }
            action={
              other && billing.state === 'active' ? (
                sub.nextProductId ? (
                  <button className="link" disabled={busy} onClick={() => run(() => changePlan(sub.productId))}>Desfazer a troca</button>
                ) : (
                  <button className="link" onClick={() => setStep('change')}>Mudar para {other.period === 'yearly' ? 'anual' : 'mensal'}</button>
                )
              ) : undefined
            }
          />
          <Row
            title={sub.renews ? 'Próxima cobrança' : 'Válida até'}
            detail={`${longDay(sub.paidUntil)}.${sub.renews && yearly(sub.nextProductId ?? sub.productId) ? ' Avisamos 30 dias antes.' : ''}`}
          />
          <Row
            title="Pagamento"
            detail={sub.method === 'pix' ? 'Pix' : sub.cardLastDigits ? `Cartão final ${sub.cardLastDigits}` : 'Cartão de crédito'}
            action={cardChangeable ? <button className="link" onClick={() => setStep('card')}>Trocar o cartão</button> : undefined}
          />
        </Card>
      )}

      {billing.state === 'cancelled' && sub && (
        <Card title="O que vem depois">
          <Row title="Livros na nuvem" detail={`Para baixar até ${longDay(sub.cloudReadableUntil)}`} />
          <Row title="Sua conta gratuita" detail="Continua sua, com metas, notas e palavras salvas" />
        </Card>
      )}

      {running && sub.refundableUntil && (
        <section className="aside">
          <div>
            <h2>Mudou de ideia sobre a compra?</h2>
            <p>Até {longDay(sub.refundableUntil)} você recebe tudo de volta.</p>
          </div>
          <button className="link" onClick={() => setStep('refund')}>Pedir devolução</button>
        </section>
      )}

      {running && sub.renews && (
        <section className="aside">
          <div>
            <h2>Quer fazer uma pausa?</h2>
            <p>Você pode cancelar agora e usar até o fim do período pago.</p>
          </div>
          <button className="button button--line" onClick={() => setStep('cancel')}>Cancelar assinatura</button>
        </section>
      )}

      {error && !step && <p className="error" role="alert">{error}</p>}

      {step === 'cancel' && sub && (
        <Dialog title="Cancelar a assinatura?" onClose={close}>
          <ul className="points">
            <Point title={`Até ${longDay(sub.paidUntil)}`}>Nada muda. Você usa tudo o que já pagou.</Point>
            <Point title="Depois disso">Seus livros na nuvem ficam prontos para baixar até {longDay(sub.cloudReadableUntil)}.</Point>
            <Point title="Sua conta gratuita">Continua sua, com metas, notas e palavras salvas.</Point>
          </ul>
          {confirm('Cancelar assinatura', cancelSubscription, true)}
        </Dialog>
      )}
      {step === 'refund' && (
        <Dialog title="Devolver o valor?" onClose={close}>
          <p>A assinatura termina agora, e o valor inteiro volta pela mesma forma de pagamento. Mandamos a confirmação para {account.email ?? 'o seu e-mail'}.</p>
          {confirm('Pedir devolução', requestRefund, true)}
        </Dialog>
      )}
      {step === 'card' && sub && cardChangeable && (
        <Dialog title="Trocar o cartão?" onClose={close}>
          <ul className="points">
            {billing.state === 'past_due' ? (
              <Point title="Hoje">A renovação pendente é paga no cartão novo, e tudo continua de onde parou.</Point>
            ) : (
              <Point title="Nada é cobrado agora">A próxima cobrança, em {longDay(sub.paidUntil)}, já vai para o cartão novo.</Point>
            )}
            <Point title="O cartão antigo">Deixa de ser cobrado assim que o novo for confirmado.</Point>
            <Point title="Seu plano">Continua o mesmo, com os dias que você já pagou.</Point>
          </ul>
          {error && <p className="error" role="alert">{error}</p>}
          <div className="dialog__actions">
            <button className="button button--line" onClick={close} disabled={busy} autoFocus>Agora não</button>
            <button className="button button--ink" onClick={openCardPage} disabled={busy}>
              {busy ? 'Abrindo o pagamento…' : 'Continuar para o cartão novo'}
            </button>
          </div>
        </Dialog>
      )}
      {step === 'change' && sub && other && (
        <Dialog title={`Mudar para o ${periodLabel[other.period]}?`} onClose={close}>
          <p>
            Nada é cobrado agora. A partir de {longDay(sub.paidUntil)}, você paga {money(other.priceCents)} por {other.period === 'yearly' ? 'ano' : 'mês'}.
          </p>
          {confirm('Mudar de plano', () => changePlan(other.productId))}
        </Dialog>
      )}
    </>
  )
}

function Point({ title, children }: { title: string; children: ReactNode }) {
  return (
    <li>
      <Icon name="check" />
      <div>
        <strong>{title}</strong>
        {children}
      </div>
    </li>
  )
}
