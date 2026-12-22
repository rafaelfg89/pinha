/**
 * O Pix, pago aqui mesmo: QR Code para ler com outro aparelho e o código para
 * copiar e colar no app do banco. A tela pergunta ao servidor até ele dizer que
 * caiu; o aviso do Asaas e o laço de hora em hora confirmam do mesmo jeito.
 */
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Icon } from '../components/Icon.tsx'
import { Loading } from '../components/Pieces.tsx'
import { Hills, SiteHeader } from '../components/Site.tsx'
import { ApiError } from '../lib/api.ts'
import { checkoutStatus, pixToPay } from '../lib/billing.ts'
import { isUuid } from '../lib/ids.ts'
import { money, pixDeadline } from '../lib/format.ts'
import { PLAN_NAME } from '../lib/planName.ts'
import { useLoad } from '../lib/useLoad.ts'

/** Pix cai em segundos: pergunta logo, e depois com mais calma. */
const WAITS = [3000, 3000, 4000, 5000, 5000, 8000, 10000]
const LAST_WAIT = 15000

export function PixScreen() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  // Pix tirado do ar é uma coisa; não conseguir mostrar o código agora é outra.
  const { data, error, reload } = useLoad(
    // Id fora do formato (link montado por alguém) é um Pix que não existe: nem pergunta à API.
    () => (isUuid(id) ? pixToPay(id) : Promise.reject(new ApiError(404, 'PIX_NOT_FOUND', ''))).catch((e: unknown) => (e instanceof ApiError && e.code === 'PIX_NOT_FOUND' ? { status: 'gone' as const } : Promise.reject(e))),
    ['pix', id],
  )
  const [copied, setCopied] = useState(false)
  const paidPage = `/payment?subscription=${id}&result=done`

  useEffect(() => {
    if (data?.status === 'paid') navigate(paidPage, { replace: true })
  }, [data, navigate, paidPage])

  useEffect(() => {
    if (data?.status !== 'waiting') return
    let alive = true
    let timer = 0
    const ask = (attempt: number) => {
      timer = window.setTimeout(() => {
        checkoutStatus(id)
          .catch(() => ({ status: 'waiting' as const }))
          .then(({ status }) => {
            if (!alive) return
            if (status === 'paid') navigate(paidPage, { replace: true })
            else ask(attempt + 1)
          })
      }, WAITS[attempt] ?? LAST_WAIT)
    }
    ask(0)
    return () => {
      alive = false
      window.clearTimeout(timer)
    }
  }, [data, id, navigate, paidPage])

  const copy = (code: string) => {
    navigator.clipboard.writeText(code).then(
      () => {
        setCopied(true)
        window.setTimeout(() => setCopied(false), 4000)
      },
      () => setCopied(false),
    )
  }

  return (
    <>
      <SiteHeader signedIn />
      <main className="wrap subscribe pix">
        {data?.status === 'gone' && (
          <div>
            <h1>Este Pix não está mais valendo.</h1>
            <p className="lead">Nada foi cobrado. Quando quiser, gere outro.</p>
            <p className="actions"><Link className="button button--ink" to="/subscribe">Gerar outro Pix</Link></p>
          </div>
        )}
        {error && (
          <div>
            <h1>Não conseguimos mostrar o código agora.</h1>
            <p className="lead">{error}</p>
            <p className="actions">
              <button className="button button--ink" onClick={reload}>Tentar de novo</button>
              <Link className="button button--line" to="/">Ver minha conta</Link>
            </p>
          </div>
        )}
        {!data && !error && <Loading />}
        {data?.status === 'waiting' && (
          <>
            <div className="subscribe__choices">
              <h1>Pague com Pix.</h1>
              <p className="lead pix__lead">
                <span className="pix__wide">Abra o app do seu banco e aponte a câmera para o código. Ou copie e cole o código no app.</span>
                <span className="pix__narrow">No celular, o mais fácil é copiar o código e colar no app do banco.</span>
              </p>
              <ol className="pix__steps">
                <li>No app do banco, escolha pagar com Pix.</li>
                <li>Leia o código ou cole o Pix copia e cola.</li>
                <li>Confira o valor de {money(data.amountCents)} e confirme.</li>
              </ol>
              <div className="pix__waiting" role="status">
                <span className="pix__dot" aria-hidden="true" />
                <div>
                  <strong>Esperando o pagamento…</strong>
                  Esta página muda sozinha quando o Pix cair. Se preferir, pode fechar: avisamos por e-mail.
                </div>
              </div>
            </div>
            <div className="paper paper--butter subscribe__summary">
              <section>
                <h2>{PLAN_NAME}, plano anual</h2>
                <img className="pix__qr" src={`data:image/png;base64,${data.image}`} width="220" height="220" alt="QR Code do Pix" />
                <p className="subscribe__total"><span>Total</span><strong>{money(data.amountCents)}</strong></p>
                <button className="button button--ink pix__copy" onClick={() => copy(data.code)}>
                  <Icon name={copied ? 'check' : 'copy'} />
                  {copied ? 'Código copiado' : 'Copiar o código Pix'}
                </button>
                <span className="visually-hidden" aria-live="polite">{copied ? 'Código Pix copiado.' : ''}</span>
                {pixDeadline(data.expiresAt) && <p className="quiet center">O código vale até {pixDeadline(data.expiresAt)}.</p>}
              </section>
            </div>
          </>
        )}
      </main>
      <Hills />
    </>
  )
}
