import { getDb, localDay, tx, uuidv7 } from '../db'
import { deviceId, getSettings } from './settings'
import type { Bookmark, DayStat, Highlight, PageText, ReadingPosition, StatsSummary, VocabStatus } from '@shared/types'

// ---------- Posição de leitura ----------

export function savePosition(id: string, pos: Omit<ReadingPosition, 'maxPage' | 'updatedAt'>): void {
  const page = Math.max(1, Math.floor(pos.page))
  getDb()
    .prepare(
      `INSERT INTO reading_positions (document_id, page, top, left, scale, max_page, device_id, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(document_id) DO UPDATE SET
         page = excluded.page, top = excluded.top, left = excluded.left, scale = excluded.scale,
         max_page = MAX(reading_positions.max_page, excluded.page),
         device_id = excluded.device_id, updated_at = excluded.updated_at`
    )
    .run(id, page, pos.top, pos.left, pos.scale, page, deviceId(), Date.now())
}

// ---------- Índice full-text ----------

export function indexBegin(id: string): void {
  getDb().prepare('DELETE FROM doc_text WHERE document_id = ?').run(id)
}

export function indexAddPages(id: string, pages: PageText[]): void {
  const ins = getDb().prepare('INSERT INTO doc_text (document_id, page, text) VALUES (?, ?, ?)')
  tx(() => {
    for (const p of pages) {
      const text = (p.text || '').replace(/\s+/g, ' ').trim()
      if (text) ins.run(id, p.page, text)
    }
  })
}

export function indexFinish(id: string): void {
  getDb().prepare('UPDATE documents SET indexed_at = ? WHERE id = ?').run(Date.now(), id)
}

// ---------- Marcadores e trechos ----------

export function listBookmarks(documentId?: string): Bookmark[] {
  const sql = `SELECT b.id, b.document_id AS documentId, d.title, b.page, b.label, b.created_at AS createdAt
    FROM bookmarks b JOIN documents d ON d.id = b.document_id
    WHERE d.deleted_at IS NULL ${documentId ? 'AND b.document_id = ?' : ''}
    ORDER BY b.created_at DESC`
  const st = getDb().prepare(sql)
  return (documentId ? st.all(documentId) : st.all()) as unknown as Bookmark[]
}

export function toggleBookmark(documentId: string, page: number): boolean {
  const db = getDb()
  const ex = db.prepare('SELECT id FROM bookmarks WHERE document_id = ? AND page = ?').get(documentId, page)
  if (ex) {
    db.prepare('DELETE FROM bookmarks WHERE document_id = ? AND page = ?').run(documentId, page)
    return false
  }
  const now = Date.now()
  db.prepare('INSERT INTO bookmarks (id, document_id, page, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(
    uuidv7(),
    documentId,
    page,
    now,
    now
  )
  return true
}

export function removeBookmark(id: string): void {
  getDb().prepare('DELETE FROM bookmarks WHERE id = ?').run(id)
}

export function listHighlights(): Highlight[] {
  return getDb()
    .prepare(
      `SELECT h.id, h.document_id AS documentId, d.title, h.page, h.text, h.created_at AS createdAt
       FROM highlights h JOIN documents d ON d.id = h.document_id
       WHERE d.deleted_at IS NULL ORDER BY h.created_at DESC`
    )
    .all() as unknown as Highlight[]
}

export function addHighlight(documentId: string, page: number, text: string): Highlight {
  const id = uuidv7()
  const now = Date.now()
  getDb()
    .prepare('INSERT INTO highlights (id, document_id, page, text, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(id, documentId, page, text.slice(0, 4000), now, now)
  return listHighlights().find((h) => h.id === id)!
}

export function removeHighlight(id: string): void {
  getDb().prepare('DELETE FROM highlights WHERE id = ?').run(id)
}

// ---------- Estatísticas ----------

export function addReading(documentId: string, seconds: number, pages: number): void {
  const s = Math.max(0, Math.min(600, Math.round(seconds)))
  const p = Math.max(0, Math.min(200, Math.round(pages)))
  if (!s && !p) return
  getDb()
    .prepare(
      `INSERT INTO reading_days (document_id, day, seconds, pages, updated_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(document_id, day) DO UPDATE SET
         seconds = reading_days.seconds + excluded.seconds,
         pages = reading_days.pages + excluded.pages,
         updated_at = excluded.updated_at`
    )
    .run(documentId, localDay(), s, p, Date.now())
}

function addDays(d: Date, n: number): Date {
  const x = new Date(d)
  x.setDate(x.getDate() + n)
  return x
}

export function statsSummary(): StatsSummary {
  const db = getDb()
  const settings = getSettings()
  const today = new Date()
  const mondayOffset = (today.getDay() + 6) % 7
  const monday = addDays(today, -mondayOffset)
  monday.setHours(0, 0, 0, 0)

  const byDay = new Map<string, DayStat>()
  const rows = db
    // Digital e papel somam no mesmo dia: metas, sequência e gráfico contam os dois.
    .prepare(
      `SELECT day, SUM(seconds) AS seconds, SUM(pages) AS pages FROM (
         SELECT day, seconds, pages FROM reading_days
         UNION ALL SELECT day, seconds, pages FROM paper_reading_days
       ) GROUP BY day`
    )
    .all() as unknown as DayStat[]
  for (const r of rows) byDay.set(r.day, { day: r.day, seconds: Number(r.seconds), pages: Number(r.pages) })

  const week: DayStat[] = []
  for (let i = 0; i < 7; i++) {
    const day = localDay(addDays(monday, i))
    week.push(byDay.get(day) ?? { day, seconds: 0, pages: 0 })
  }
  let lastWeekSeconds = 0
  for (let i = 1; i <= 7; i++) lastWeekSeconds += byDay.get(localDay(addDays(monday, -i)))?.seconds ?? 0

  // Sequência: dias seguidos com pelo menos 1 minuto (hoje ainda pode estar em aberto).
  const active = (d: string): boolean => (byDay.get(d)?.seconds ?? 0) >= 60
  let streak = 0
  let cursor = active(localDay(today)) ? today : addDays(today, -1)
  while (active(localDay(cursor))) {
    streak++
    cursor = addDays(cursor, -1)
  }
  const days = [...byDay.keys()].filter(active).sort()
  let best = 0
  let run = 0
  let prev: string | null = null
  for (const d of days) {
    run = prev && localDay(addDays(new Date(prev + 'T12:00:00'), 1)) === d ? run + 1 : 1
    best = Math.max(best, run)
    prev = d
  }

  const weekStart = monday.getTime()
  const wordsThisWeek = (
    db.prepare('SELECT COUNT(*) AS n FROM vocabulary WHERE created_at >= ?').get(weekStart) as { n: number }
  ).n
  const vocab: Record<VocabStatus, number> = { new: 0, learning: 0, known: 0 }
  for (const r of db.prepare('SELECT status, COUNT(*) AS n FROM vocabulary GROUP BY status').all() as unknown as {
    status: VocabStatus
    n: number
  }[])
    vocab[r.status] = Number(r.n)

  const yearStart = new Date(today.getFullYear(), 0, 1).getTime()
  const finishedThisYear = (
    db
      .prepare(
        `SELECT COUNT(*) AS n FROM reading_positions p JOIN documents d ON d.id = p.document_id
         WHERE d.deleted_at IS NULL AND d.page_count > 0 AND p.max_page >= d.page_count - 1 AND p.updated_at >= ?`
      )
      .get(yearStart) as { n: number }
  ).n
  const paperFinished = (
    db
      .prepare("SELECT COUNT(*) AS n FROM paper_books WHERE status = 'done' AND deleted_at IS NULL AND finished_at >= ?")
      .get(yearStart) as { n: number }
  ).n

  const weekDays = week.map((w) => w.day)
  const perBook = db
    .prepare(
      `SELECT r.document_id AS documentId, d.title, SUM(r.seconds) AS seconds
       FROM reading_days r JOIN documents d ON d.id = r.document_id
       WHERE r.day >= ? AND r.day <= ? AND d.deleted_at IS NULL
       GROUP BY r.document_id ORDER BY seconds DESC`
    )
    .all(weekDays[0], weekDays[6]) as unknown as StatsSummary['perBook']

  return {
    week,
    weekSeconds: week.reduce((a, b) => a + b.seconds, 0),
    weekPages: week.reduce((a, b) => a + b.pages, 0),
    lastWeekSeconds,
    streak,
    bestStreak: Math.max(best, streak),
    wordsThisWeek: Number(wordsThisWeek),
    vocab,
    finishedThisYear: Number(finishedThisYear) + Number(paperFinished),
    yearlyGoal: settings.yearlyGoal,
    dailyGoalMinutes: settings.dailyGoalMinutes,
    perBook: perBook.map((b) => ({ ...b, seconds: Number(b.seconds) }))
  }
}
