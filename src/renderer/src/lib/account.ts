import { useSyncExternalStore } from 'react'
import type { AccountState } from '@shared/types'

// Espelho da conta: quem entra, sai e guarda a sessão é o processo principal.

let current: AccountState | null = null
const listeners = new Set<() => void>()

function set(state: AccountState): void {
  current = state
  listeners.forEach((l) => l())
}

/** Liga o espelho da conta (chamado uma vez no App). */
export function startAccountMirror(): () => void {
  void window.folio.account.get().then(set)
  return window.folio.onAccountChange(set)
}

/** Estado da conta, ou null enquanto não chegou do processo principal. */
export function useAccount(): AccountState | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => void listeners.delete(l)
    },
    () => current
  )
}
