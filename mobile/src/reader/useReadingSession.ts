import { useEffect, useRef } from 'react'
import { AppState } from 'react-native'
import { addReading } from '@/data/stats'

// Tempo de leitura — mesmas regras do desktop (Reader.tsx e services/reading.ts):
// - conta só com o app aberto nesta tela e com atividade (toque, página) nos
//   últimos 2 minutos;
// - páginas = páginas DIFERENTES vistas depois de retomar a posição;
// - grava a cada 60 s e ao sair, com limite de 600 s e 200 páginas por gravação.

const IDLE_AFTER = 120_000
const FLUSH_EVERY = 60
const MAX_SECONDS = 600
const MAX_PAGES = 200

export function useReadingSession(bookId: string | null) {
  const state = useRef({ seconds: 0, pages: 0, lastActivity: 0, active: AppState.currentState === 'active', seen: new Set<number>() })

  useEffect(() => {
    if (!bookId) return
    const s = state.current
    s.lastActivity = Date.now()
    s.seen = new Set()
    const flush = () => {
      if (s.seconds >= 1 || s.pages > 0) addReading(bookId, Math.min(s.seconds, MAX_SECONDS), Math.min(s.pages, MAX_PAGES))
      s.seconds = 0
      s.pages = 0
    }
    const timer = setInterval(() => {
      if (!s.active || Date.now() - s.lastActivity > IDLE_AFTER) return
      s.seconds++
      if (s.seconds >= FLUSH_EVERY) flush()
    }, 1000)
    const sub = AppState.addEventListener('change', next => {
      s.active = next === 'active'
      if (!s.active) flush()
      else s.lastActivity = Date.now()
    })
    return () => {
      clearInterval(timer)
      sub.remove()
      flush()
    }
  }, [bookId])

  return {
    /** O leitor fez algo (toque, palavra): o relógio continua contando. */
    activity() {
      state.current.lastActivity = Date.now()
    },
    /** Mudou de página: conta só a primeira vez que cada página aparece. */
    pageTurned(page: number) {
      const s = state.current
      s.lastActivity = Date.now()
      if (s.seen.has(page)) return
      s.seen.add(page)
      s.pages++
    },
  }
}
