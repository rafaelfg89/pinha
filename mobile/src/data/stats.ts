import { getDb, localDay } from './db'
import { notify } from './live'

export interface WeekStats {
  /** Segunda → domingo da semana atual. */
  days: { day: string; seconds: number }[]
  weekSeconds: number
  streak: number
}

export function addReading(bookId: string, seconds: number, pages: number): void {
  getDb().runSync(
    `INSERT INTO reading_days (day, book_id, seconds, pages) VALUES (?, ?, ?, ?)
     ON CONFLICT(day, book_id) DO UPDATE SET seconds = seconds + excluded.seconds, pages = pages + excluded.pages`,
    localDay(), bookId, Math.round(seconds), Math.round(pages),
  )
  notify('stats')
}

export function weekStats(now = new Date()): WeekStats {
  const db = getDb()
  const monday = new Date(now)
  monday.setHours(0, 0, 0, 0)
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7))
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(monday)
    d.setDate(monday.getDate() + i)
    const day = localDay(d)
    const r = db.getFirstSync<{ s: number }>('SELECT COALESCE(SUM(seconds), 0) AS s FROM reading_days WHERE day = ?', day)
    return { day, seconds: r?.s ?? 0 }
  })
  // Sequência: dias seguidos com leitura, contando de hoje (ou ontem) para trás.
  const read = new Set(db.getAllSync<{ day: string }>('SELECT day FROM reading_days GROUP BY day HAVING SUM(seconds) > 0').map(r => r.day))
  let streak = 0
  const cursor = new Date(now)
  if (!read.has(localDay(cursor))) cursor.setDate(cursor.getDate() - 1)
  while (read.has(localDay(cursor))) {
    streak++
    cursor.setDate(cursor.getDate() - 1)
  }
  return { days, weekSeconds: days.reduce((a, d) => a + d.seconds, 0), streak }
}
