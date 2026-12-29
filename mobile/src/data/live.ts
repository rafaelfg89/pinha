import { useMemo, useSyncExternalStore } from 'react'

// Invalidação simples: quem escreve no banco chama notify('books'); telas que
// leem com useLive('books', …) recalculam. Sem biblioteca de estado externa.
export type Topic = 'books' | 'vocab' | 'stats' | 'settings' | 'paper' | 'session' | 'highlights'
const versions: Record<Topic, number> = { books: 0, vocab: 0, stats: 0, settings: 0, paper: 0, session: 0, highlights: 0 }
const listeners = new Set<() => void>()

export function notify(...topics: Topic[]): void {
  for (const t of topics) versions[t]++
  for (const l of listeners) l()
}

function subscribe(l: () => void) {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}

/** Lê do banco (síncrono, expo-sqlite) e recalcula quando o tópico muda. */
/** `key`: outro valor que, ao mudar, também pede nova leitura (ex.: a palavra consultada). */
export function useLive<T>(topic: Topic, read: () => T, key: unknown = null): T {
  const version = useSyncExternalStore(subscribe, () => versions[topic])
  // Recalcula só quando o tópico muda (version); a função de leitura é nova a cada render.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => read(), [version, key])
}
