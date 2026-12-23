import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Check, Info, Timer, Trash2, type LucideIcon } from 'lucide-react'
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
  /** Só quando a pessoa precisa saber algo para decidir. */
  message?: string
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

export interface MenuOption {
  id: string
  label: string
  icon?: LucideIcon
  destructive?: boolean
  /** Lista de escolha única: marca a opção atual (e o foco começa nela). */
  selected?: boolean
}

export interface OptionsRequest {
  title: string
  subtitle?: string
  options: MenuOption[]
}

interface DialogApi {
  confirm: (options: ConfirmOptions) => Promise<boolean>
  info: (options: InfoOptions) => Promise<void>
  /** Lista de opções da marca (Figma › AV4, AV6). Devolve o id escolhido, ou null. */
  options: (request: OptionsRequest) => Promise<string | null>
}

type Request =
  | { type: 'alert'; kind: DialogKind; title: string; message?: string; confirm: string; cancel?: string; resolve: (v: boolean) => void }
  | { type: 'options'; request: OptionsRequest; resolve: (v: string | null) => void }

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
  const seq = useRef(0)
  const push = useCallback((r: Request) => setQueue((q) => [...q, r]), [])

  const api = useMemo<DialogApi>(
    () => ({
      confirm: (o) =>
        new Promise<boolean>((resolve) =>
          push({ type: 'alert', kind: o.kind ?? 'confirm', title: o.title, message: o.message, confirm: o.confirm, cancel: o.cancel, resolve })
        ),
      info: (o) =>
        new Promise<void>((resolve) =>
          push({ type: 'alert', kind: 'info', title: o.title, message: o.message, confirm: o.ok ?? t('dialog.ok'), resolve: () => resolve() })
        ),
      options: (request) => new Promise<string | null>((resolve) => push({ type: 'options', request, resolve }))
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
  const key = useMemo(() => ++seq.current, [current])
  const done = useCallback(() => setQueue((q) => q.slice(1)), [])

  return (
    <DialogContext.Provider value={api}>
      {children}
      {current?.type === 'alert' && (
        <AlertCard
          key={key}
          request={current}
          onClose={(v) => {
            current.resolve(v)
            done()
          }}
        />
      )}
      {current?.type === 'options' && (
        <OptionsCard
          key={key}
          request={current.request}
          onClose={(v) => {
            current.resolve(v)
            done()
          }}
        />
      )}
    </DialogContext.Provider>
  )
}

// ---------- Moldura comum (véu, foco preso, Esc) ----------

const FOCUSABLE = 'button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])'
/** Molduras abertas, da mais antiga para a mais nova: só a do topo recebe teclado e mouse. */
const stack: HTMLElement[] = []

interface ModalProps {
  labelledBy: string
  describedBy?: string
  role?: 'dialog' | 'alertdialog'
  className?: string
  onClose: () => void
  /** Onde o foco começa; o padrão é o primeiro elemento focável. */
  initialFocus?: React.RefObject<HTMLElement | null>
  /** Teclas extras (Enter para confirmar, setas na lista). */
  onKeyDown?: (e: React.KeyboardEvent) => void
  children: ReactNode
}

/** Moldura de diálogo da marca: véu de tinta dentro da janela, cartão central, foco preso. */
export function Modal({ labelledBy, describedBy, role = 'dialog', className = '', onClose, initialFocus, onKeyDown, children }: ModalProps): ReactNode {
  const veilRef = useRef<HTMLDivElement>(null)
  const cardRef = useRef<HTMLDivElement>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    const veil = veilRef.current
    if (!veil) return
    const previous = document.activeElement as HTMLElement | null
    const app = document.querySelector('.app')
    app?.setAttribute('inert', '')
    stack.at(-1)?.setAttribute('inert', '')
    stack.push(veil)
    const target = initialFocus?.current ?? cardRef.current?.querySelector<HTMLElement>(FOCUSABLE)
    target?.focus()
    return () => {
      stack.splice(stack.indexOf(veil), 1)
      const below = stack.at(-1)
      if (below) below.removeAttribute('inert')
      else app?.removeAttribute('inert')
      previous?.focus?.()
    }
    // A moldura monta uma vez; o foco inicial só importa na abertura.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Um botão que fica desativado enquanto espera a resposta solta o foco para a página: o Esc
  // ainda precisa fechar a moldura de cima, e o Tab precisa voltar para dentro dela.
  useEffect(() => {
    const veil = veilRef.current
    if (!veil) return
    const onKey = (e: KeyboardEvent): void => {
      if (stack.at(-1) !== veil || veil.contains(document.activeElement)) return
      if (e.key === 'Escape') {
        e.preventDefault()
        onCloseRef.current()
      } else if (e.key === 'Tab') {
        e.preventDefault()
        cardRef.current?.querySelector<HTMLElement>(FOCUSABLE)?.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  const keyDown = (e: React.KeyboardEvent): void => {
    // Atalhos das telas de trás (setas do leitor, Esc da busca) não valem enquanto o diálogo está aberto.
    e.stopPropagation()
    if (e.key === 'Escape') {
      e.preventDefault()
      onCloseRef.current()
      return
    }
    if (e.key === 'Tab') {
      const focusable = [...(cardRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])]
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
      return
    }
    onKeyDown?.(e)
  }

  return createPortal(
    <div
      ref={veilRef}
      className="dialog-veil"
      onKeyDown={keyDown}
      onMouseDown={(e) => e.target === e.currentTarget && e.preventDefault()}
    >
      <div ref={cardRef} className={`dialog-card ${className}`} role={role} aria-modal="true" aria-labelledby={labelledBy} aria-describedby={describedBy}>
        {children}
      </div>
    </div>,
    document.body
  )
}

// ---------- Aviso (confirmação, destrutivo, informativo) ----------

const BADGE: Record<DialogKind, ReactNode> = {
  confirm: <Timer strokeWidth={2} />,
  destructive: <Trash2 strokeWidth={2} />,
  info: <Info strokeWidth={2} />
}

function AlertCard({ request, onClose }: { request: Extract<Request, { type: 'alert' }>; onClose: (value: boolean) => void }): ReactNode {
  const titleId = useId()
  const bodyId = useId()
  const safeRef = useRef<HTMLButtonElement>(null)
  const actionRef = useRef<HTMLButtonElement>(null)
  const { kind } = request

  return (
    <Modal
      role="alertdialog"
      className={`dialog-${kind}`}
      labelledBy={titleId}
      describedBy={request.message ? bodyId : undefined}
      onClose={() => onClose(false)}
      initialFocus={kind === 'destructive' ? safeRef : actionRef}
      onKeyDown={(e) => {
        // Com o foco num botão, o Enter aciona aquele botão; fora deles, confirma.
        if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) {
          e.preventDefault()
          onClose(true)
        }
      }}
    >
      <div className="dialog-top">
        <span className="dialog-badge" aria-hidden>
          {BADGE[kind]}
        </span>
        <div className="dialog-texts">
          <h2 id={titleId} className="t-h3">
            {request.title}
          </h2>
          {request.message && (
            <p id={bodyId} className="t-body c-secondary">
              {request.message}
            </p>
          )}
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
    </Modal>
  )
}

// ---------- Lista de opções ----------

function OptionsCard({ request, onClose }: { request: OptionsRequest; onClose: (value: string | null) => void }): ReactNode {
  const { t } = useI18n()
  const titleId = useId()
  const subId = useId()
  const listRef = useRef<HTMLDivElement>(null)
  const selectedRef = useRef<HTMLButtonElement>(null)
  const single = request.options.some((o) => o.selected !== undefined)

  const move = (dir: 1 | -1): void => {
    const items = [...(listRef.current?.querySelectorAll<HTMLButtonElement>('.option-item') ?? [])]
    const i = items.indexOf(document.activeElement as HTMLButtonElement)
    items[(i + dir + items.length) % items.length]?.focus()
  }

  return (
    <Modal
      className="dialog-options"
      initialFocus={request.options.some((o) => o.selected) ? selectedRef : undefined}
      labelledBy={titleId}
      describedBy={request.subtitle ? subId : undefined}
      onClose={() => onClose(null)}
      onKeyDown={(e) => {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault()
          move(e.key === 'ArrowDown' ? 1 : -1)
        }
      }}
    >
      <div className="dialog-texts">
        <h2 id={titleId} className="t-h3">
          {request.title}
        </h2>
        {request.subtitle && (
          <p id={subId} className="t-caption c-secondary">
            {request.subtitle}
          </p>
        )}
      </div>
      <div ref={listRef} className="option-list" role="menu" aria-labelledby={titleId}>
        {request.options.map((o) => {
          const Icon = o.icon
          return (
            <button
              key={o.id}
              ref={o.selected ? selectedRef : undefined}
              type="button"
              role={single ? 'menuitemradio' : 'menuitem'}
              aria-checked={single ? !!o.selected : undefined}
              className={`option-item ${o.destructive ? 'danger' : ''}`}
              onClick={() => onClose(o.id)}
            >
              {Icon && <Icon strokeWidth={2} aria-hidden />}
              {o.label}
              {o.selected && <Check className="option-check" strokeWidth={2.5} aria-hidden />}
            </button>
          )
        })}
      </div>
      <div className="dialog-actions">
        <button type="button" className="btn btn-text btn-sm" onClick={() => onClose(null)}>
          {t('dialog.cancel')}
        </button>
      </div>
    </Modal>
  )
}
