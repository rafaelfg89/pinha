/**
 * Acessos ao backoffice: quem entrou e quem tentou.
 *
 * Toda chamada a `/v1/admin/...` fica em `admin_access_log`, aceita ou não.
 * É a única tela com IP e com o e-mail de quem tentou entrar sem estar na
 * lista: é segurança, não métrica, e por isso só administrador vê.
 */

import { useState } from 'react'
import { Status } from '../components/PeriodPicker.tsx'
import { formatDateTime } from '../lib/format.ts'
import { fetchAccess, type AccessEntry, type AccessOutcome } from '../lib/metrics.ts'
import { useLoad } from '../lib/useLoad.ts'
import './Clubs.css'

const OUTCOMES: Record<AccessOutcome, string> = {
  login: 'Entrou',
  login_denied: 'Entrada recusada',
  denied: 'Pedido recusado',
  not_found: 'Caminho inexistente',
  error: 'Erro no servidor',
  ok: 'Uso normal',
}

const CODES: Record<string, string> = {
  ADMIN_NOT_ALLOWED: 'fora da lista',
  ADMIN_AUTH_REQUIRED: 'sem token',
  ADMIN_TOKEN_INVALID: 'token inválido ou vencido',
  ADMIN_ROLE_REQUIRED: 'sem permissão',
  ADMIN_EMAIL_NOT_ALLOWED: 'convite fora da lista',
  SOCIAL_TOKEN_INVALID: 'token do Google inválido',
  RATE_LIMITED: 'pedidos demais',
  VALIDATION_ERROR: 'pedido malformado',
}

type Filter = 'attempts' | 'login' | 'all'

/** Navegador e sistema, do user-agent, sem a versão inteira. */
function device(ua: string | null): string {
  if (!ua) return '—'
  const browser = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : ua.slice(0, 40)
  const os = /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'macOS' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Linux/.test(ua) ? 'Linux' : ''
  return os ? `${browser} · ${os}` : browser
}

export function Access() {
  const [filter, setFilter] = useState<Filter>('attempts')
  const log = useLoad(() => fetchAccess(filter === 'all' ? undefined : filter), [filter])

  return (
    <section className="page">
      <header className="page__head">
        <div>
          <h1 className="page__title">Acessos</h1>
          <p className="page__lede">Quem entrou no backoffice e quem tentou. Cada pedido fica registrado por 12 meses, inclusive os recusados.</p>
        </div>
        <div className="segmented" role="group" aria-label="Mostrar">
          <button aria-pressed={filter === 'attempts'} onClick={() => setFilter('attempts')}>Tentativas recusadas</button>
          <button aria-pressed={filter === 'login'} onClick={() => setFilter('login')}>Entradas</button>
          <button aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>Tudo</button>
        </div>
      </header>
      {log.data && (
        <p className={log.data.deniedLastDay ? 'alert' : 'note'} role={log.data.deniedLastDay ? 'status' : undefined}>
          {log.data.deniedLastDay
            ? `${log.data.deniedLastDay} tentativa(s) recusada(s) nas últimas 24 horas.`
            : 'Nenhuma tentativa recusada nas últimas 24 horas.'}
        </p>
      )}
      <Status loading={log.loading && !log.data} error={log.error} />
      {log.data && (
        <div className="block">
          {log.data.entries.length === 0 ? (
            <p className="note">Nada registrado aqui ainda.</p>
          ) : (
            <table className="table">
              <thead>
                <tr><th>Quando</th><th>O quê</th><th>Quem</th><th>Pedido</th><th>De onde</th></tr>
              </thead>
              <tbody>
                {log.data.entries.map((e: AccessEntry) => (
                  <tr key={e.id}>
                    <td className="num">{formatDateTime(e.at)}</td>
                    <td>
                      <span className={`badge ${e.outcome === 'login_denied' || e.outcome === 'denied' ? 'badge--danger' : e.outcome === 'login' ? 'badge--cloud' : ''}`}>{OUTCOMES[e.outcome]}</span>
                      {e.code && <span className="note"> {CODES[e.code] ?? e.code}</span>}
                    </td>
                    <td>{e.admin ?? e.email ?? <span className="note">desconhecido</span>}</td>
                    <td className="mono">{e.method} {e.path} <span className="note">{e.status}</span></td>
                    <td><span className="mono">{e.ip ?? '—'}</span><br /><span className="note">{device(e.userAgent)}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </section>
  )
}
