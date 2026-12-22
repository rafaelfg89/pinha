import { useCallback, useEffect, useRef, useState } from 'react'
import { Hills, SiteHeader } from '../components/Site.tsx'
import { messageOf, signInForDevelopment, signInNonce, signInWithGoogle, type Account } from '../lib/api.ts'
import { CLIENT_ID, drawButton } from '../lib/google.ts'

const DEV_LOGIN = import.meta.env.VITE_DEV_LOGIN === 'true'

export function SignInScreen({ onSignedIn }: { onSignedIn: (account: Account) => void }) {
  const target = useRef<HTMLDivElement>(null)
  const [error, setError] = useState<string | null>(null)

  // Cada desenho do botão leva um nonce novo: o anterior foi gasto na tentativa.
  const draw = useCallback(function drawWithFreshNonce() {
    const el = target.current
    if (!CLIENT_ID || !el) return
    const unavailable = () => setError('Não foi possível carregar o Google. Confira a conexão e recarregue a página.')
    signInNonce().then(
      (nonce) =>
        drawButton(
          el,
          nonce,
          (idToken) =>
            signInWithGoogle(idToken).then(onSignedIn, (e: unknown) => {
              setError(messageOf(e))
              drawWithFreshNonce()
            }),
          unavailable,
        ),
      (e: unknown) => setError(messageOf(e)),
    )
  }, [onSignedIn])

  useEffect(draw, [draw])

  return (
    <>
      <SiteHeader signedIn={false} />
      <main className="wrap sign-in">
        <div className="paper paper--sage">
          <section className="sign-in__card">
            <img src="/assets/img/art-readers.webp" width="960" height="407" alt="" />
            <h1>Que bom ver você.</h1>
            <p>Entre com a mesma conta que você usa no aplicativo. Se for a primeira vez, ela é criada agora.</p>
            {CLIENT_ID && <div className="sign-in__google" ref={target} />}
            {!CLIENT_ID && !DEV_LOGIN && <p className="soon">Abre em breve</p>}
            {DEV_LOGIN && (
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  const email = String(new FormData(e.currentTarget).get('email'))
                  signInForDevelopment(email).then(onSignedIn, (err: unknown) => setError(messageOf(err)))
                }}
              >
                <label>
                  Entrada local (desenvolvimento)
                  <input name="email" type="email" defaultValue="ana@exemplo.test" />
                </label>
                <button className="button button--ink">Entrar</button>
              </form>
            )}
            {error && <p className="error" role="alert">{error}</p>}
            <p className="sign-in__terms">
              Ao continuar, você aceita os <a href="/termos/">Termos de uso</a> e a <a href="/privacidade/">Política de privacidade</a>.
            </p>
          </section>
        </div>
      </main>
      <Hills />
    </>
  )
}
