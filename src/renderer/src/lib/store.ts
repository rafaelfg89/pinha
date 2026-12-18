import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * Cache mínimo de consultas ao main process com invalidação por chave.
 * invalidate('docs') faz todo useQuery('docs', …) buscar de novo.
 */
type Listener = () => void
const listeners = new Map<string, Set<Listener>>()

export function invalidate(...keys: string[]): void {
  for (const k of keys) listeners.get(k)?.forEach((l) => l())
}

export function useQuery<T>(key: string, fn: () => Promise<T>, deps: unknown[] = []): {
  data: T | undefined
  loading: boolean
  reload: () => void
} {
  const [data, setData] = useState<T>()
  const [loading, setLoading] = useState(true)
  const fnRef = useRef(fn)
  fnRef.current = fn

  const reload = useCallback(() => {
    let alive = true
    setLoading(true)
    fnRef
      .current()
      .then((d) => alive && setData(d))
      .catch((e) => console.error(`[query ${key}]`, e))
      .finally(() => alive && setLoading(false))
    return () => {
      alive = false
    }
  }, [key])

  useEffect(() => {
    const cancel = reload()
    const set = listeners.get(key) ?? new Set()
    const l = (): void => void reload()
    set.add(l)
    listeners.set(key, set)
    return () => {
      cancel()
      set.delete(l)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, reload, ...deps])

  return { data, loading, reload }
}
