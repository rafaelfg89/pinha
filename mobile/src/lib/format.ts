import type { Book } from '@/data/library'
import { intlLocale, type Locale } from '@/i18n'

// Formatos de texto — os mesmos do desktop (src/renderer/src/lib/format.ts).

type T = (key: string, vars?: Record<string, string | number>) => string

export function greeting(t: T, d = new Date()): string {
  const h = d.getHours()
  if (h < 5) return t('greeting.evening')
  if (h < 12) return t('greeting.morning')
  if (h < 18) return t('greeting.afternoon')
  return t('greeting.evening')
}

export function relativeTime(t: T, locale: Locale, ts: number | null | undefined): string {
  if (!ts) return ''
  const min = Math.round((Date.now() - ts) / 60000)
  if (min < 1) return t('time.justNow')
  if (min < 60) return t('time.minutesAgo', { count: min })
  const h = Math.round(min / 60)
  if (h < 24) return t('time.hoursAgo', { count: h })
  const d = Math.round(h / 24)
  if (d === 1) return t('time.yesterday')
  if (d < 7) return t('time.daysAgo', { count: d })
  const w = Math.round(d / 7)
  if (w < 5) return t('time.weeksAgo', { count: w })
  return new Date(ts).toLocaleDateString(intlLocale(locale), { day: 'numeric', month: 'short' })
}

export function duration(t: T, seconds: number): string {
  const m = Math.round(seconds / 60)
  if (m < 60) return t('duration.minutes', { m })
  const h = Math.floor(m / 60)
  const r = m % 60
  return r ? t('duration.hoursMinutes', { h, mm: String(r).padStart(2, '0') }) : t('duration.hours', { h })
}

export type BookState = 'reading' | 'new' | 'done'
/** Estado do livro como no desktop: concluído na última página; novo se nunca passou da primeira. */
export function bookState(b: Book): BookState {
  if (b.progress >= 0.995) return 'done'
  if (b.positionUpdatedAt === null || (b.progress <= 0.001 && (b.page ?? 1) <= 1)) return 'new'
  return 'reading'
}

/** Tamanho de arquivo para pessoas: "4 MB", "1,2 GB". */
export function fileSize(locale: Locale, bytes: number): string {
  const units = ['KB', 'MB', 'GB']
  let value = bytes / 1024
  let unit = 0
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1024
    unit++
  }
  const digits = value < 10 && unit > 0 ? 1 : 0
  return `${value.toLocaleString(intlLocale(locale), { maximumFractionDigits: digits })} ${units[unit]}`
}

/** "21 de março de 2028". */
export function longDate(locale: Locale, ts: number): string {
  return new Date(ts).toLocaleDateString(intlLocale(locale), { day: 'numeric', month: 'long', year: 'numeric' })
}
