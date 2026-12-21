// Testes do motor do cronômetro (src/shared/timer.ts), portados do app mobile, sem framework:
//   npm run test:timer
// O Node 24 lê o TypeScript direto (só tipos apagáveis no arquivo).
import assert from 'node:assert/strict'

const T = await import('../src/shared/timer.ts')

const plan = { mode: 'pomodoro', readMinutes: 25, restMinutes: 5, blocks: 4 }
const t0 = 1_000_000
const running = { startedAt: t0, pausedAt: null, pausedTotal: 0 }
const at = (min) => t0 + min * 60_000

let s = T.snapshot(plan, running, at(10))
assert.equal(s.phase, 'reading')
assert.equal(s.block, 1)
assert.equal(Math.round(s.phaseRemaining), 15 * 60)

s = T.snapshot(plan, running, at(27))
assert.equal(s.phase, 'rest')
assert.equal(s.blocksDone, 1)
assert.equal(Math.round(s.phaseRemaining), 3 * 60)
assert.equal(Math.round(s.readSeconds), 25 * 60)

s = T.snapshot(plan, running, at(31))
assert.equal(s.phase, 'reading')
assert.equal(s.block, 2)

s = T.snapshot(plan, running, at(115))
assert.equal(s.phase, 'done')
assert.equal(s.readSeconds, 100 * 60)
assert.equal(s.restSeconds, 15 * 60)

// 10 min já pausados: no minuto 35 do relógio, só 25 min ativos (começo do descanso).
s = T.snapshot(plan, { startedAt: t0, pausedAt: null, pausedTotal: 10 * 60_000 }, at(35))
assert.equal(s.phase, 'rest')
assert.equal(Math.round(s.activeSeconds), 25 * 60)

// Pausado no minuto 20: o tempo para de contar e não há fim de fase.
const paused = { startedAt: t0, pausedAt: at(20), pausedTotal: 0 }
s = T.snapshot(plan, paused, at(60))
assert.equal(s.paused, true)
assert.equal(Math.round(s.readSeconds), 20 * 60)
assert.equal(s.phaseEndsAt, null)

const b = T.upcomingBoundaries(plan, running, at(10))
assert.deepEqual(
  b.map((x) => x.kind),
  ['rest_start', 'reading_start', 'rest_start', 'reading_start', 'rest_start', 'reading_start', 'session_done']
)
assert.equal(b[0].at, at(25))
assert.equal(b[6].at, at(115))
assert.equal(T.upcomingBoundaries(plan, paused, at(30)).length, 0)
assert.equal(T.planSegments(plan).length, 7)

s = T.snapshot(T.FREE_PLAN, running, at(72))
assert.equal(Math.round(s.readSeconds), 72 * 60)
assert.equal(T.clock(s.readSeconds), '1:12:00')
assert.equal(T.clock(18 * 60 + 42), '18:42')

// Desktop: progresso do plano (barra de tarefas) e fim exato da sessão.
s = T.snapshot(plan, running, at(57.5))
assert.equal(Math.round(s.planProgress * 1000) / 1000, 0.5)
assert.equal(T.snapshot(plan, running, at(200)).planProgress, 1)

console.log('timer: todos os testes passaram')
