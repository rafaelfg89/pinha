/**
 * BK2 · Clubes e BK3 · revisão da busca.
 *
 * Os clubes sem conteúdo: nome, tipo, dono por pseudônimo, tamanho, movimento
 * e denúncias abertas. O detalhe mostra o livro, a etapa e a atividade
 * (encontros, denúncias, entradas), nunca uma mensagem. Abrir o detalhe e
 * suspender deixam rastro em `admin_audit`.
 *
 * Com o filtro "Busca: aguardando", vira a fila da revisão: o detalhe mostra o
 * que vai aparecer na busca (nome, sobre e livros) e as decisões aprovar ou
 * recusar, que também ficam na auditoria e avisam o dono.
 */

import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Status } from '../components/PeriodPicker.tsx'
import { formatDate, formatDateTime, formatInt } from '../lib/format.ts'
import { fetchClub, fetchClubs, reviewListing, setClubSuspended, type ClubActivity, type ClubAdmin, type ClubListing, type ClubRow } from '../lib/metrics.ts'
import { ApiError } from '../lib/session.ts'
import { useLoad } from '../lib/useLoad.ts'
import { REASONS } from '../lib/moderation.ts'
import './Clubs.css'

const POLICY: Record<ClubRow['joinPolicy'], string> = { invite: 'Por convite', approval: 'Com aprovação', open: 'Aberto' }
const LISTING: Record<ClubListing, string> = { hidden: 'fora da busca', pending: 'aguardando revisão', listed: 'na busca', rejected: 'recusado na busca' }
const STATUS: Record<ClubRow['status'], string> = { active: 'Ativo', read_only: 'Só leitura', suspended: 'Suspenso', closed: 'Encerrado' }

function activityText(a: ClubActivity): { title: string; sub: string } {
  const stage = 'stage' in a && a.stage ? ` · capítulos ${a.stage.first} a ${a.stage.last}` : ''
  switch (a.kind) {
    case 'meeting_scheduled':
      return { title: 'Encontro marcado', sub: `${formatDateTime(a.startsAt)}${stage}` }
    case 'meeting_held':
      return { title: 'Encontro realizado', sub: `${formatDateTime(a.startsAt)}${stage}` }
    case 'report_received':
      return { title: 'Denúncia recebida', sub: `${REASONS[a.reason]} · ${a.status === 'open' ? 'aberta' : 'respondida'}` }
    case 'member_joined':
      return { title: a.status === 'active' ? 'Pessoa entrou' : a.status === 'pending' ? 'Pedido para entrar' : a.status === 'waitlisted' ? 'Na lista de espera' : 'Pessoa saiu', sub: a.who ?? 'conta excluída' }
  }
}

export function Clubs() {
  const [search, setSearch] = useState('')
  const [policy, setPolicy] = useState<ClubRow['joinPolicy'] | 'all'>('all')
  const [state, setState] = useState<'active' | 'paused' | 'all'>('all')
  const [listing, setListing] = useState<'pending' | 'listed' | 'rejected' | 'all'>('all')
  const [openId, setOpenId] = useState<string | null>(null)
  const list = useLoad(() => fetchClubs(listing === 'all' ? undefined : listing), [listing])

  const q = search.trim().toLowerCase()
  const rows = (list.data ?? []).filter(
    (c) =>
      (!q || c.name.toLowerCase().includes(q)) &&
      (policy === 'all' || c.joinPolicy === policy) &&
      (state === 'all' || (state === 'active' ? c.status === 'active' : c.status !== 'active')),
  )

  return (
    <section className="page page--split">
      <header className="page__head">
        <div>
          <h1 className="page__title">Clubes</h1>
          <p className="page__lede">Os clubes, por pseudônimo do dono. Nenhuma mensagem aparece aqui.</p>
        </div>
      </header>
      <div className="split">
        <div className="block split__list">
          <div className="filters">
            <input className="input filters__search" placeholder="Buscar por nome do clube" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Buscar por nome do clube" />
            <select className="input" value={policy} onChange={(e) => setPolicy(e.target.value as ClubRow['joinPolicy'] | 'all')} aria-label="Tipo">
              <option value="all">Tipo: todos</option>
              <option value="open">Aberto</option>
              <option value="invite">Convite</option>
              <option value="approval">Aprovação</option>
            </select>
            <select className="input" value={listing} onChange={(e) => { setListing(e.target.value as typeof listing); setOpenId(null) }} aria-label="Busca">
              <option value="all">Busca: todos</option>
              <option value="pending">Busca: aguardando</option>
              <option value="listed">Na busca</option>
              <option value="rejected">Recusados na busca</option>
            </select>
            <select className="input" value={state} onChange={(e) => setState(e.target.value as 'active' | 'paused' | 'all')} aria-label="Situação">
              <option value="all">Situação: todos</option>
              <option value="active">Ativos</option>
              <option value="paused">Pausados ou suspensos</option>
            </select>
          </div>
          <Status loading={list.loading && !list.data} error={list.error} />
          {list.data && (rows.length === 0 ? (
            <p className="note">Nenhum clube por aqui.</p>
          ) : (
            <table className="table">
              <thead>
                <tr><th>Clube</th><th>Tipo</th><th>Dono</th><th className="num">Total</th>{listing === 'pending' ? <th>Pediu em</th> : <th className="num">Mensagens (30d)</th>}<th>Denúncias</th></tr>
              </thead>
              <tbody>
                {rows.map((c) => (
                  <tr key={c.id} data-clickable="true" aria-selected={openId === c.id} onClick={() => setOpenId(c.id)}>
                    <td>{c.name}{c.status !== 'active' && <span className="badge badge--warn"> {STATUS[c.status]}</span>}</td>
                    <td>{POLICY[c.joinPolicy]}</td>
                    <td className="mono">{c.owner ?? '—'}</td>
                    <td className="num">{formatInt(c.members)}</td>
                    {listing === 'pending' ? <td>{c.listingRequestedAt ? formatDateTime(c.listingRequestedAt) : '—'}</td> : <td className="num">{formatInt(c.posts30d)}</td>}
                    <td>{c.openReports ? `${c.openReports} aberta${c.openReports > 1 ? 's' : ''}` : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ))}
        </div>
        <aside className="block split__detail" aria-live="polite">
          {openId ? <ClubPanel key={openId} id={openId} onChanged={list.reload} /> : <p className="note">Escolha um clube para ver o livro e a atividade.</p>}
        </aside>
      </div>
    </section>
  )
}

function ClubPanel(props: { id: string; onChanged: () => void }) {
  const navigate = useNavigate()
  const detail = useLoad(() => fetchClub(props.id), [props.id])
  const [reason, setReason] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const c = detail.data
  const suspended = c?.status === 'suspended'

  const toggle = async () => {
    if (!c) return
    setBusy(true)
    setMessage(null)
    try {
      await setClubSuspended(c.id, !suspended, reason.trim())
      setConfirming(false)
      setReason('')
      detail.reload()
      props.onChanged()
    } catch (e) {
      setMessage(e instanceof ApiError ? e.userMessage : 'Não foi possível registrar.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Status loading={detail.loading && !c} error={detail.error} />
      {c && (
        <div className="panel">
          <h2 className="panel__title">{c.name}</h2>
          <dl className="facts">
            <dt>Criado</dt><dd>{formatDate(c.createdAt)} · por <span className="mono">{c.owner ?? '—'}</span></dd>
            <dt>Tipo</dt><dd>{POLICY[c.joinPolicy]} · {STATUS[c.status].toLowerCase()}</dd>
            <dt>Livro</dt><dd>{c.book ? `${c.book.title}${c.book.stage ? ` · etapa ${c.book.stage} de ${c.book.stages}` : ''}` : '—'}</dd>
            <dt>Pessoas</dt><dd>{formatInt(c.members)} de {formatInt(c.memberLimit)}</dd>
            <dt>Busca</dt><dd>{LISTING[c.listing]}{c.listing === 'pending' && c.listingRequestedAt ? ` desde ${formatDateTime(c.listingRequestedAt)}` : ''}</dd>
          </dl>
          {c.listing === 'pending' && <ListingReview club={c} onDone={() => { detail.reload(); props.onChanged() }} />}
          <h3 className="block__title">Atividade</h3>
          {c.activity.length === 0 ? (
            <p className="note">Nada ainda.</p>
          ) : (
            <ol className="thread">
              {c.activity.map((a, i) => {
                const text = activityText(a)
                return (
                  <li key={i}>
                    <div className="thread__head"><strong>{text.title}</strong><span className="note">{formatDateTime(a.at)}</span></div>
                    <p className="note">{text.sub}</p>
                  </li>
                )
              })}
            </ol>
          )}
          <div className="decide">
            <div className="decide__row">
              <button className="button" disabled={!c.openReports} onClick={() => navigate('/reports')}>Ver denúncias{c.openReports ? ` (${c.openReports})` : ''}</button>
              {!confirming && c.status !== 'closed' && (
                <button className={`button ${suspended ? '' : 'button--danger'}`} onClick={() => setConfirming(true)}>
                  {suspended ? 'Reativar clube' : 'Suspender clube'}
                </button>
              )}
            </div>
            {confirming && (
              <div className="decide__confirm">
                <label className="decide__note">
                  Motivo (fica na auditoria)
                  <input className="input" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} autoFocus />
                </label>
                <div className="decide__row">
                  <button className="button" onClick={() => setConfirming(false)}>Cancelar</button>
                  <button className={`button ${suspended ? 'button--primary' : 'button--danger'}`} disabled={busy || reason.trim().length < 3} onClick={toggle}>
                    {busy ? 'Registrando…' : suspended ? 'Reativar' : 'Suspender'}
                  </button>
                </div>
              </div>
            )}
            {message && <p className="error" role="alert">{message}</p>}
          </div>
          <p className="lock-note">Suspender pausa a conversa do clube para todo mundo. Nada é apagado, dá para reativar, e toda ação fica no registro de auditoria.</p>
        </div>
      )}
    </>
  )
}

/** BK3: o que vai aparecer na busca e a decisão. A conversa nunca aparece aqui. */
function ListingReview(props: { club: ClubAdmin; onDone: () => void }) {
  const c = props.club
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const decide = async (approve: boolean) => {
    setBusy(true)
    setMessage(null)
    try {
      await reviewListing(c.id, approve, note.trim())
      props.onDone()
    } catch (e) {
      setMessage(e instanceof ApiError ? e.userMessage : 'Não foi possível registrar a decisão.')
      setBusy(false)
    }
  }
  return (
    <div className="decide">
      <h3 className="block__title">O que vai aparecer na busca</h3>
      <dl className="facts">
        <dt>Nome</dt><dd>{c.name}</dd>
        <dt>Sobre</dt><dd>{c.about ?? '—'}</dd>
        <dt>Lendo agora</dt><dd>{c.book ? `${c.book.title}${c.book.author ? `, ${c.book.author}` : ''}` : '—'}</dd>
        <dt>Próximos</dt><dd>{c.upcoming.length ? c.upcoming.map((b) => b.title).join(' · ') : '—'}</dd>
        <dt>Quem participa</dt><dd>{POLICY[c.joinPolicy]}</dd>
      </dl>
      <label className="decide__note">
        Observação (fica na auditoria, opcional)
        <input className="input" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
      </label>
      <div className="decide__row">
        <button className="button" disabled={busy} onClick={() => decide(false)}>Recusar</button>
        <button className="button button--primary" disabled={busy} onClick={() => decide(true)}>{busy ? 'Registrando…' : 'Aprovar'}</button>
      </div>
      {message && <p className="error" role="alert">{message}</p>}
      <p className="lock-note">Aprovar mostra o nome, o sobre e os livros na busca. Recusar avisa o dono, que pode ajustar e pedir de novo. A decisão fica no registro de auditoria.</p>
    </div>
  )
}
