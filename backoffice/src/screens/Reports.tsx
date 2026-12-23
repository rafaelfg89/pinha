/**
 * BK1 · Denúncias de mensagem e de link de compra.
 *
 * A fila não mostra texto nenhum: clube, motivo, pseudônimo de quem foi
 * denunciado e o prazo de 2 dias úteis. A mensagem e o contexto só aparecem ao
 * abrir uma denúncia, e abrir deixa rastro em `admin_audit` (a API grava).
 * Toda decisão também fica registrada e avisa quem denunciou.
 */

import { useState } from 'react'
import { Status } from '../components/PeriodPicker.tsx'
import { formatDateTime } from '../lib/format.ts'
import { fetchReport, fetchReports, resolveReport, type ReportAction, type ReportReason } from '../lib/metrics.ts'
import { REASONS, dueLabel } from '../lib/moderation.ts'
import { ApiError } from '../lib/session.ts'
import { useLoad } from '../lib/useLoad.ts'
import './Clubs.css'

type Action = { id: ReportAction; label: string; danger?: boolean; help: string }

const POST_ACTIONS: Action[] = [
  { id: 'hide_post', label: 'Ocultar mensagem', help: 'A mensagem some da conversa.' },
  { id: 'warn', label: 'Ocultar e advertir', help: 'Oculta e avisa a pessoa denunciada.' },
  { id: 'remove_member', label: 'Remover do clube', danger: true, help: 'Oculta e tira a pessoa deste clube.' },
  { id: 'suspend_club', label: 'Suspender o clube', danger: true, help: 'Pausa a conversa do clube inteiro.' },
  { id: 'dismiss', label: 'Arquivar sem ação', help: 'Nada muda na conversa.' },
]

// O link é de quem criou o clube: tirar alguém do clube não se aplica, e o link tirado não pode voltar.
const LINK_ACTIONS: Action[] = [
  { id: 'remove_link', label: 'Tirar o link do ar', help: 'O link sai do clube e não pode ser posto de novo.' },
  { id: 'warn', label: 'Tirar e advertir', help: 'Tira o link e avisa quem criou o clube.' },
  { id: 'suspend_club', label: 'Suspender o clube', danger: true, help: 'Pausa a conversa do clube inteiro.' },
  { id: 'dismiss', label: 'Arquivar sem ação', help: 'O link continua no clube.' },
]

export function Reports() {
  const [status, setStatus] = useState<'open' | 'closed'>('open')
  const [reason, setReason] = useState<ReportReason | 'all'>('all')
  const [search, setSearch] = useState('')
  const [openId, setOpenId] = useState<string | null>(null)
  const list = useLoad(() => fetchReports(status), [status])

  const q = search.trim().toLowerCase()
  const rows = (list.data ?? []).filter(
    (r) => (reason === 'all' || r.reason === reason) && (!q || r.club?.toLowerCase().includes(q) || r.reported?.toLowerCase().includes(q)),
  )

  return (
    <section className="page page--split">
      <header className="page__head">
        <div>
          <h1 className="page__title">Denúncias</h1>
          <p className="page__lede">Mensagens denunciadas nos clubes · resposta em até 2 dias úteis.</p>
        </div>
      </header>
      <div className="split">
        <div className="block split__list">
          <div className="filters">
            <input className="input filters__search" placeholder="Buscar por clube ou pseudônimo" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Buscar por clube ou pseudônimo" />
            <div className="segmented" role="group" aria-label="Situação">
              <button aria-pressed={status === 'open'} onClick={() => setStatus('open')}>Abertas</button>
              <button aria-pressed={status === 'closed'} onClick={() => setStatus('closed')}>Respondidas</button>
            </div>
            <select className="input" value={reason} onChange={(e) => setReason(e.target.value as ReportReason | 'all')} aria-label="Motivo">
              <option value="all">Motivo: todos</option>
              {Object.entries(REASONS).map(([id, text]) => (
                <option key={id} value={id}>{text}</option>
              ))}
            </select>
          </div>
          <Status loading={list.loading && !list.data} error={list.error} />
          {list.data && (rows.length === 0 ? (
            <p className="note">{status === 'open' ? 'Nenhuma denúncia esperando resposta.' : 'Nenhuma denúncia respondida ainda.'}</p>
          ) : (
            <table className="table">
              <thead>
                <tr><th>Clube</th><th>Motivo</th><th>Denunciado</th><th className="num">Vezes</th><th>Prazo</th><th>Recebida</th></tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} data-clickable="true" aria-selected={openId === r.id} onClick={() => setOpenId(r.id)}>
                    <td>{r.club ?? '—'}</td>
                    <td>{r.target === 'link' ? 'Link · ' : ''}{REASONS[r.reason]}</td>
                    <td className="mono">{r.reported ?? 'conta excluída'}</td>
                    <td className="num">{r.reportsAgainst}</td>
                    <td className={r.overdue ? 'error' : undefined}>{dueLabel(r)}</td>
                    <td>{formatDateTime(r.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ))}
        </div>
        <aside className="block split__detail" aria-live="polite">
          {openId ? (
            <ReportPanel
              key={openId}
              id={openId}
              onResolved={() => {
                setOpenId(null)
                list.reload()
              }}
            />
          ) : (
            <p className="note">Escolha uma denúncia para ver a mensagem ou o link.</p>
          )}
        </aside>
      </div>
    </section>
  )
}

function ReportPanel(props: { id: string; onResolved: () => void }) {
  const detail = useLoad(() => fetchReport(props.id), [props.id])
  const [chosen, setChosen] = useState<ReportAction | null>(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const d = detail.data

  const decide = async () => {
    if (!chosen) return
    setBusy(true)
    setMessage(null)
    try {
      await resolveReport(props.id, chosen, note.trim())
      props.onResolved()
    } catch (e) {
      setMessage(e instanceof ApiError ? e.userMessage : 'Não foi possível registrar a decisão.')
      setBusy(false)
    }
  }

  return (
    <>
      <Status loading={detail.loading} error={detail.error} />
      {d && (
        <div className="panel">
          <h2 className="panel__title">{d.link ? 'Link de ' : 'Denúncia de '}<span className="mono">{d.reported ?? 'conta excluída'}</span></h2>
          <dl className="facts">
            <dt>Clube</dt><dd>{d.club ?? '—'}{d.clubStatus && d.clubStatus !== 'active' ? ` · ${d.clubStatus === 'suspended' ? 'suspenso' : 'só leitura'}` : ''}</dd>
            <dt>Motivo</dt><dd>{REASONS[d.reason]}{d.note ? ` — “${d.note}”` : ''}</dd>
            <dt>Histórico</dt><dd>{d.previousReports === 0 ? 'Primeira denúncia' : `${d.previousReports} denúncia(s) antes desta`}</dd>
            <dt>Quem denunciou</dt><dd className="mono">{d.reporter ?? 'conta excluída'}</dd>
            <dt>Prazo</dt><dd>{d.status === 'open' ? `Responder até ${formatDateTime(d.dueAt)}` : dueLabel({ ...d, overdue: false })}</dd>
          </dl>
          {d.link ? (
            <>
              <h3 className="block__title">Link denunciado</h3>
              {/* Em texto, sem clique: se for golpe, não abre por engano daqui. */}
              <p className="mono" style={{ wordBreak: 'break-all' }}>{d.link.url}</p>
              <p className="note">
                {d.link.label ? `Rótulo digitado por quem criou: “${d.link.label}”. ` : ''}
                {d.link.online ? 'Ainda está no clube.' : 'Já saiu do clube.'}
              </p>
            </>
          ) : (
            <>
              <h3 className="block__title">Mensagem e contexto</h3>
              <ol className="thread">
                {d.context.map((c, i) => (
                  <li key={i}>
                    <div className="thread__head"><span className="mono">{c.author ?? 'conta excluída'}</span><span className="note">{formatDateTime(c.createdAt)}</span></div>
                    <p>{c.body}</p>
                  </li>
                ))}
                {d.post ? (
                  <li className="thread__reported">
                    <div className="thread__head"><span className="mono">{d.reported ?? 'conta excluída'} · denunciada</span><span className="note">{formatDateTime(d.post.createdAt)}</span></div>
                    <p>{d.post.body}</p>
                    {d.post.hidden && <span className="badge">já oculta</span>}
                  </li>
                ) : (
                  <li><p className="note">A mensagem não existe mais (a conta foi excluída).</p></li>
                )}
              </ol>
            </>
          )}
          {d.status === 'open' && (
            <div className="decide">
              <div className="decide__options" role="radiogroup" aria-label="Decisão">
                {(d.link ? LINK_ACTIONS : POST_ACTIONS).map((a) => (
                  <label key={a.id} className={`decide__option ${a.danger ? 'decide__option--danger' : ''}`}>
                    <input type="radio" name="action" checked={chosen === a.id} onChange={() => setChosen(a.id)} />
                    <span><strong>{a.label}</strong><span className="note">{a.help}</span></span>
                  </label>
                ))}
              </div>
              <label className="decide__note">
                Observação (fica na auditoria, opcional)
                <input className="input" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
              </label>
              <button className={`button ${chosen === 'remove_member' || chosen === 'suspend_club' ? 'button--danger' : 'button--primary'}`} disabled={!chosen || busy} onClick={decide}>
                {busy ? 'Registrando…' : 'Registrar decisão'}
              </button>
              {message && <p className="error" role="alert">{message}</p>}
            </div>
          )}
          <p className="lock-note">Abrir esta denúncia ficou no registro de auditoria. Quem denunciou recebe a resposta no app; a pessoa denunciada (no link, quem criou o clube) recebe um aviso se houver advertência ou remoção.</p>
        </div>
      )}
    </>
  )
}
