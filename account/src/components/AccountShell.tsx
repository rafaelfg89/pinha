import { useEffect } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { signOut, type Account } from '../lib/api.ts'
import { Icon, type IconName } from './Icon.tsx'
import { Hills, SiteHeader } from './Site.tsx'

const ITEMS: Array<{ to: string; label: string; icon: IconName }> = [
  { to: '/', label: 'Visão geral', icon: 'house' },
  { to: '/subscription', label: 'Assinatura', icon: 'card' },
  { to: '/payments', label: 'Pagamentos e recibos', icon: 'receipt' },
  { to: '/devices', label: 'Aparelhos', icon: 'phone' },
  { to: '/data', label: 'Dados e privacidade', icon: 'shield' },
]

export function AccountShell({ account, onLeave }: { account: Account; onLeave: () => void }) {
  const { pathname } = useLocation()
  useEffect(() => {
    window.scrollTo(0, 0)
    document.title = `${ITEMS.find((i) => i.to === pathname)?.label ?? 'Sua conta'} · Pinha Book`
  }, [pathname])

  return (
    <>
      <SiteHeader signedIn />
      <div className={`wrap account__layout${pathname === '/' ? '' : ' account__layout--inner'}`}>
        <nav className="account__menu" aria-label="Sua conta">
          <p title={account.email ?? undefined}>{account.email ?? 'Conta do Google'}</p>
          {ITEMS.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.to === '/'}>
              <Icon name={item.icon} />
              {item.label}
            </NavLink>
          ))}
          <button onClick={() => signOut().catch(() => undefined).then(onLeave)}>
            <Icon name="leave" />
            Sair
          </button>
        </nav>
        <main className="account__page">
          {pathname !== '/' && <Link className="account__back" to="/">Sua conta</Link>}
          <Outlet />
        </main>
      </div>
      <Hills />
    </>
  )
}
