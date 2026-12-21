// Cálculos puros usados pelas duas plataformas: links de ação, posição no plano
// do pomodoro, relógio em texto e cores. Sem React e sem código nativo.

import type { LiveAction, LiveSegment, LiveSurfaceState } from './types'

const SESSION_URL_PREFIX = 'pinhabook://session/'
const ACTIONS: readonly LiveAction[] = ['pause', 'resume', 'stop']

/**
 * Id usado nos links: o `bookId` do estado, quando o app manda (a rota é
 * src/app/session/[bookId].tsx); senão, o id da sessão.
 */
export function linkId(state: LiveSurfaceState): string {
  const withBook = state as LiveSurfaceState & { bookId?: string }
  return withBook.bookId || state.sessionId
}

/** Link que abre a sessão no app; com `action`, pede pausa, retomada ou fim. */
export function sessionUrl(id: string, action?: LiveAction): string {
  const base = `${SESSION_URL_PREFIX}${encodeURIComponent(id)}`
  return action ? `${base}?action=${action}` : base
}

/** Lê um link de ação da sessão; null se não for um. */
export function parseSessionActionUrl(url: string): { id: string; action: LiveAction } | null {
  if (!url.startsWith(SESSION_URL_PREFIX)) return null
  const rest = url.slice(SESSION_URL_PREFIX.length)
  const [path, query = ''] = rest.split('?')
  const match = /(?:^|&)action=([a-z]+)/.exec(query)
  const action = match?.[1] as LiveAction | undefined
  if (!path || !action || !ACTIONS.includes(action)) return null
  return { id: decodeURIComponent(path), action }
}

/** "18:42" ou "1:12:05" (igual ao relógio do app). */
export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const r = s % 60
  const mm = String(m).padStart(2, '0')
  const ss = String(r).padStart(2, '0')
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`
}

export interface PlanPosition {
  /** Índice do segmento atual em `state.segments`. */
  index: number
  segment: LiveSegment
  /** Soma das durações planejadas (segundos). */
  totalSeconds: number
  /** Início e fim do segmento atual em epoch ms, quando a fase está correndo. */
  startsAt: number | null
  endsAt: number | null
}

/**
 * Onde a sessão está no plano do pomodoro. Leitura do bloco b = índice 2(b-1);
 * descanso depois do bloco b = 2(b-1)+1 (o mesmo desenho de planSegments no app).
 * Pausado ou concluído: usa a fração percorrida.
 */
export function planPosition(state: LiveSurfaceState): PlanPosition | null {
  const segments = state.segments
  if (state.mode !== 'pomodoro' || segments.length === 0) return null
  const totalSeconds = segments.reduce((sum, s) => sum + s.seconds, 0)
  let index: number
  if (state.phase === 'reading') index = 2 * (state.block - 1)
  else if (state.phase === 'rest') index = 2 * (state.block - 1) + 1
  else if (state.phase === 'done') index = segments.length - 1
  else {
    const elapsed = state.planProgress * totalSeconds
    let acc = 0
    index = segments.length - 1
    for (let i = 0; i < segments.length; i++) {
      acc += segments[i].seconds
      if (elapsed < acc - 0.5) {
        index = i
        break
      }
    }
  }
  index = Math.max(0, Math.min(segments.length - 1, index))
  const segment = segments[index]
  const running = (state.phase === 'reading' || state.phase === 'rest') && state.phaseEndsAt !== null
  const endsAt = running ? state.phaseEndsAt : null
  const startsAt = endsAt !== null ? endsAt - segment.seconds * 1000 : null
  return { index, segment, totalSeconds, startsAt, endsAt }
}

/** Bloco de leitura ligado a um segmento (no descanso, o bloco que acabou). */
export function blockOfSegment(index: number): number {
  return Math.floor(index / 2) + 1
}

/** Fração de páginas lidas (0–1), ou null sem total de páginas. */
export function pageProgress(state: LiveSurfaceState): number | null {
  if (!state.pageCount || state.pageCount <= 0 || state.currentPage === null) return null
  return Math.max(0, Math.min(1, state.currentPage / state.pageCount))
}

/** Escurece uma cor hex (para a lombada da mini capa). */
export function darken(hex: string, amount = 0.22): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return '#161513'
  const n = parseInt(m[1], 16)
  const channel = (shift: number) => Math.round(((n >> shift) & 0xff) * (1 - amount))
  const toHex = (v: number) => v.toString(16).padStart(2, '0')
  return `#${toHex(channel(16))}${toHex(channel(8))}${toHex(channel(0))}`.toUpperCase()
}

/** Corta um texto num limite de caracteres, com reticências. */
export function clip(text: string, max: number): string {
  const t = text.trim()
  return t.length <= max ? t : `${t.slice(0, Math.max(0, max - 1)).trimEnd()}…`
}
