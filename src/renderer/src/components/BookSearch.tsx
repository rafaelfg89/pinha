import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from 'react'
import { BookOpen, LoaderCircle, Search, WifiOff } from 'lucide-react'
import { MIN_QUERY, SOURCE_URL, type BookMatch } from '@shared/bookLookup'
import { useI18n } from '../i18n'

const DEBOUNCE = 600

type State =
  | { name: 'idle' | 'searching' | 'empty' }
  | { name: 'offline' | 'busy' }
  | { name: 'results'; matches: BookMatch[] }
  | { name: 'picked'; match: BookMatch }

/** Miniatura do resultado: a capa chega depois da lista, e sem capa fica o papel. */
function Thumb({ match }: { match: BookMatch }): ReactNode {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    setUrl(null)
    void window.folio.bookLookup.cover(match.id, 'M').then((u) => alive && setUrl(u))
    return () => {
      alive = false
    }
  }, [match.id])
  return <span className="lookup-thumb">{url ? <img src={url} alt="" draggable={false} /> : <BookOpen size={18} aria-hidden />}</span>
}

/**
 * Busca de livro no Open Library, no topo do formulário. É um atalho: nada aqui bloqueia os campos,
 * que continuam valendo com ou sem internet.
 */
export function BookSearch({ inputRef, onPick }: { inputRef?: RefObject<HTMLInputElement | null>; onPick: (match: BookMatch) => void }): ReactNode {
  const { t } = useI18n()
  const ownRef = useRef<HTMLInputElement>(null)
  const field = inputRef ?? ownRef
  const listRef = useRef<HTMLUListElement>(null)
  const inputId = useId()
  const sourceId = useId()
  const [query, setQuery] = useState('')
  const [state, setState] = useState<State>({ name: 'idle' })
  const turn = useRef(0)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const stop = (): void => {
    turn.current++
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
  }

  const run = async (text: string): Promise<void> => {
    stop()
    const mine = turn.current
    setState({ name: 'searching' })
    const reply = await window.folio.bookLookup.search(text)
    if (mine !== turn.current) return
    if (reply.ok) setState(reply.matches.length ? { name: 'results', matches: reply.matches } : { name: 'empty' })
    else if (reply.code !== 'aborted') setState({ name: reply.code })
  }

  useEffect(
    () => () => {
      stop()
      void window.folio.bookLookup.cancel()
    },
    []
  )

  const type = (text: string): void => {
    setQuery(text)
    stop()
    if (text.trim().length < MIN_QUERY) {
      setState({ name: 'idle' })
      void window.folio.bookLookup.cancel()
      return
    }
    setState({ name: 'searching' })
    timer.current = setTimeout(() => void run(text), DEBOUNCE)
  }

  const reset = (): void => {
    type('')
    field.current?.focus()
  }

  const pick = (match: BookMatch): void => {
    stop()
    setState({ name: 'picked', match })
    onPick(match)
  }

  /** Setas andam entre o campo e os resultados; Esc fecha a lista antes de fechar o formulário. */
  const keyDown = (e: React.KeyboardEvent): void => {
    if (e.key === 'Escape' && state.name !== 'idle' && state.name !== 'picked') {
      e.preventDefault()
      e.stopPropagation()
      stop()
      void window.folio.bookLookup.cancel()
      setState({ name: 'idle' })
      field.current?.focus()
      return
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    const items = [...(listRef.current?.querySelectorAll<HTMLButtonElement>('button') ?? [])]
    if (!items.length) return
    e.preventDefault()
    const next = items.indexOf(document.activeElement as HTMLButtonElement) + (e.key === 'ArrowDown' ? 1 : -1)
    if (next < 0) field.current?.focus()
    else items[Math.min(next, items.length - 1)].focus()
  }

  const failed = state.name === 'offline' || state.name === 'busy'

  return (
    <section className="book-search" role="search" aria-label={t('lookup.label')} onKeyDown={keyDown}>
      <label className="search-field" htmlFor={inputId}>
        <Search aria-hidden />
        <input
          ref={field}
          id={inputId}
          value={query}
          maxLength={120}
          placeholder={t('lookup.placeholder')}
          aria-label={t('lookup.placeholder')}
          aria-describedby={sourceId}
          onChange={(e) => type(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && query.trim().length >= MIN_QUERY && void run(query)}
        />
      </label>
      <p id={sourceId} className="t-caption c-secondary">
        {t('lookup.source')}{' '}
        <a className="link" href={SOURCE_URL} target="_blank" rel="noreferrer">
          Open Library
        </a>
      </p>

      <div role="status" className="lookup-status">
        {state.name === 'searching' && (
          <p className="row t-caption c-secondary" style={{ gap: 8 }}>
            <LoaderCircle size={16} className="spin" aria-hidden /> {t('lookup.searching')}
          </p>
        )}
        {state.name === 'empty' && <p className="t-caption c-secondary">{t('lookup.empty')}</p>}
        {state.name === 'results' && <span className="sr-only">{t('lookup.found', { count: state.matches.length })}</span>}
        {failed && (
          <div className="lookup-notice">
            {state.name === 'offline' && <WifiOff size={18} aria-hidden />}
            <p className="t-caption">{t(`lookup.${state.name}`)}</p>
            <button type="button" className="link" onClick={() => void run(query)}>
              {t('lookup.retry')}
            </button>
          </div>
        )}
        {state.name === 'picked' && (
          <div className="lookup-notice">
            <div className="col" style={{ flex: 1, minWidth: 0 }}>
              <p className="t-caption">{t('lookup.filled')}</p>
              {(state.match.publisher || state.match.isbn) && (
                <p className="t-caption c-secondary ellipsis">
                  {[state.match.publisher, state.match.isbn && `ISBN ${state.match.isbn}`].filter(Boolean).join(' · ')}
                </p>
              )}
            </div>
            <button type="button" className="link" onClick={reset}>
              {t('lookup.again')}
            </button>
          </div>
        )}
      </div>

      {state.name === 'results' && (
        <ul ref={listRef} className="lookup-results" aria-label={t('lookup.results')}>
          {state.matches.map((m) => (
            <li key={m.id}>
              <button type="button" onClick={() => pick(m)}>
                <Thumb match={m} />
                <span className="col" style={{ minWidth: 0 }}>
                  <span className="t-body-strong ellipsis">{m.title}</span>
                  {m.author && <span className="t-caption c-secondary ellipsis">{m.author}</span>}
                  {m.publisher && <span className="t-caption c-secondary ellipsis">{m.publisher}</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
