import { getDb, uuidv7 } from '../db'
import type { Settings } from '@shared/types'

const DEFAULTS: Settings = {
  userName: '',
  theme: 'system',
  yearlyGoal: 12,
  dailyGoalMinutes: 30
}

export function getRaw(key: string): string | null {
  const row = getDb().prepare('SELECT value FROM settings WHERE key = ?').get(key) as
    | { value: string }
    | undefined
  return row?.value ?? null
}

export function setRaw(key: string, value: string): void {
  getDb()
    .prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(key, value)
}

export function getSettings(): Settings {
  const raw = getRaw('app')
  if (!raw) return { ...DEFAULTS }
  try {
    return { ...DEFAULTS, ...(JSON.parse(raw) as Partial<Settings>) }
  } catch {
    return { ...DEFAULTS }
  }
}

export function setSettings(patch: Partial<Settings>): Settings {
  const next = { ...getSettings(), ...sanitize(patch) }
  setRaw('app', JSON.stringify(next))
  return next
}

function sanitize(p: Partial<Settings>): Partial<Settings> {
  const out: Partial<Settings> = {}
  if (typeof p.userName === 'string') out.userName = p.userName.slice(0, 60)
  if (p.theme === 'light' || p.theme === 'dark' || p.theme === 'system') out.theme = p.theme
  if (Number.isFinite(p.yearlyGoal)) out.yearlyGoal = Math.min(365, Math.max(1, Math.round(p.yearlyGoal!)))
  if (Number.isFinite(p.dailyGoalMinutes))
    out.dailyGoalMinutes = Math.min(600, Math.max(5, Math.round(p.dailyGoalMinutes!)))
  return out
}

export function deviceId(): string {
  let id = getRaw('device_id')
  if (!id) {
    id = uuidv7()
    setRaw('device_id', id)
  }
  return id
}
