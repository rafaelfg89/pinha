import { useCallback, useEffect, useState } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { Shell } from './shell/Shell.tsx'
import { Login } from './screens/Login.tsx'
import { Overview } from './screens/Overview.tsx'
import { Retention } from './screens/Retention.tsx'
import { Users } from './screens/Users.tsx'
import { Health } from './screens/Health.tsx'
import { Subscriptions } from './screens/Subscriptions.tsx'
import { Privacy } from './screens/Privacy.tsx'
import { hasSession, me, onSessionLost, type Admin } from './lib/session.ts'

export function App() {
  const [admin, setAdmin] = useState<Admin | null>(null)
  const [checking, setChecking] = useState(hasSession())

  useEffect(() => {
    if (hasSession()) me().then(setAdmin, () => setAdmin(null)).finally(() => setChecking(false))
    return onSessionLost(() => setAdmin(null))
  }, [])

  const signedIn = useCallback((a: Admin) => setAdmin(a), [])

  if (checking) return <p className="note" style={{ padding: 32 }}>Entrando…</p>
  if (!admin) return <Login onSignedIn={signedIn} />

  return (
    <BrowserRouter>
      <Routes>
        <Route element={<Shell admin={admin} />}>
          <Route index element={<Overview />} />
          <Route path="retencao" element={<Retention />} />
          <Route path="usuarios" element={<Users admin={admin} />} />
          <Route path="saude" element={<Health />} />
          <Route path="assinaturas" element={<Subscriptions />} />
          <Route path="privacidade" element={<Privacy />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  )
}
