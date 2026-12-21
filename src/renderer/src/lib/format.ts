import type { CoverColor, Doc } from '@shared/types'
import { getIntlLocale, t } from '../i18n'

export function greeting(d = new Date()): string {
  const h = d.getHours()
  if (h < 5) return t('greeting.evening')
  if (h < 12) return t('greeting.morning')
  if (h < 18) return t('greeting.afternoon')
  return t('greeting.evening')
}

export function relativeTime(ts: number | null | undefined): string {
  if (!ts) return ''
  const diff = Date.now() - ts
  const min = Math.round(diff / 60000)
  if (min < 1) return t('time.justNow')
  if (min < 60) return t('time.minutesAgo', { count: min })
  const h = Math.round(min / 60)
  if (h < 24) return t('time.hoursAgo', { count: h })
  const d = Math.round(h / 24)
  if (d === 1) return t('time.yesterday')
  if (d < 7) return t('time.daysAgo', { count: d })
  const w = Math.round(d / 7)
  if (w < 5) return t('time.weeksAgo', { count: w })
  return new Date(ts).toLocaleDateString(getIntlLocale(), { day: 'numeric', month: 'short' })
}

export function duration(seconds: number): string {
  const m = Math.round(seconds / 60)
  if (m < 60) return t('duration.minutes', { m })
  const h = Math.floor(m / 60)
  const r = m % 60
  return r ? t('duration.hoursMinutes', { h, mm: String(r).padStart(2, '0') }) : t('duration.hours', { h })
}

export function progressOf(doc: Doc): number {
  if (!doc.position || !doc.pageCount) return 0
  if (doc.position.maxPage >= doc.pageCount - 1 && doc.position.page >= doc.pageCount - 1) return 1
  return Math.min(1, doc.position.page / doc.pageCount)
}

export type DocState = 'reading' | 'new' | 'done'
export function docState(doc: Doc): DocState {
  const p = progressOf(doc)
  if (p >= 1) return 'done'
  if (!doc.position || (doc.position.page <= 1 && doc.position.maxPage <= 1)) return 'new'
  return 'reading'
}

const POS = ['noun', 'verb', 'adjective', 'adverb', 'pronoun', 'preposition', 'conjunction', 'interjection', 'determiner', 'article', 'numeral', 'exclamation']
/** Classe gramatical no idioma do app. */
export const posLabel = (p: string): string => (POS.includes(p) ? t('pos.' + p) : p)

/**
 * Papel da capa gerada (Figma › v2/Capa): cor da paleta escolhida pelo id do livro, sempre a mesma.
 * As cores são fixas nos dois temas, porque a capa é um objeto de papel.
 */
export interface CoverPaper {
  background: string
  ink: string
  bordered?: boolean
}
const COVER_PAPERS: CoverPaper[] = [
  { background: '#161513', ink: '#E25A10' }, // tinta
  { background: '#9AAE8E', ink: '#161513' }, // sálvia
  { background: '#F4B3B6', ink: '#161513' }, // rosa
  { background: '#FFFCF6', ink: '#161513', bordered: true }, // creme
  { background: '#E25A10', ink: '#161513' }, // brasa
  { background: '#223D31', ink: '#F6EEE3' }, // floresta
  { background: '#F3C969', ink: '#161513' }, // manteiga
  { background: '#7A3B1E', ink: '#F6EEE3' } // pinhão
]
/** Cores que a pessoa escolhe para a capa de um livro de papel (mesmos papéis das capas geradas). */
export const COVER_COLOR_PAPER: Record<CoverColor, CoverPaper> = {
  sage: COVER_PAPERS[1],
  blush: COVER_PAPERS[2],
  butter: COVER_PAPERS[6],
  ember: COVER_PAPERS[4],
  forest: COVER_PAPERS[5],
  ink: COVER_PAPERS[0]
}

export function coverPaper(seed: string): CoverPaper {
  let h = 0
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0
  return COVER_PAPERS[h % COVER_PAPERS.length]
}

/** Mensagem de um erro vindo do processo principal, sem o prefixo técnico do Electron. */
export function ipcErrorMessage(e: unknown): string {
  return (e instanceof Error ? e.message : String(e)).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
}

/** Número + palavra no plural certo do idioma. A chave precisa ter as formas _one e _other. */
export function plural(n: number, key: string): string {
  return t(key, { count: n })
}
