/**
 * B03 · Usuários.
 *
 * A lista é por pseudônimo: sem e-mail, sem nome, sem título de livro (a API
 * tira título e autor da linha do tempo; eles só saem na exportação). Abrir
 * o detalhe, exportar e excluir são acesso a dado pessoal — só administrador,
 * e cada um deixa rastro em `admin_audit` (a API grava; a tela avisa).
 */

import { useState } from 'react'
import { Status } from '../components/PeriodPicker.tsx'
import { formatBytes, formatDateTime, formatInt, label, plural } from '../lib/format.ts'
import { deleteUser, exportUser, fetchUser, fetchUsers, type UserRow } from '../lib/metrics.ts'
import { ApiError, type Admin } from '../lib/session.ts'
import { useLoad } from '../lib/useLoad.ts'
import './Users.css'

export function Users(props: { admin: Admin }) {
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(1)
  const [open, setOpen] = useState<UserRow | null>(null)
  const list = useLoad(() => fetchUsers(query, page), [query, page])
  const isAdmin = props.admin.role === 'admin'

  return (
    <section className="page">
      <header className="page__head">
        <div>
          <h1 className="page__title">Usuários</h1>
          <p className="page__lede">Contas gratuitas e da Pinha Cloud, por pseudônimo. Usar o app não exige conta, então quem não entrou não aparece aqui.</p>
        </div>
        <form
          className="users__search"
          onSubmit={(e) => {
            e.preventDefault()
            setPage(1)
            setQuery(search.trim())
          }}
        >
          <input className="input" placeholder="Pseudônimo (L-7F3A9C)" value={search} maxLength={20} pattern="[A-Za-z0-9-]*" onChange={(e) => setSearch(e.target.value)} aria-label="Buscar por pseudônimo" />
          <button className="button" type="submit">Buscar</button>
        </form>
      </header>
      <Status loading={list.loading && !list.data} error={list.error} />
      {list.data && (
        <div className="block">
          <table className="table">
            <thead>
              <tr>
                <th>Pseudônimo</th><th>Plano</th><th>Plataformas</th><th className="num">Livros na nuvem</th><th>Última vez</th>
              </tr>
            </thead>
            <tbody>
              {list.data.users.map((u) => (
                <tr key={u.id} data-clickable={isAdmin} onClick={() => isAdmin && setOpen(u)}>
                  <td className="mono">{u.pseudonym}</td>
                  <td>{u.plan === 'cloud' ? <span className="badge badge--cloud">Nuvem · {label(u.store ?? '')}</span> : <span className="badge">Grátis</span>}</td>
                  <td>{u.platforms.map(label).join(', ') || '—'}</td>
                  <td className="num">{formatInt(u.cloudFiles)} · {formatBytes(u.cloudBytes)}</td>
                  <td>{formatDateTime(u.lastSeenAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="users__pager">
            <span className="note">{formatInt(list.data.total)} contas</span>
            <button className="button" disabled={page <= 1} onClick={() => setPage(page - 1)}>Anterior</button>
            <button className="button" disabled={page * list.data.pageSize >= list.data.total} onClick={() => setPage(page + 1)}>Próxima</button>
          </div>
          {!isAdmin && <p className="note">Abrir uma conta é só para administradores.</p>}
        </div>
      )}
      {open && (
        <UserDrawer
          user={open}
          onClose={() => setOpen(null)}
          onDeleted={() => {
            setOpen(null)
            list.reload()
          }}
        />
      )}
    </section>
  )
}

function UserDrawer(props: { user: UserRow; onClose: () => void; onDeleted: () => void }) {
  const detail = useLoad(() => fetchUser(props.user.id), [props.user.id])
  const [reason, setReason] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  const remove = async () => {
    setBusy(true)
    try {
      await deleteUser(props.user.id, reason.trim())
      props.onDeleted()
    } catch (e) {
      setMessage(e instanceof ApiError ? e.userMessage : 'Não foi possível excluir.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="drawer" role="dialog" aria-modal="true" aria-label={`Conta ${props.user.pseudonym}`}>
      <div className="drawer__backdrop" onClick={props.onClose} />
      <div className="drawer__panel">
        <header className="drawer__head">
          <div>
            <h2 className="page__title mono">{props.user.pseudonym}</h2>
            <p className="note">Esta abertura ficou registrada na auditoria.</p>
          </div>
          <button className="button" onClick={props.onClose}>Fechar</button>
        </header>
        <Status loading={detail.loading} error={detail.error} />
        {detail.data && (
          <div className="drawer__body">
            <section className="block">
              <h3 className="block__title">Nuvem</h3>
              <p>{plural(detail.data.cloud.files, 'livro', 'livros')} · {formatBytes(detail.data.cloud.bytes)} de {formatBytes(detail.data.cloud.quotaBytes)}</p>
              <table className="table">
                <thead><tr><th>Coleção sincronizada</th><th className="num">Ativos</th><th className="num">Com lápides</th></tr></thead>
                <tbody>
                  {detail.data.library.map((l) => (
                    <tr key={l.collection}><td>{l.collection}</td><td className="num">{formatInt(l.live)}</td><td className="num">{formatInt(l.total)}</td></tr>
                  ))}
                </tbody>
              </table>
              <p className="note">Só contagens: esta tela não mostra que livros a pessoa lê.</p>
            </section>
            <section className="block">
              <h3 className="block__title">Assinaturas</h3>
              {detail.data.entitlements.length === 0 ? <p className="note">Nenhuma.</p> : (
                <table className="table">
                  <thead><tr><th>Loja</th><th>Estado</th><th>Vence</th></tr></thead>
                  <tbody>
                    {detail.data.entitlements.map((e, i) => (
                      <tr key={i}><td>{label(String(e.store))}</td><td>{String(e.status)}</td><td>{e.expires_at ? formatDateTime(String(e.expires_at)) : '—'}</td></tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
            <section className="block">
              <h3 className="block__title">Linha do tempo (últimos 200 eventos)</h3>
              <ol className="timeline">
                {detail.data.timeline.map((t, i) => (
                  <li key={i}>
                    <span className="note num">{formatDateTime(t.ts)}</span> <strong>{label(t.name)}</strong>{' '}
                    <span className="note">{label(t.platform)} {t.app_version}</span>
                    {Object.keys(t.props ?? {}).length > 0 && <code className="timeline__props">{JSON.stringify(t.props)}</code>}
                  </li>
                ))}
              </ol>
            </section>
            <section className="block">
              <h3 className="block__title">Pedidos LGPD</h3>
              <div className="drawer__actions">
                <button className="button" onClick={() => exportUser(props.user.id, props.user.pseudonym).catch(() => setMessage('Não foi possível exportar.'))}>
                  Exportar dados (JSON)
                </button>
                {!confirming ? (
                  <button className="button button--danger" onClick={() => setConfirming(true)}>Excluir conta…</button>
                ) : (
                  <div className="drawer__confirm">
                    <label>
                      Motivo (registrado na auditoria)
                      <input className="input" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} placeholder="Pedido LGPD recebido por e-mail em…" />
                    </label>
                    <p className="note">Apaga biblioteca, livros, eventos e o acesso à Apple ID. Não se desfaz. A assinatura na loja não é cancelada.</p>
                    <button className="button button--danger" disabled={busy || reason.trim().length < 5} onClick={remove}>
                      {busy ? 'Excluindo…' : `Excluir ${props.user.pseudonym}`}
                    </button>
                  </div>
                )}
              </div>
              {message && <p className="error" role="alert">{message}</p>}
            </section>
          </div>
        )}
      </div>
    </div>
  )
}
