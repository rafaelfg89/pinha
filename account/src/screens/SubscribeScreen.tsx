import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Icon } from '../components/Icon.tsx'
import { Loading, Problem } from '../components/Pieces.tsx'
import { Hills, SiteHeader } from '../components/Site.tsx'
import { messageOf, signOut, type Account } from '../lib/api.ts'
import { loadBilling, startCheckout, startPix, type Plan } from '../lib/billing.ts'
import { isCpf, maskCpf } from '../lib/cpf.ts'
import { longDay, money } from '../lib/format.ts'
import { PLAN_NAME } from '../lib/planName.ts'
import { useLoad } from '../lib/useLoad.ts'

/** A mesma página, notas e palavras já vão de graça com a conta: aqui só o que a assinatura acrescenta. */
const BENEFITS = ['Seus livros guardados na nuvem', 'Até 10 GB para a sua estante', 'Baixe seus livros em qualquer aparelho']

/** A próxima cobrança, só para mostrar. Quem marca a data é a API. */
function nextCharge(plan: Plan): string {
  const date = new Date()
  if (plan.period === 'yearly') date.setFullYear(date.getFullYear() + 1)
  else date.setMonth(date.getMonth() + 1)
  return longDay(date.toISOString())
}

export function SubscribeScreen({ account, onLeave }: { account: Account; onLeave: () => void }) {
  const { data, error, reload } = useLoad(loadBilling, ['billing'])
  const [productId, setProductId] = useState<string | null>(null)
  const [method, setMethod] = useState<'card' | 'pix'>('card')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [cpf, setCpf] = useState('')
  const [fieldError, setFieldError] = useState<'name' | 'cpf' | null>(null)
  const navigate = useNavigate()

  const plan = data?.plans.find((p) => p.productId === productId) ?? data?.plans.find((p) => p.period === 'yearly')
  const renewing = data && (data.state === 'active' || data.state === 'past_due') && data.subscription?.renews

  // Cancelou e voltou antes de acabar: no cartão, nada é cobrado até o período pago terminar.
  const resumesAt = data?.state === 'cancelled' && method === 'card' ? data.subscription!.paidUntil : null

  const fail = (e: unknown) => {
    setFailure(messageOf(e))
    setBusy(false)
  }

  const pay = () => {
    if (!plan) return
    setFailure(null)
    if (method === 'pix') {
      const problem = name.trim().length < 3 ? 'name' : !isCpf(cpf) ? 'cpf' : null
      setFieldError(problem)
      if (problem) {
        document.getElementById(`pix-${problem}`)?.focus()
        return
      }
      setBusy(true)
      startPix(plan.productId, name, cpf).then(({ subscriptionId }) => navigate(`/pix/${subscriptionId}`), fail)
      return
    }
    setBusy(true)
    startCheckout(plan.productId).then(({ url }) => window.location.assign(url), fail)
  }

  return (
    <>
      <SiteHeader signedIn />
      <main className="wrap subscribe">
        {error && <Problem message={error} onRetry={reload} />}
        {!data && !error && <Loading />}
        {data && (!data.open || !plan) && (
          <div>
            <h1>As assinaturas abrem em breve.</h1>
            <p className="lead">Enquanto isso, a conta gratuita é toda sua.</p>
            <p className="actions"><Link className="button button--ink" to="/">Ver minha conta</Link></p>
          </div>
        )}
        {renewing && data?.open && (
          <div>
            <h1>Você já assina a {PLAN_NAME}.</h1>
            <p className="lead">Está tudo certo por aqui.</p>
            <p className="actions"><Link className="button button--ink" to="/subscription">Ver assinatura</Link></p>
          </div>
        )}
        {data?.open && plan && !renewing && (
          <>
            <div className="subscribe__choices">
              <h1>Sua estante em todo lugar.</h1>
              <section>
                <h2>Assinando com</h2>
                <div className="subscribe__account">
                  <Icon name="user" />
                  <strong>{account.email ?? 'Sua conta do Google'}</strong>
                  <button className="link" onClick={() => signOut().catch(() => undefined).then(onLeave)}>Usar outra conta</button>
                </div>
                <p className="quiet">É com ela que a assinatura aparece no aplicativo.</p>
              </section>
              <fieldset>
                <legend>Escolha o plano</legend>
                {data.plans.map((p) => (
                  <Option
                    key={p.productId}
                    name="plan"
                    checked={p.productId === plan.productId}
                    onChange={() => {
                      setProductId(p.productId)
                      if (p.period !== 'yearly') setMethod('card')
                    }}
                    title={p.period === 'yearly' ? 'Por ano' : 'Por mês'}
                    detail={p.period === 'yearly' ? `${money(Math.round(p.priceCents / 12))} por mês, pago uma vez.` : 'Renova todo mês no cartão.'}
                    value={money(p.priceCents)}
                  />
                ))}
              </fieldset>
              <fieldset>
                <legend>Forma de pagamento</legend>
                <Option
                  name="method"
                  checked={method === 'card'}
                  onChange={() => setMethod('card')}
                  title="Cartão de crédito"
                  detail={plan.period === 'yearly' ? 'Renova sozinho a cada ano. Avisamos antes.' : 'Renova sozinho todo mês.'}
                />
                {plan.period === 'yearly' && (
                  <Option name="method" checked={method === 'pix'} onChange={() => setMethod('pix')} title="Pix" detail="Vale por 12 meses e não renova sozinho." />
                )}
                {method === 'pix' && plan.period === 'yearly' && (
                  <div className="pix-fields">
                    <div className="pix-fields__row">
                      <label className="field">
                        <span>Nome completo</span>
                        <input
                          id="pix-name"
                          autoComplete="name"
                          maxLength={120}
                          value={name}
                          aria-invalid={fieldError === 'name'}
                          aria-describedby={fieldError === 'name' ? 'pix-name-error' : undefined}
                          onChange={(e) => setName(e.target.value)}
                        />
                        {fieldError === 'name' && <small id="pix-name-error" className="field__error">Escreva o nome completo.</small>}
                      </label>
                      <label className="field field--short">
                        <span>CPF</span>
                        <input
                          id="pix-cpf"
                          inputMode="numeric"
                          autoComplete="off"
                          placeholder="000.000.000-00"
                          value={cpf}
                          aria-invalid={fieldError === 'cpf'}
                          aria-describedby={fieldError === 'cpf' ? 'pix-cpf-error' : undefined}
                          onChange={(e) => setCpf(maskCpf(e.target.value))}
                        />
                        {fieldError === 'cpf' && <small id="pix-cpf-error" className="field__error">Confira o CPF: algum número não bate.</small>}
                      </label>
                    </div>
                    <p className="quiet">O Pix sai no seu nome. Usamos o CPF só para gerar o código e não guardamos.</p>
                  </div>
                )}
              </fieldset>
            </div>
            <div className="paper paper--butter subscribe__summary">
              <section>
                <h2>{PLAN_NAME}</h2>
                <ul className="points">
                  {BENEFITS.map((b) => (
                    <li key={b}><Icon name="check" />{b}</li>
                  ))}
                </ul>
                <p className="subscribe__total"><span>Hoje</span><strong>{money(resumesAt ? 0 : plan.priceCents)}</strong></p>
                <p className="quiet">{resumesAt ? `Você já pagou até ${longDay(resumesAt)}. Nesse dia, cobramos ${money(plan.priceCents)}.` : data.state === 'cancelled' ? 'Soma 12 meses ao período que você já pagou.' : method === 'card' ? `Próxima cobrança em ${nextCharge(plan)}.` : `Vale até ${nextCharge(plan)}.`}</p>
                {failure && <p className="error" role="alert">{failure}</p>}
                <button className="button button--ember" onClick={pay} disabled={busy}>
                  {method === 'pix' ? (busy ? 'Gerando o Pix…' : 'Gerar o Pix') : busy ? 'Abrindo o pagamento…' : 'Continuar para o pagamento'}
                </button>
                <p className="quiet center">Você tem 7 dias para desistir e receber tudo de volta. Ao continuar, você aceita os <a href="/termos/">Termos</a>.</p>
              </section>
            </div>
          </>
        )}
      </main>
      <Hills />
    </>
  )
}

function Option(props: { name: string; checked: boolean; onChange: () => void; title: string; detail: string; value?: string }) {
  return (
    <label className="option">
      <input type="radio" name={props.name} checked={props.checked} onChange={props.onChange} />
      <span>
        <strong>{props.title}</strong>
        {props.detail}
      </span>
      {props.value && <b>{props.value}</b>}
    </label>
  )
}
