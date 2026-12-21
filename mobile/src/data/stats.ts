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
    const r = db.getFirstSync<{ s: number }>('SELECT COALESCE(SUM(seconds), 0) AS s FROM all_reading_days WHERE day = ?', day)
    return { day, seconds: r?.s ?? 0 }
  })
  // Sequência: dias seguidos com leitura, contando de hoje (ou ontem) para trás.
  // Um dia entra na sequência com pelo menos 60 s de leitura (regra do desktop).
  const read = new Set(db.getAllSync<{ day: string }>('SELECT day FROM all_reading_days GROUP BY day HAVING SUM(seconds) >= 60').map(r => r.day))
  let streak = 0
  const cursor = new Date(now)
  if (!read.has(localDay(cursor))) cursor.setDate(cursor.getDate() - 1)
  while (read.has(localDay(cursor))) {
    streak++
    cursor.setDate(cursor.getDate() - 1)
  }
  return { days, weekSeconds: days.reduce((a, d) => a + d.seconds, 0), streak }
}

/** Livros concluídos no ano (como o desktop: chegou à última página dentro do ano). */
export function booksDoneThisYear(now = new Date()): number {
  const start = new Date(now.getFullYear(), 0, 1).getTime()
  return (
    getDb().getFirstSync<{ n: number }>('SELECT COUNT(*) AS n FROM positions WHERE progress >= 0.995 AND updated_at >= ?', start)?.n ?? 0
  )
}

// ---------- Estatísticas completas (mesmas contas do desktop, services/reading.ts) ----------

export interface StatsOverview {
  days: { day: string; seconds: number; pages: number }[]
  weekSeconds: number
  lastWeekSeconds: number
  weekPages: number
  /** Dias da semana já passados, contando hoje (para páginas por dia). */
  daysSoFar: number
  streak: number
  bestStreak: number
  wordsThisWeek: number
  wordsKnown: number
  vocab: { new: number; learning: number; known: number }
  booksDoneThisYear: number
  reading: { id: string; title: string; author: string | null; progress: number; weekSeconds: number }[]
}

function mondayOf(now: Date): Date {
  const m = new Date(now)
  m.setHours(0, 0, 0, 0)
  m.setDate(m.getDate() - ((m.getDay() + 6) % 7))
  return m
}

export function statsOverview(now = new Date()): StatsOverview {
  const db = getDb()
  const monday = mondayOf(now)
  const lastMonday = new Date(monday)
  lastMonday.setDate(monday.getDate() - 7)
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(monday)
    d.setDate(monday.getDate() + i)
    const day = localDay(d)
    const r = db.getFirstSync<{ s: number; p: number }>('SELECT COALESCE(SUM(seconds), 0) AS s, COALESCE(SUM(pages), 0) AS p FROM all_reading_days WHERE day = ?', day)
    return { day, seconds: r?.s ?? 0, pages: r?.p ?? 0 }
  })
  const lastWeekSeconds =
    db.getFirstSync<{ s: number }>('SELECT COALESCE(SUM(seconds), 0) AS s FROM all_reading_days WHERE day >= ? AND day < ?', localDay(lastMonday), localDay(monday))?.s ?? 0

  // Sequência atual e recorde: dias com pelo menos 60 s (hoje ainda pode estar em aberto).
  const readDays = db.getAllSync<{ day: string }>('SELECT day FROM all_reading_days GROUP BY day HAVING SUM(seconds) >= 60 ORDER BY day').map(r => r.day)
  const set = new Set(readDays)
  let streak = 0
  const cursor = new Date(now)
  if (!set.has(localDay(cursor))) cursor.setDate(cursor.getDate() - 1)
  while (set.has(localDay(cursor))) {
    streak++
    cursor.setDate(cursor.getDate() - 1)
  }
  let best = 0
  let run = 0
  let prev: Date | null = null
  for (const day of readDays) {
    const d = new Date(`${day}T12:00:00`)
    run = prev && Math.round((d.getTime() - prev.getTime()) / 86_400_000) === 1 ? run + 1 : 1
    best = Math.max(best, run)
    prev = d
  }

  const vocabRows = db.getAllSync<{ status: string; n: number }>('SELECT status, COUNT(*) AS n FROM vocabulary GROUP BY status')
  const vocab = { new: 0, learning: 0, known: 0 }
  for (const r of vocabRows) if (r.status in vocab) vocab[r.status as keyof typeof vocab] = r.n
  const wordsThisWeek = db.getFirstSync<{ n: number }>('SELECT COUNT(*) AS n FROM vocabulary WHERE created_at >= ?', monday.getTime())?.n ?? 0

  const reading = db.getAllSync<{ id: string; title: string; author: string | null; progress: number; s: number }>(
    `SELECT b.id, b.title, b.author, p.progress,
            COALESCE((SELECT SUM(seconds) FROM all_reading_days r WHERE r.book_id = b.id AND r.day >= ?), 0) AS s
     FROM books b JOIN positions p ON p.book_id = b.id
     WHERE b.deleted_at IS NULL AND b.file_uri <> '' AND p.progress > 0.001 AND p.progress < 0.995
     ORDER BY COALESCE(b.last_opened_at, 0) DESC LIMIT 5`,
    localDay(monday),
  )

  return {
    days,
    weekSeconds: days.reduce((a, d) => a + d.seconds, 0),
    lastWeekSeconds,
    weekPages: days.reduce((a, d) => a + d.pages, 0),
    daysSoFar: ((now.getDay() + 6) % 7) + 1,
    streak,
    bestStreak: Math.max(best, streak),
    wordsThisWeek,
    wordsKnown: vocab.known,
    vocab,
    booksDoneThisYear: booksDoneThisYear(now),
    reading: reading.map(r => ({ id: r.id, title: r.title, author: r.author, progress: r.progress, weekSeconds: r.s })),
  }
}
