/**
 * A área da conta. Quem não entrou vê só a entrada, e depois segue para onde
 * queria ir. Telas no Figma, página "Site e assinatura", W03 a W15.
 */
import { useCallback, useEffect, useState } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { currentAccount, messageOf, type Account } from './lib/api.ts'
import { Hills, SiteHeader } from './components/Site.tsx'
import { AccountShell } from './components/AccountShell.tsx'
import { DataScreen } from './screens/DataScreen.tsx'
import { DevicesScreen } from './screens/DevicesScreen.tsx'
import { OverviewScreen } from './screens/OverviewScreen.tsx'
import { PaymentReturnScreen } from './screens/PaymentReturnScreen.tsx'
import { PaymentsScreen } from './screens/PaymentsScreen.tsx'
import { PixScreen } from './screens/PixScreen.tsx'
import { SignInScreen } from './screens/SignInScreen.tsx'
import { SubscribeScreen } from './screens/SubscribeScreen.tsx'
import { SubscriptionScreen } from './screens/SubscriptionScreen.tsx'

type Session = { state: 'loading' } | { state: 'out' } | { state: 'failed'; message: string } | { state: 'in'; account: Account }

export function App() {
  const [session, setSession] = useState<Session>({ state: 'loading' })

  const load = useCallback(() => {
    currentAccount().then(
      (account) => setSession(account ? { state: 'in', account } : { state: 'out' }),
      (e: unknown) => setSession({ state: 'failed', message: messageOf(e) }),
    )
  }, [])
  useEffect(load, [load])

  const enter = useCallback((account: Account) => setSession({ state: 'in', account }), [])
  const leave = useCallback(() => setSession({ state: 'out' }), [])

  if (session.state === 'loading') return <SiteHeader signedIn={false} />
  if (session.state === 'failed') {
    return (
      <>
        <SiteHeader signedIn={false} />
        <main className="wrap block">
          <h1>Não deu para abrir sua conta agora.</h1>
          <p className="lead">{session.message}</p>
          <p className="actions">
            <button className="button button--ink" onClick={load}>Tentar de novo</button>
          </p>
        </main>
        <Hills />
      </>
    )
  }
  if (session.state === 'out') return <SignInScreen onSignedIn={enter} />

  const { account } = session
  return (
    <BrowserRouter basename="/conta">
      <Routes>
        <Route path="subscribe" element={<SubscribeScreen account={account} onLeave={leave} />} />
        <Route path="payment" element={<PaymentReturnScreen account={account} />} />
        <Route path="pix/:id" element={<PixScreen />} />
        <Route element={<AccountShell account={account} onLeave={leave} />}>
          <Route index element={<OverviewScreen />} />
          <Route path="subscription" element={<SubscriptionScreen account={account} />} />
          <Route path="payments" element={<PaymentsScreen />} />
          <Route path="devices" element={<DevicesScreen onLeave={leave} />} />
          <Route path="data" element={<DataScreen onLeave={leave} />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  )
}
