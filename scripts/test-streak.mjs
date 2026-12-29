// Testes da sequência de leitura (src/shared/streak.ts), sem framework: npm run test:streak
import assert from 'node:assert/strict'

const { MILESTONES, streakOf, streakTexts, streakToast } = await import('../src/shared/streak.ts')

const now = new Date(2026, 11, 29, 8) // terça-feira
const day = (ago) => {
  const d = new Date(2026, 11, 29 - ago, 12)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => day(from + i))

// Nada lido ainda: um convite.
let s = streakOf([], now)
assert.deepEqual([s.current, s.best, s.todayDone, s.milestone, s.next], [0, 0, false, null, 3])
assert.deepEqual([streakTexts(s).title.key, streakTexts(s).line.key], ['streak.start', 'streak.first'])

// Hoje em aberto não quebra a sequência; ontem em branco, sim.
s = streakOf(range(1, 4), now)
assert.deepEqual([s.current, s.todayDone, s.milestone], [4, false, null])
assert.deepEqual(streakTexts(s).line, { key: 'streak.open', count: 5 })
s = streakOf(range(2, 9), now)
assert.deepEqual([s.current, s.best], [0, 8])
assert.deepEqual(streakTexts(s).line, { key: 'streak.again', count: 8 })

// Conquista: só no dia em que é alcançada.
s = streakOf(range(0, 6), now)
assert.deepEqual([s.current, s.milestone, s.next], [7, 7, 14])
assert.equal(streakTexts(s).title.key, 'streak.milestone.7')
assert.equal(streakToast(s).key, 'streak.milestone.7')
assert.equal(streakOf(range(1, 7), now).milestone, null)
assert.deepEqual(streakToast(streakOf(range(0, 4), now)), { key: 'streak.today', count: 5 })
assert.equal(streakToast(streakOf([day(0)], now)), null)
assert.equal(streakToast(streakOf(range(1, 7), now)), null)

// Depois de um ano, uma conquista por ano.
s = streakOf(range(0, 729), now)
assert.deepEqual([s.current, s.milestone, s.next], [730, 730, 1095])
assert.equal(streakTexts(s).title.key, 'streak.milestone.year')
assert.equal(streakOf(range(0, 399), now).next, 730)

// Calendário: cinco semanas de segunda a domingo, com hoje na última.
s = streakOf([day(0), day(1)], now)
assert.equal(s.calendar.length, 35)
assert.equal(s.calendar[28].day, day(1), 'a última semana começa na segunda')
assert.deepEqual(s.calendar.filter((d) => d.read).map((d) => d.day), [day(1), day(0)])
assert.equal(streakOf([], new Date(2026, 11, 27, 23)).calendar[34].day, '2026-12-27', 'domingo fecha a semana')

// Todo texto escolhido existe nos três idiomas, nos dois apps.
const { readFileSync } = await import('node:fs')
const keys = ['streak.start', 'streak.first', 'streak.done', 'streak.today', 'streak.next', 'streak.days_other', 'streak.open_other', 'streak.again_other', 'streak.milestone.year']
for (const m of MILESTONES.filter((n) => n < 365)) keys.push(`streak.milestone.${m}`)
for (const file of ['src/shared/i18n/messages/streak.ts', 'mobile/src/i18n/messages.ts']) {
  const text = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')
  for (const key of keys) assert.equal(text.split(`'${key}':`).length - 1, 3, `${file}: ${key}`)
}
console.log('sequência: contagem, conquistas, calendário e textos conferidos')
