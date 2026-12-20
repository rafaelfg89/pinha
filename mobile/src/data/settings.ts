import { Storage } from 'expo-sqlite/kv-store'
import { useSyncExternalStore } from 'react'

// Ajustes simples do aparelho (chave/valor no SQLite local).
const listeners = new Set<() => void>()
const emit = () => listeners.forEach(l => l())
const sub = (l: () => void) => {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}

function get(key: string): string | null {
  return Storage.getItemSync(key)
}
function set(key: string, value: string): void {
  Storage.setItemSync(key, value)
  emit()
}

export const settings = {
  onboarded: () => get('onboarded') === '1',
  setOnboarded: () => set('onboarded', '1'),
  /** null = ainda não perguntado; true/false = resposta do leitor (opt-in). */
  analyticsConsent: (): boolean | null => {
    const v = get('analytics_consent')
    return v === null ? null : v === '1'
  },
  setAnalyticsConsent: (v: boolean) => set('analytics_consent', v ? '1' : '0'),
}

/** Re-renderiza quando algum ajuste muda. */
export function useSetting<T>(read: () => T): T {
  return useSyncExternalStore(sub, read)
}
