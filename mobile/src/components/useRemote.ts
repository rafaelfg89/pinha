import { useFocusEffect } from 'expo-router'
import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * Carrega algo do servidor e recarrega ao voltar para a tela. Três estados que
 * a tela sempre mostra: carregando, erro com saída e o dado. Recarregar não
 * apaga o que já estava na tela.
 */
export function useRemote<T>(load: () => Promise<T>, key: string) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [loading, setLoading] = useState(true)
  const latest = useRef(load)
  useEffect(() => {
    latest.current = load
  })
  const reload = useCallback(async () => {
    setLoading(true)
    try {
      setData(await latest.current())
      setError(null)
    } catch (e) {
      setError(e)
    } finally {
      setLoading(false)
    }
  }, [])
  useFocusEffect(
    useCallback(() => {
      void reload()
      // A chave muda de clube ou de etapa; a função é nova a cada render.
    }, [reload, key]), // eslint-disable-line react-hooks/exhaustive-deps
  )
  return { data, error, loading, reload, setData }
}
