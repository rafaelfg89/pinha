import { useState } from 'react'
import { Card, Dialog, Row } from '../components/Pieces.tsx'
import { deleteMyAccount, downloadMyData, messageOf } from '../lib/api.ts'

export function DataScreen({ onLeave }: { onLeave: () => void }) {
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const run = (action: () => Promise<void>, after?: () => void) => {
    setBusy(true)
    setError(null)
    action()
      .then(after, (e: unknown) => setError(messageOf(e)))
      .finally(() => setBusy(false))
  }

  return (
    <>
      <h1>Dados e privacidade</h1>
      <Card title="Seus dados">
        <Row
          title="Baixar meus dados"
          detail="Livros, notas, palavras e histórico num arquivo só"
          action={<button className="link" disabled={busy} onClick={() => run(downloadMyData)}>{busy && !confirming ? 'Preparando…' : 'Baixar'}</button>}
        />
        <Row title="Como cuidamos deles" detail="O que guardamos, para quê e por quanto tempo" action={<a href="/privacidade/">Ler a política</a>} />
      </Card>
      {error && !confirming && <p className="error" role="alert">{error}</p>}
      <section className="aside">
        <div>
          <h2>Excluir a conta</h2>
          <p>Apaga a conta e os livros na nuvem, e cancela a assinatura. Não dá para desfazer.</p>
        </div>
        <button className="link link--danger" onClick={() => setConfirming(true)}>Excluir minha conta</button>
      </section>
      {confirming && (
        <Dialog title="Excluir a conta de vez?" onClose={() => !busy && setConfirming(false)}>
          <p>Seus livros na nuvem, notas e palavras sincronizadas serão apagados, e não haverá outra cobrança. O que está nos seus aparelhos continua com você.</p>
          {error && <p className="error" role="alert">{error}</p>}
          <div className="dialog__actions">
            <button className="button button--line" autoFocus disabled={busy} onClick={() => setConfirming(false)}>Manter a conta</button>
            <button className="button button--danger" disabled={busy} onClick={() => run(deleteMyAccount, onLeave)}>{busy ? 'Um instante…' : 'Excluir a conta'}</button>
          </div>
        </Dialog>
      )}
    </>
  )
}
