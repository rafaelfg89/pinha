/**
 * A moldura de toda tela: navegação pelas seis telas do documento (B01–B06)
 * e quem está dentro. Quem é analista não vê o que não pode abrir.
 */

import { NavLink, Outlet } from 'react-router-dom'
import type { Admin } from '../lib/session.ts'
import { endSession } from '../lib/session.ts'
import { forgetAccount } from '../lib/google.ts'
import './Shell.css'

const NAV = [
  { to: '/', label: 'Visão geral', code: 'B01' },
  { to: '/retencao', label: 'Retenção e funis', code: 'B02' },
  { to: '/usuarios', label: 'Usuários', code: 'B03' },
  { to: '/saude', label: 'Saúde do app', code: 'B04' },
  { to: '/assinaturas', label: 'Assinaturas', code: 'B05' },
  { to: '/privacidade', label: 'Privacidade e dados', code: 'B06' },
]

export function Shell(props: { admin: Admin }) {
  return (
    <div className="shell">
      <aside className="shell__nav">
        <div className="shell__brand">
          <img src="/favicon.svg" alt="" width="32" height="32" />
          <div>
            <strong>Pinha Book</strong>
            <span className="note">Backoffice</span>
          </div>
        </div>
        <nav aria-label="Telas">
          {NAV.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.to === '/'} className="shell__link">
              <span className="shell__code">{item.code}</span>
              {item.label}
            </NavLink>
          ))}
        </nav>
        <div className="shell__me">
          <span>{props.admin.name}</span>
          <span className="note">{props.admin.role === 'admin' ? 'Administrador' : 'Analista'}</span>
          <button
            type="button"
            className="button"
            onClick={() => {
              forgetAccount()
              endSession()
            }}
          >
            Sair
          </button>
        </div>
      </aside>
      <main className="shell__main">
        <Outlet />
      </main>
    </div>
  )
}
