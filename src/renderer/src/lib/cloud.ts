import { useSyncExternalStore } from 'react'
import type { CloudState } from '@shared/types'

// Espelho da Pinha Cloud: quem envia, baixa e conversa com a nuvem é o processo principal.

const EMPTY: CloudState = { mode: 'none', remote: [], storedDocIds: [], keptOffDocIds: [], files: 0, uploading: null, downloads: {}, full: false }
let current: CloudState = EMPTY
const listeners = new Set<() => void>()

function set(state: CloudState): void {
  current = state
  listeners.forEach((l) => l())
}

const refetch = (): void => void window.folio.cloud.get().then(set)

/** Liga o espelho (chamado uma vez no App). Livro novo de outro aparelho também muda a estante da nuvem. */
export function startCloudMirror(): () => void {
  refetch()
  const offCloud = window.folio.onCloudChange(set)
  const offSync = window.folio.onSync(refetch)
  const offAccount = window.folio.onAccountChange(refetch)
  return () => {
    offCloud()
    offSync()
    offAccount()
  }
}

export function useCloud(): CloudState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => void listeners.delete(l)
    },
    () => current
  )
}
