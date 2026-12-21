/**
 * Carrega uma leitura da API e refaz quando a chave muda (período, página).
 * Três estados, e a tela mostra os três: carregando, erro com a frase da API,
 * e o dado.
 *
 * "Carregando" é derivado, não guardado: o resultado lembra para qual chave
 * veio, e a tela está carregando enquanto a chave atual não é essa. Assim o
 * efeito só escreve estado quando a resposta chega.
 */

import { useEffect, useState } from 'react'
import { ApiError } from './session.ts'

export type Loaded<T> = { data: T | null; error: string | null; loading: boolean; reload: () => void }

type Result<T> = { forKey: string | null; data: T | null; error: string | null }

export function useLoad<T>(load: () => Promise<T>, key: unknown[]): Loaded<T> {
  const [tick, setTick] = useState(0)
  const [result, setResult] = useState<Result<T>>({ forKey: null, data: null, error: null })
  const currentKey = JSON.stringify([...key, tick])

  useEffect(() => {
    let alive = true
    load().then(
      (data) => alive && setResult({ forKey: currentKey, data, error: null }),
      (e: unknown) =>
        alive &&
        setResult((r) => ({
          forKey: currentKey,
          data: r.data,
          error: e instanceof ApiError ? e.userMessage : 'Não foi possível carregar.',
        })),
    )
    return () => {
      alive = false
    }
    // A chave serializada é a dependência: `load` é uma função nova a cada render.
  }, [currentKey]) // oxlint-disable-line react-hooks/exhaustive-deps

  return {
    data: result.data,
    error: result.forKey === currentKey ? result.error : null,
    loading: result.forKey !== currentKey,
    reload: () => setTick((t) => t + 1),
  }
}
