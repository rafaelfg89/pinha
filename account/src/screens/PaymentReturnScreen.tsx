/**
 * A volta da página de pagamento. O endereço diz "deu certo", mas quem confirma
 * é o servidor: esta tela pergunta até ele responder que está pago.
 */
import { useEffect, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Hills, SiteHeader } from '../components/Site.tsx'
import type { Account } from '../lib/api.ts'
import { checkoutStatus } from '../lib/billing.ts'
import { isUuid } from '../lib/ids.ts'

/** Espera cada vez mais: Pix cai em segundos, análise de cartão pode levar minutos. */
const WAITS = [0, 2000, 3000, 4000, 5000, 8000, 10000, 15000, 20000, 30000, 30000]

export function PaymentReturnScreen({ account }: { account: Account }) {
  const [params] = useSearchParams()
  // O endereço é de qualquer um: id fora do formato não vira pedido à API.
  const raw = params.get('subscription')
  const id = isUuid(raw) ? raw : ''
  const result = params.get('result')
  // Troca de cartão: a mesma conferência, com outras palavras.
  const card = params.get('purpose') === 'card'
  const [state, setState] = useState<'checking' | 'paid' | 'slow'>('checking')
  const done = result === 'done'

  useEffect(() => {
    if (!done || !id) return
    let alive = true
    let timer = 0
    const ask = (attempt: number) => {
      timer = window.setTimeout(() => {
        checkoutStatus(id)
          .catch(() => ({ status: 'waiting' as const }))
          .then(({ status }) => {
            if (!alive) return
            if (status === 'paid') setState('paid')
            else if (attempt + 1 < WAITS.length) ask(attempt + 1)
            else setState('slow')
          })
      }, WAITS[attempt])
    }
    ask(0)
    return () => {
      alive = false
      window.clearTimeout(timer)
    }
  }, [done, id])

  if (!done && card) {
    return (
      <Notice
        art="art-ribbon"
        title={result === 'expired' ? 'A página do cartão venceu.' : 'O cartão não foi trocado.'}
        lead="Nada mudou: o cartão de antes continua valendo. Quando quiser, é só tentar de novo."
      >
        <Link className="button button--ink" to="/subscription" state={{ step: 'card' }}>Tentar de novo</Link>
        <Link className="button button--line" to="/">Ver minha conta</Link>
      </Notice>
    )
  }
  if (!done) {
    return (
      <Notice
        art="art-ribbon"
        title={result === 'expired' ? 'A página de pagamento venceu.' : 'O pagamento não foi concluído.'}
        lead="Nada foi cobrado. Quando quiser, é só escolher de novo: no cartão ou no Pix."
      >
        <Link className="button button--ink" to="/subscribe">Tentar de novo</Link>
        <Link className="button button--line" to="/">Ver minha conta</Link>
      </Notice>
    )
  }
  if (state === 'paid' && card) {
    return (
      <Notice
        art="art-shelf"
        title="Pronto. Cartão trocado."
        hand="boa leitura!"
        lead={`As próximas cobranças vão para o cartão novo. Enviamos a confirmação para ${account.email ?? 'o seu e-mail'}.`}
      >
        <Link className="button button--ink" to="/subscription">Ver minha assinatura</Link>
      </Notice>
    )
  }
  if (state === 'paid') {
    return (
      <Notice
        art="art-shelf"
        title="Pronto. Sua estante cresceu."
        hand="boa leitura!"
        lead={`Abra o Pinha Book no celular e no computador com ${account.email ?? 'esta mesma conta'}. Seus livros vão junto.`}
      >
        <a className="button button--ink" href="/baixar/">Baixar o aplicativo</a>
        <Link className="button button--line" to="/">Ver minha conta</Link>
      </Notice>
    )
  }
  if (state === 'slow' || !id) {
    return (
      <Notice
        art="art-reading"
        title="Ainda estamos confirmando."
        lead={`Às vezes o banco leva alguns minutos. Pode fechar esta página: avisamos por e-mail assim que ${card ? 'o cartão novo estiver valendo' : 'estiver tudo certo'}.`}
      >
        <Link className="button button--ink" to="/">Ver minha conta</Link>
      </Notice>
    )
  }
  return <Notice art="art-reading" title="Só um instante." hand="virando a página…" lead={card ? 'Estamos confirmando o seu cartão novo.' : 'Estamos confirmando o seu pagamento.'} />
}

function Notice(props: { art: string; title: string; hand?: string; lead: string; children?: ReactNode }) {
  return (
    <>
      <SiteHeader signedIn />
      <main className="wrap notice">
        <div className="notice__frame"><img src={`/assets/img/${props.art}.webp`} width="720" height="720" alt="" /></div>
        <div aria-live="polite">
          <h1>{props.title}</h1>
          {props.hand && <p className="hand">{props.hand}</p>}
          <p className="lead">{props.lead}</p>
          {props.children && <div className="actions">{props.children}</div>}
        </div>
      </main>
      <Hills />
    </>
  )
}
