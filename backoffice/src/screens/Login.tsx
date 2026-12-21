/**
 * A entrada. Só Google, com a lista fechada conferida pela API.
 *
 * A entrada local (sem Google) só aparece com `VITE_DEV_LOGIN=true`, e só
 * funciona se a API estiver com `ADMIN_DEV_LOGIN=true` — que ela recusa em
 * produção.
 */

import { useEffect, useRef, useState } from 'react'
import { CLIENT_ID, drawButton } from '../lib/google.ts'
import { ApiError, signInForDevelopment, signInWithGoogle, type Admin } from '../lib/session.ts'
import './Login.css'

const DEV_LOGIN = import.meta.env.VITE_DEV_LOGIN === 'true'

export function Login(props: { onSignedIn: (admin: Admin) => void }) {
  const target = useRef<HTMLDivElement>(null)
  const [error, setError] = useState<string | null>(null)
  const [email, setEmail] = useState('admin@pinha.local')

  const fail = (e: unknown) => setError(e instanceof ApiError ? e.userMessage : 'Não foi possível entrar.')

  useEffect(() => {
    if (!CLIENT_ID || !target.current) return
    void drawButton(
      target.current,
      (idToken) => signInWithGoogle(idToken).then(props.onSignedIn, fail),
      () => setError('Não foi possível carregar o Google. Confira a rede.'),
    )
  }, [props.onSignedIn])

  return (
    <main className="login">
      <div className="login__card block">
        <img src="/favicon.svg" alt="" width="56" height="56" />
        <h1 className="page__title">Backoffice do Pinha Book</h1>
        <p className="note">Acesso só para a equipe. Tudo que se abre aqui fica registrado.</p>
        {CLIENT_ID ? <div ref={target} /> : <p className="note">Entrada com Google ainda não configurada (<code>VITE_GOOGLE_CLIENT_ID</code>).</p>}
        {DEV_LOGIN && (
          <form
            className="login__dev"
            onSubmit={(e) => {
              e.preventDefault()
              signInForDevelopment(email).then(props.onSignedIn, fail)
            }}
          >
            <label>
              Entrada local (desenvolvimento)
              <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <button className="button button--primary" type="submit">Entrar</button>
          </form>
        )}
        {error && <p className="error" role="alert">{error}</p>}
      </div>
    </main>
  )
}
