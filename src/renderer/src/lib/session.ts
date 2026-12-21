import { useEffect, useState, useSyncExternalStore } from 'react'
import { snapshot, type BoundaryKind, type TimerSnapshot } from '@shared/timer'
import type { ActiveSession } from '@shared/types'
import readingStartUrl from '../assets/sounds/reading_start.wav'
import restStartUrl from '../assets/sounds/rest_start.wav'
import sessionDoneUrl from '../assets/sounds/session_done.wav'

// Sessão de leitura no papel vista pelo renderer: o processo principal é a fonte da verdade
// (agenda as trocas de fase e guarda a sessão); aqui só espelhamos o estado e o relógio.

let current: ActiveSession | null = null
let loaded = false
const listeners = new Set<() => void>()

function set(s: ActiveSession | null): void {
  current = s
  loaded = true
  listeners.forEach((l) => l())
}

let started = false
/** Liga o espelho da sessão (chamado uma vez no App). */
export function startSessionMirror(): () => void {
  if (started) return () => {}
  started = true
  void window.folio.session.get().then(set)
  const off = window.folio.onSessionChange(set)
  return () => {
    off()
    started = false
  }
}

/** Sessão ativa neste instante (fora do React). */
export function getActiveSessionNow(): ActiveSession | null {
  return current
}

const subscribe = (l: () => void): (() => void) => {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}

/** Sessão ativa (ou null), o retrato do cronômetro e se o estado já chegou do main. */
export function useActiveSession(): { session: ActiveSession | null; snap: TimerSnapshot | null; ready: boolean } {
  const session = useSyncExternalStore(subscribe, () => current)
  const ready = useSyncExternalStore(subscribe, () => loaded)
  const [now, setNow] = useState(() => Date.now())
  const running = !!session && session.clock.pausedAt === null && session.endedAt === null
  useEffect(() => {
    if (!running) return
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [running])
  const at = session?.endedAt ?? (running ? now : Date.now())
  return { session, snap: session ? snapshot(session.plan, session.clock, at) : null, ready }
}

// ---------- Som das trocas de fase ----------

const SOUNDS: Record<BoundaryKind, string> = {
  rest_start: restStartUrl,
  reading_start: readingStartUrl,
  session_done: sessionDoneUrl
}

export function playChime(kind: BoundaryKind): void {
  const audio = new Audio(SOUNDS[kind])
  audio.volume = 0.8
  void audio.play().catch(() => {
    /* sem saída de áudio: o aviso visual continua */
  })
}
