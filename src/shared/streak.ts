/**
 * Sequência de leitura: dias seguidos com leitura e os marcos comemorados. O arquivo é o mesmo
 * no Windows (src/shared) e no celular (mobile/src/lib): mudou um, copie para o outro.
 */

export const MILESTONES = [3, 7, 14, 30, 50, 100, 200, 365]
const YEAR = 365
const CALENDAR_WEEKS = 5

export interface Streak {
  /** Dias seguidos até hoje. Se hoje ainda não teve leitura, conta até ontem: o dia não acabou. */
  current: number
  best: number
  todayDone: boolean
  /** O marco alcançado hoje, para comemorar só no dia. */
  milestone: number | null
  /** O próximo marco. */
  next: number
  /** Cinco semanas, de segunda a domingo; a última é a atual. */
  calendar: { day: string; read: boolean }[]
}

function dayKey(d: Date): string {
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

/** Meio-dia: somar dias não tropeça no horário de verão. */
function noon(d: Date, plusDays = 0): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + plusDays, 12)
}

/** `days`: dias com leitura, em AAAA-MM-DD, sem repetir. */
export function streakOf(days: Iterable<string>, now = new Date()): Streak {
  const read = new Set(days)
  const today = noon(now)
  const todayDone = read.has(dayKey(today))

  let current = 0
  while (read.has(dayKey(noon(today, -current - (todayDone ? 0 : 1))))) current++

  let best = current
  for (const day of read) {
    const start = new Date(`${day}T12:00:00`)
    if (read.has(dayKey(noon(start, -1)))) continue
    let run = 1
    while (read.has(dayKey(noon(start, run)))) run++
    best = Math.max(best, run)
  }

  const isMilestone = MILESTONES.includes(current) || (current > 0 && current % YEAR === 0)
  const monday = noon(today, -((today.getDay() + 6) % 7))
  return {
    current,
    best,
    todayDone,
    milestone: todayDone && isMilestone ? current : null,
    next: MILESTONES.find((m) => m > current) ?? (Math.floor(current / YEAR) + 1) * YEAR,
    calendar: Array.from({ length: CALENDAR_WEEKS * 7 }, (_, i) => {
      const day = dayKey(noon(monday, i - (CALENDAR_WEEKS - 1) * 7))
      return { day, read: read.has(day) }
    })
  }
}

export interface StreakText {
  key: string
  count: number
}

/** O que dizer sobre a sequência: um convite quando o dia está em aberto, nunca uma cobrança. */
export function streakTexts(s: Streak): { title: StreakText; line: StreakText } {
  const title = s.milestone
    ? { key: s.milestone >= YEAR ? 'streak.milestone.year' : `streak.milestone.${s.milestone}`, count: s.milestone }
    : { key: s.current ? 'streak.days' : 'streak.start', count: s.current }
  if (s.todayDone) return { title, line: { key: 'streak.done', count: s.current } }
  if (s.current) return { title, line: { key: 'streak.open', count: s.current + 1 } }
  return { title, line: s.best > 1 ? { key: 'streak.again', count: s.best } : { key: 'streak.first', count: 0 } }
}

/** Aviso no leitor quando o dia entra na sequência (o primeiro dia já aparece no Início). */
export function streakToast(s: Streak): StreakText | null {
  if (!s.todayDone || s.current < 2) return null
  return s.milestone ? streakTexts(s).title : { key: 'streak.today', count: s.current }
}
