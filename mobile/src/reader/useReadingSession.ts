import { useEffect, useRef } from 'react'
import { AppState } from 'react-native'
import { addReading } from '@/data/stats'

// Conta o tempo de leitura: só enquanto o app está aberto nesta tela e o leitor
// mexeu no livro há pouco (virou página, tocou numa palavra). Grava a cada 30 s
// e ao sair, para as estatísticas da semana.

const IDLE_AFTER = 3 * 60 * 1000
const FLUSH_EVERY = 30

export function useReadingSession(bookId: string | null) {
  const state = useRef({ seconds: 0, pages: 0, lastActivity: 0, active: AppState.currentState === 'active' })

  useEffect(() => {
    if (!bookId) return
    const s = state.current
    s.lastActivity = Date.now()
    const flush = () => {
      if (s.seconds >= 1 || s.pages > 0) addReading(bookId, s.seconds, s.pages)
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
    /** O leitor fez algo (toque, página): o relógio continua contando. */
    activity() {
      state.current.lastActivity = Date.now()
    },
    pageTurned() {
      state.current.pages++
      state.current.lastActivity = Date.now()
    },
  }
}
