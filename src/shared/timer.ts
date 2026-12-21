// Motor do cronômetro de leitura no papel (puro, sem React nem Electron), portado do app mobile.
// Tudo é calculado a partir de marcas de tempo, então a sessão continua certa mesmo com o app
// fechado ou o Windows em suspensão.
//
// Modo livre: um cronômetro corrido.
// Modo pomodoro: blocos de leitura e descanso alternados; o último bloco de
// leitura termina a sessão (não há descanso depois dele).

export type TimerMode = 'free' | 'pomodoro'

export interface TimerPlan {
  mode: TimerMode
  /** Minutos de cada bloco de leitura (pomodoro). */
  readMinutes: number
  /** Minutos de cada descanso (pomodoro). */
  restMinutes: number
  /** Quantidade de blocos de leitura (pomodoro). */
  blocks: number
}

export const POMODORO_PRESETS: { id: string; readMinutes: number; restMinutes: number }[] = [
  { id: '25-5', readMinutes: 25, restMinutes: 5 },
  { id: '50-10', readMinutes: 50, restMinutes: 10 },
]

export const FREE_PLAN: TimerPlan = { mode: 'free', readMinutes: 0, restMinutes: 0, blocks: 1 }

export interface TimerClock {
  startedAt: number
  /** Quando foi pausado (null = correndo). */
  pausedAt: number | null
  /** Total já pausado antes da pausa atual (ms). */
  pausedTotal: number
}

export type Phase = 'reading' | 'rest' | 'done'

export interface TimerSnapshot {
  phase: Phase
  paused: boolean
  /** Bloco de leitura atual (1-based). No descanso, é o bloco que acabou de terminar. */
  block: number
  blocks: number
  /** Segundos ativos (sem pausas) desde o início. */
  activeSeconds: number
  readSeconds: number
  restSeconds: number
  /** Blocos de leitura completos. */
  blocksDone: number
  /** Segundos que faltam na fase atual (pomodoro); null no modo livre. */
  phaseRemaining: number | null
  phaseLength: number | null
  /** Fim da fase atual em epoch ms, se estiver correndo (pomodoro). */
  phaseEndsAt: number | null
  /** Início equivalente para contagem progressiva (epoch ms, sem as pausas). */
  countUpFrom: number
  /** Fração do plano completo já percorrida (pomodoro) — 0 no modo livre. */
  planProgress: number
}

export function planSeconds(p: TimerPlan): number {
  if (p.mode === 'free') return 0
  return p.blocks * p.readMinutes * 60 + Math.max(0, p.blocks - 1) * p.restMinutes * 60
}

export function activeMs(c: TimerClock, now: number): number {
  const end = c.pausedAt ?? now
  return Math.max(0, end - c.startedAt - c.pausedTotal)
}

export function snapshot(plan: TimerPlan, clock: TimerClock, now: number): TimerSnapshot {
  const ms = activeMs(clock, now)
  const a = ms / 1000
  const paused = clock.pausedAt !== null
  const countUpFrom = now - ms
  if (plan.mode === 'free') {
    return {
      phase: 'reading',
      paused,
      block: 1,
      blocks: 1,
      activeSeconds: a,
      readSeconds: a,
      restSeconds: 0,
      blocksDone: 0,
      phaseRemaining: null,
      phaseLength: null,
      phaseEndsAt: null,
      countUpFrom,
      planProgress: 0,
    }
  }
  const R = plan.readMinutes * 60
  const S = plan.restMinutes * 60
  const B = plan.blocks
  const total = planSeconds(plan)
  const cycle = R + S
  const base = { paused, blocks: B, activeSeconds: Math.min(a, total), countUpFrom }
  if (a >= total) {
    return { ...base, phase: 'done', block: B, readSeconds: B * R, restSeconds: (B - 1) * S, blocksDone: B, phaseRemaining: 0, phaseLength: 0, phaseEndsAt: null, planProgress: 1 }
  }
  const idx = Math.floor(a / cycle)
  const within = a - idx * cycle
  const planProgress = total ? a / total : 0
  if (within < R) {
    const remaining = R - within
    return {
      ...base,
      phase: 'reading',
      block: idx + 1,
      readSeconds: idx * R + within,
      restSeconds: idx * S,
      blocksDone: idx,
      phaseRemaining: remaining,
      phaseLength: R,
      phaseEndsAt: paused ? null : now + remaining * 1000,
      planProgress,
    }
  }
  const remaining = cycle - within
  return {
    ...base,
    phase: 'rest',
    block: idx + 1,
    readSeconds: (idx + 1) * R,
    restSeconds: idx * S + (within - R),
    blocksDone: idx + 1,
    phaseRemaining: remaining,
    phaseLength: S,
    phaseEndsAt: paused ? null : now + remaining * 1000,
    planProgress,
  }
}

export type BoundaryKind = 'rest_start' | 'reading_start' | 'session_done'

export interface Boundary {
  kind: BoundaryKind
  /** Epoch ms em que a troca acontece, se a sessão seguir sem pausa. */
  at: number
  /** Bloco que acabou (rest_start, session_done) ou que começa (reading_start). */
  block: number
}

/** Próximas trocas de fase (para agendar os avisos sonoros). */
export function upcomingBoundaries(plan: TimerPlan, clock: TimerClock, now: number): Boundary[] {
  if (plan.mode === 'free' || clock.pausedAt !== null) return []
  const a = activeMs(clock, now) / 1000
  const R = plan.readMinutes * 60
  const S = plan.restMinutes * 60
  const out: Boundary[] = []
  for (let k = 0; k < plan.blocks; k++) {
    const readEnd = k * (R + S) + R
    const last = k === plan.blocks - 1
    if (readEnd > a) out.push({ kind: last ? 'session_done' : 'rest_start', at: now + (readEnd - a) * 1000, block: k + 1 })
    if (!last) {
      const nextRead = (k + 1) * (R + S)
      if (nextRead > a) out.push({ kind: 'reading_start', at: now + (nextRead - a) * 1000, block: k + 2 })
    }
  }
  return out
}

/** Segmentos do plano, na ordem (para a barra do pomodoro e o widget). */
export function planSegments(plan: TimerPlan): { kind: 'reading' | 'rest'; seconds: number }[] {
  if (plan.mode === 'free') return []
  const out: { kind: 'reading' | 'rest'; seconds: number }[] = []
  for (let k = 0; k < plan.blocks; k++) {
    out.push({ kind: 'reading', seconds: plan.readMinutes * 60 })
    if (k < plan.blocks - 1) out.push({ kind: 'rest', seconds: plan.restMinutes * 60 })
  }
  return out
}

/** "18:42" ou "1:12:05". */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const r = s % 60
  const mm = String(m).padStart(h ? 2 : 2, '0')
  const ss = String(r).padStart(2, '0')
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`
}
