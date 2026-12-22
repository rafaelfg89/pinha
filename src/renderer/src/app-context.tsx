import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { useI18n } from './i18n'

export type SavedTab = 'words' | 'pages' | 'quotes'

export type SettingsSection = 'account' | 'cloud' | 'notices' | 'appearance' | 'goals' | 'dictionary' | 'library' | 'privacy' | 'about'

export type Route =
  | { name: 'home' }
  | { name: 'library' }
  | { name: 'reader'; docId?: string; page?: number; nonce?: number }
  | { name: 'saved'; tab?: SavedTab; term?: string }
  | { name: 'stats' }
  | { name: 'clubs'; clubId?: string; stageId?: string; meetingId?: string; invite?: string; nonce?: number }
  | { name: 'paper'; id: string }
  | { name: 'paperNotes'; id: string }
  | { name: 'session'; bookId: string }
  | { name: 'finished' }
  | { name: 'settings'; section?: SettingsSection }
  | { name: 'signIn' }

export interface ToastInput {
  message: string
  action?: { label: string; icon?: ReactNode; onClick: () => void }
  duration?: number
}

interface ToastItem extends ToastInput {
  id: number
}

export interface ProcessingState {
  title: string | null
  done: number
  total: number
}

interface AppCtx {
  route: Route
  go: (r: Route) => void
  openBook: (docId: string, page?: number) => void
  lastDocId: string | null
  toast: (t: ToastInput) => void
  processing: ProcessingState
  setProcessing: (p: ProcessingState) => void
}

const Ctx = createContext<AppCtx | null>(null)

export function useApp(): AppCtx {
  const c = useContext(Ctx)
  if (!c) throw new Error('useApp fora do provider')
  return c
}

export function AppProvider({ children }: { children: ReactNode }): ReactNode {
  const [route, setRoute] = useState<Route>({ name: 'home' })
  const [lastDocId, setLastDocId] = useState<string | null>(null)
  const [toasts, setToasts] = useState<ToastItem[]>([])
  const [processing, setProcessing] = useState<ProcessingState>({ title: null, done: 0, total: 0 })
  const seq = useRef(0)
  const { t: tr } = useI18n()

  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), [])

  const toast = useCallback(
    (t: ToastInput) => {
      const id = ++seq.current
      setToasts((list) => [...list.slice(-2), { ...t, id }])
      setTimeout(() => dismiss(id), t.duration ?? 6000)
    },
    [dismiss]
  )

  const go = useCallback((r: Route) => {
    if (r.name === 'reader' && r.docId) setLastDocId(r.docId)
    setToasts([]) // avisos são da tela atual
    setRoute(r)
  }, [])

  const openBook = useCallback(
    (docId: string, page?: number) => go({ name: 'reader', docId, page, nonce: Date.now() }),
    [go]
  )

  const value = useMemo(
    () => ({ route, go, openBook, lastDocId, toast, processing, setProcessing }),
    [route, go, openBook, lastDocId, toast, processing]
  )

  return (
    <Ctx.Provider value={value}>
      {children}
      <div className="toast-wrap" aria-live="polite">
        {toasts.map((t) => (
          <div className="toast" key={t.id} role="status">
            <span className="message">{t.message}</span>
            {t.action && (
              <button
                className="action"
                onClick={() => {
                  t.action!.onClick()
                  dismiss(t.id)
                }}
              >
                {t.action.icon}
                {t.action.label}
              </button>
            )}
            <button className="close" aria-label={tr('shell.toast.close')} onClick={() => dismiss(t.id)}>
              <X />
            </button>
          </div>
        ))}
      </div>
    </Ctx.Provider>
  )
}
