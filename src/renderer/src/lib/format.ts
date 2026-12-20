import type { Doc } from '@shared/types'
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

/** Gradiente estável por livro, para capas geradas. */
const PALETTE = [
  ['#2D4F49', '#1B302C'],
  ['#C47A68', '#9E5848'],
  ['#24456E', '#152B47'],
  ['#2B2826', '#141210'],
  ['#C9973B', '#A57421'],
  ['#7A2F33', '#561E22'],
  ['#2F6E8C', '#1D4D66'],
  ['#5B6B3A', '#3E4A26'],
  ['#4A2335', '#2E1421'],
  ['#5A4A7A', '#3C3055']
]
export function coverGradient(seed: string): string {
  let h = 0
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0
  const [a, b] = PALETTE[h % PALETTE.length]
  return `linear-gradient(160deg, ${a}, ${b})`
}

/** Número + palavra no plural certo do idioma. A chave precisa ter as formas _one e _other. */
export function plural(n: number, key: string): string {
  return t(key, { count: n })
}
