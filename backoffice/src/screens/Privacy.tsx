/**
 * B06 · Privacidade e dados: a lista fechada de eventos, a retenção, os
 * pedidos LGPD atendidos e o registro de auditoria.
 */

import { Status } from '../components/PeriodPicker.tsx'
import { formatDateTime, formatInt } from '../lib/format.ts'
import { fetchAudit, fetchPrivacy } from '../lib/metrics.ts'
import { useLoad } from '../lib/useLoad.ts'

const ACTIONS: Record<string, string> = {
  login: 'entrou no backoffice',
  'user.view': 'abriu a conta',
  'user.export': 'exportou a conta',
  'user.delete': 'excluiu a conta',
  'admin.invite': 'convidou',
  'admin.update': 'alterou o acesso de',
  'admin.revoke': 'revogou o acesso de',
}

const ORIGINS: Record<string, string> = { app: 'pelo app', backoffice: 'pelo backoffice', retention: 'retenção automática' }

export function Privacy() {
  const privacy = useLoad(fetchPrivacy, [])
  const audit = useLoad(fetchAudit, [])
  const p = privacy.data

  return (
    <section className="page">
      <header className="page__head">
        <div>
          <h1 className="page__title">Privacidade e dados</h1>
          <p className="page__lede">O que o Pinha coleta, quanto tempo guarda e quem mexeu no quê.</p>
        </div>
      </header>
      <Status loading={privacy.loading && !p} error={privacy.error} />
      {p && (
        <>
          <div className="grid">
            <div className="block">
              <span className="note">Eventos brutos</span>
              <strong>{p.retention.months} meses</strong>
              <span className="note">Depois, só os agregados por dia. Partições: {p.retention.partitions.length}</span>
            </div>
            <div className="block">
              <span className="note">Nuvem depois de cancelar</span>
              <strong>{p.retention.cloudGraceDays} dias só leitura</strong>
              <span className="note">Depois, biblioteca e livros apagados</span>
            </div>
            <div className="block">
              <span className="note">Consentimentos revogados (30 dias)</span>
              <strong>{formatInt(p.consentRevokedLast30Days)}</strong>
              <span className="note">Contados sem identificador</span>
            </div>
          </div>

          <div className="block">
            <h2 className="block__title">Lista fechada de eventos · versão {p.catalog.version}</h2>
            <p className="block__note">Evento fora da lista é recusado; propriedade fora da lista é descartada. Texto só no título e no autor do livro, e só de contas que aceitaram os termos.</p>
            <table className="table">
              <thead><tr><th>Evento</th><th>Pergunta que responde</th><th>Propriedades</th></tr></thead>
              <tbody>
                {p.catalog.events.map((e) => (
                  <tr key={e.name}>
                    <td className="mono">{e.name}{e.serverOnly && <span className="badge"> servidor</span>}{e.requiresAccount && <span className="badge"> só com conta</span>}</td>
                    <td>{e.answers}</td>
                    <td>
                      {e.props.length === 0 ? '—' : e.props.map((prop) => (
                        <div key={prop.name}>
                          <code>{prop.name}</code>{' '}
                          <span className="note">
                            {prop.type === 'enum' && (prop.values!.length > 6 ? `${prop.values!.length} valores fixos` : prop.values!.join(' | '))}
                            {prop.type === 'int' && `inteiro ${prop.range![0]}–${formatInt(prop.range![1])}`}
                            {prop.type === 'bool' && 'sim/não'}
                            {prop.type === 'text' && `texto de até ${prop.maxLength} caracteres`}
                          </span>
                        </div>
                      ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="block">
            <h2 className="block__title">Pedidos atendidos</h2>
            {p.requests.length === 0 ? <p className="note">Nenhum pedido ainda.</p> : (
              <table className="table">
                <thead><tr><th>Quando</th><th>Pedido</th><th>Titular</th><th>Origem</th><th>Resultado</th></tr></thead>
                <tbody>
                  {p.requests.map((r) => (
                    <tr key={r.id}>
                      <td>{formatDateTime(r.created_at)}</td>
                      <td>{r.kind === 'delete' ? 'Exclusão' : 'Exportação'}</td>
                      <td className="mono">{r.subject_pseudonym}</td>
                      <td>{ORIGINS[r.origin] ?? r.origin}{r.admin_name ? ` · ${r.admin_name}` : ''}</td>
                      <td className="note">{r.summary ? Object.entries(r.summary).map(([k, v]) => `${k}: ${formatInt(v)}`).join(' · ') : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}

      <div className="block">
        <h2 className="block__title">Registro de auditoria</h2>
        <p className="block__note">Toda entrada, abertura de conta, exportação e exclusão feita aqui.</p>
        <Status loading={audit.loading && !audit.data} error={audit.error} />
        {audit.data && (
          <table className="table">
            <thead><tr><th>Quando</th><th>Quem</th><th>O quê</th><th>Alvo</th></tr></thead>
            <tbody>
              {audit.data.map((a) => (
                <tr key={a.id}>
                  <td>{formatDateTime(a.at)}</td>
                  <td>{a.adminName}</td>
                  <td>{ACTIONS[a.action] ?? a.action}{typeof a.detail?.reason === 'string' ? ` — “${a.detail.reason}”` : ''}</td>
                  <td className="mono">{a.target ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  )
}
