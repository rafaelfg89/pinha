// Testes do motor do cronômetro (src/reading/timer.ts), sem framework:
//   node scripts/test-timer.mjs
// Compila o arquivo com o esbuild (já é dependência de desenvolvimento) e roda as asserções.
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const dir = mkdtempSync(join(tmpdir(), 'pinha-timer-'))
const out = join(dir, 'timer.mjs')
await build({ entryPoints: ['src/reading/timer.ts'], outfile: out, format: 'esm', logLevel: 'error' })
const T = await import(pathToFileURL(out).href)
// Os links da notificação da sessão (modules/reading-live), puros como o motor.
const linksOut = join(dir, 'links.mjs')
await build({ entryPoints: ['modules/reading-live/src/surfaceModel.ts'], outfile: linksOut, format: 'esm', logLevel: 'error' })
const L = await import(pathToFileURL(linksOut).href)
rmSync(dir, { recursive: true, force: true })

const plan = { mode: 'pomodoro', readMinutes: 25, restMinutes: 5, blocks: 4 }
const t0 = 1_000_000
const running = { startedAt: t0, pausedAt: null, pausedTotal: 0 }
const at = min => t0 + min * 60_000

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
  b.map(x => x.kind),
  ['rest_start', 'reading_start', 'rest_start', 'reading_start', 'rest_start', 'reading_start', 'session_done'],
)
assert.equal(b[0].at, at(25))
assert.equal(b[6].at, at(115))
assert.equal(T.upcomingBoundaries(plan, paused, at(30)).length, 0)
assert.equal(T.planSegments(plan).length, 7)

s = T.snapshot(T.FREE_PLAN, running, at(72))
assert.equal(Math.round(s.readSeconds), 72 * 60)
assert.equal(T.clock(s.readSeconds), '1:12:00')
assert.equal(T.clock(18 * 60 + 42), '18:42')

// Links de ação da sessão (achado B10): só a notificação do app, que conhece a chave, age sozinha.
const active = { id: 'sessao-1234', bookId: 'livro-5678', endedAt: null }
const fromNotice = L.sessionUrl(active.bookId, 'stop', active.id)
assert.equal(fromNotice, 'pinhabook://session/livro-5678?action=stop&k=sessao-1234')
assert.deepEqual(L.parseSessionActionUrl(fromNotice), { id: 'livro-5678', action: 'stop', key: 'sessao-1234' })
assert.deepEqual(L.parseSessionActionUrl('pinhabook://session/livro-5678?action=pause'), { id: 'livro-5678', action: 'pause', key: null })
assert.equal(L.parseSessionActionUrl('pinhabook://session/livro-5678?action=explode'), null)
assert.equal(L.sessionUrl('livro-5678'), 'pinhabook://session/livro-5678')

assert.deepEqual(L.decideSessionLink({ bookId: 'livro-5678', action: 'stop', key: 'sessao-1234' }, active), { kind: 'apply', action: 'stop' })
assert.deepEqual(L.decideSessionLink({ bookId: 'livro-5678', action: 'pause', key: 'sessao-1234' }, active), { kind: 'apply', action: 'pause' })
// De um site: sem chave ou com chave errada, encerrar pergunta antes; pausar e retomar não fazem nada.
assert.deepEqual(L.decideSessionLink({ bookId: 'livro-5678', action: 'stop' }, active), { kind: 'confirm_stop' })
assert.deepEqual(L.decideSessionLink({ bookId: 'livro-5678', action: 'stop', key: 'chute' }, active), { kind: 'confirm_stop' })
assert.equal(L.decideSessionLink({ bookId: 'livro-5678', action: 'pause' }, active), null)
assert.equal(L.decideSessionLink({ bookId: 'livro-5678', action: 'resume', key: '' }, active), null)
// Outro livro, ação desconhecida, sessão encerrada ou nenhuma sessão: nada.
assert.equal(L.decideSessionLink({ bookId: 'outro', action: 'stop', key: 'sessao-1234' }, active), null)
assert.equal(L.decideSessionLink({ bookId: 'livro-5678', action: 'explode', key: 'sessao-1234' }, active), null)
assert.equal(L.decideSessionLink({ bookId: 'livro-5678', action: 'stop', key: 'sessao-1234' }, { ...active, endedAt: 1 }), null)
assert.equal(L.decideSessionLink({ bookId: 'livro-5678', action: 'stop', key: 'sessao-1234' }, null), null)
assert.equal(L.decideSessionLink({ bookId: 'livro-5678', action: ['stop'], key: ['sessao-1234'] }, active), null)

console.log('timer: todos os testes passaram')
