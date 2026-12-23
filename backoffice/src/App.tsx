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
import { Reading } from './screens/Reading.tsx'
import { Reports } from './screens/Reports.tsx'
import { Clubs } from './screens/Clubs.tsx'
import { Access } from './screens/Access.tsx'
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
          <Route path="retention" element={<Retention />} />
          <Route path="users" element={<Users admin={admin} />} />
          <Route path="health" element={<Health />} />
          <Route path="subscriptions" element={<Subscriptions />} />
          <Route path="reading" element={<Reading />} />
          <Route path="privacy" element={<Privacy />} />
          {admin.role === 'admin' && (
            <>
              <Route path="reports" element={<Reports />} />
              <Route path="clubs" element={<Clubs />} />
              <Route path="access" element={<Access />} />
            </>
          )}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  )
}
