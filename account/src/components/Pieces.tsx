/** As peças das telas da conta. No Figma: "v2/Site/*", em Componentes locais. */
import { useEffect, useRef, type ReactNode } from 'react'

export type Tone = 'live' | 'attention' | 'ended'

/** O cartão grande do plano, com o papel colorido atrás. */
export function PlanCard(props: { tone: Tone; tag: string; title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div className={`paper paper--left paper--${{ live: 'butter', attention: 'ember', ended: 'sage' }[props.tone]}`}>
      <section className={`plan-card plan-card--${props.tone}`}>
        <div>
          <span className={`tag tag--${props.tone}`}>{props.tag}</span>
          <h2>{props.title}</h2>
          <p>{props.children}</p>
        </div>
        {props.action}
      </section>
    </div>
  )
}

export function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="card">
      <h2>{title}</h2>
      {children}
    </section>
  )
}

export function Row({ title, detail, value, action }: { title: string; detail?: string; value?: string; action?: ReactNode }) {
  return (
    <div className="row">
      <div>
        <strong>{title}</strong>
        {detail && <span>{detail}</span>}
      </div>
      {value && <strong>{value}</strong>}
      {action}
    </div>
  )
}

/** O `<dialog>` do navegador: foco preso, Esc fecha e o fundo não responde. */
export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className="dialog"
      aria-labelledby="dialog-title"
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
    >
      <h2 id="dialog-title">{title}</h2>
      {children}
    </dialog>
  )
}

export function Loading() {
  return <p className="quiet" role="status">Um instante…</p>
}

export function Problem({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="card" role="alert">
      <h2>Não deu para carregar.</h2>
      <p className="quiet">{message}</p>
      <button className="button button--line" onClick={onRetry}>Tentar de novo</button>
    </div>
  )
}
