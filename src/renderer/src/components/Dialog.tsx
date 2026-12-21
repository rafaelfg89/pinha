import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Info, Timer, Trash2 } from 'lucide-react'
import { useI18n } from '../i18n'

/**
 * Avisos do app (Figma › v2/Aviso · desktop), no lugar dos alertas do sistema:
 * cartão central de 480 com véu de tinta. Esc e o botão da esquerda fecham sem fazer nada;
 * o foco começa na saída segura quando a ação apaga algo.
 */
export type DialogKind = 'confirm' | 'destructive' | 'info'

export interface ConfirmOptions {
  kind?: Exclude<DialogKind, 'info'>
  title: string
  message: string
  /** Rótulo da ação (botão da direita). */
  confirm: string
  /** Rótulo da saída segura (botão da esquerda). */
  cancel: string
}

export interface InfoOptions {
  title: string
  message: string
  /** Rótulo do único botão; o padrão é "Entendi". */
  ok?: string
}

interface DialogApi {
  confirm: (options: ConfirmOptions) => Promise<boolean>
  info: (options: InfoOptions) => Promise<void>
}

interface Request {
  kind: DialogKind
  title: string
  message: string
  confirm: string
  cancel?: string
  resolve: (value: boolean) => void
}

const DialogContext = createContext<DialogApi | null>(null)

export function useDialog(): DialogApi {
  const api = useContext(DialogContext)
  if (!api) throw new Error('useDialog must be used inside DialogProvider')
  return api
}

export function DialogProvider({ children }: { children: ReactNode }): ReactNode {
  const { t } = useI18n()
  // Um aviso por vez; os outros esperam na fila.
  const [queue, setQueue] = useState<Request[]>([])

  const push = useCallback((r: Request) => setQueue((q) => [...q, r]), [])

  const api = useMemo<DialogApi>(
    () => ({
      confirm: (o) =>
        new Promise<boolean>((resolve) =>
          push({ kind: o.kind ?? 'confirm', title: o.title, message: o.message, confirm: o.confirm, cancel: o.cancel, resolve })
        ),
      info: (o) =>
        new Promise<void>((resolve) =>
          push({ kind: 'info', title: o.title, message: o.message, confirm: o.ok ?? t('dialog.ok'), resolve: () => resolve() })
        )
    }),
    [push, t]
  )

  // Rede de segurança: qualquer window.alert (por exemplo, o JavaScript de um PDF) vira um aviso do app.
  useEffect(() => {
    const original = window.alert
    window.alert = (message?: unknown) => void api.info({ title: 'Pinha Book', message: String(message ?? '') })
    return () => {
      window.alert = original
    }
  }, [api])

  const current = queue[0]
  const close = useCallback(
    (value: boolean) => {
      current?.resolve(value)
      setQueue((q) => q.slice(1))
    },
    [current]
  )

  return (
    <DialogContext.Provider value={api}>
      {children}
      {current && <DialogCard key={queue.length + current.title} request={current} onClose={close} />}
    </DialogContext.Provider>
  )
}

const BADGE: Record<DialogKind, ReactNode> = {
  confirm: <Timer strokeWidth={2} />,
  destructive: <Trash2 strokeWidth={2} />,
  info: <Info strokeWidth={2} />
}

function DialogCard({ request, onClose }: { request: Request; onClose: (value: boolean) => void }): ReactNode {
  const titleId = useId()
  const bodyId = useId()
  const cardRef = useRef<HTMLDivElement>(null)
  const safeRef = useRef<HTMLButtonElement>(null)
  const actionRef = useRef<HTMLButtonElement>(null)
  const { kind } = request

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    // O resto do app fica inerte enquanto o aviso está aberto.
    const app = document.querySelector('.app')
    app?.setAttribute('inert', '')
    ;(kind === 'destructive' ? safeRef.current : actionRef.current)?.focus()
    return () => {
      app?.removeAttribute('inert')
      previous?.focus?.()
    }
  }, [kind])

  const onKeyDown = (e: React.KeyboardEvent): void => {
    // Atalhos das telas de trás (setas do leitor, Esc da busca) não valem enquanto o aviso está aberto.
    e.stopPropagation()
    if (e.key === 'Escape') {
      e.preventDefault()
      onClose(false)
    } else if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) {
      // Com o foco num botão, o Enter aciona aquele botão; fora deles, confirma.
      e.preventDefault()
      onClose(true)
    } else if (e.key === 'Tab') {
      const focusable = [...(cardRef.current?.querySelectorAll<HTMLElement>('button') ?? [])]
      if (!focusable.length) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first.focus()
      }
    }
  }

  return createPortal(
    <div className="dialog-veil" onKeyDown={onKeyDown} onMouseDown={(e) => e.target === e.currentTarget && e.preventDefault()}>
      <div
        ref={cardRef}
        className={`dialog-card dialog-${kind}`}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
      >
        <div className="dialog-top">
          <span className="dialog-badge" aria-hidden>
            {BADGE[kind]}
          </span>
          <div className="dialog-texts">
            <h2 id={titleId} className="t-h3">
              {request.title}
            </h2>
            <p id={bodyId} className="t-body c-secondary">
              {request.message}
            </p>
          </div>
        </div>
        <div className="dialog-actions">
          {request.cancel && (
            <button ref={safeRef} type="button" className="btn btn-secondary" onClick={() => onClose(false)}>
              {request.cancel}
            </button>
          )}
          <button
            ref={actionRef}
            type="button"
            className={`btn ${kind === 'destructive' ? 'btn-danger' : 'btn-primary'}`}
            onClick={() => onClose(true)}
          >
            {request.confirm}
          </button>
        </div>
      </div>
    </div>,
    document.body
  )
}
