// Clubes de leitura no app Electron de verdade (Figma › WK1, WK2).
//   npm run test:e2e:clubs        [FOLIO_E2E_SHOTS=<pasta p/ screenshots>]
// Perfil temporário e servidor de mentira que segue o contrato de api/src/routes/clubs.ts.
// A conta já entra com os termos aceitos (o fluxo de entrada é coberto pelo e2e da conta).
import { _electron as electron } from 'playwright-core'
import { randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const shots = process.env.FOLIO_E2E_SHOTS
if (shots) mkdirSync(shots, { recursive: true })
const userData = mkdtempSync(join(tmpdir(), 'pinha-clubs-e2e-'))

let failed = 0
const check = (name, ok, info = '') => {
  if (!ok) failed++
  console.log(`${ok ? '✓' : '✗'} ${name} ${info}`)
}

// ---------- Dados de mentira ----------
const day = (offset) => {
  const d = new Date()
  d.setDate(d.getDate() + offset)
  return d.toISOString().slice(0, 10)
}
const person = (name, avatar, role = 'member') => ({ publicId: randomUUID(), displayName: name, avatar, role })
const marina = person('Marina', 2, 'owner')
const joana = person('Joana', 3)
const duda = person('Duda', 5)
const ana = person('Ana', 4, 'owner')
const stages = [
  { id: randomUUID(), position: 1, firstChapter: 1, lastChapter: 4, dueOn: day(-10), current: false },
  { id: randomUUID(), position: 2, firstChapter: 5, lastChapter: 8, dueOn: day(4), current: true },
  { id: randomUUID(), position: 3, firstChapter: 9, lastChapter: 13, dueOn: day(18), current: false },
  { id: randomUUID(), position: 4, firstChapter: 14, lastChapter: 20, dueOn: day(32), current: false }
]
const quintas = {
  id: randomUUID(),
  name: 'Clube das Quintas',
  about: null,
  status: 'active',
  joinPolicy: 'invite',
  memberLimit: 100,
  members: 14,
  people: [marina, joana, duda, person('Bia', 1), person('Léo', 6)],
  me: { role: 'moderator', progressChapter: 6, shareProgress: false },
  book: { id: randomUUID(), title: 'Dom Casmurro', author: 'Machado de Assis', coverUrl: null, chapters: 20, links: [], stages }
}
const verao = {
  id: randomUUID(),
  name: 'Leituras de Verão',
  about: 'Clássicos leves para as férias.',
  status: 'active',
  joinPolicy: 'approval',
  memberLimit: 100,
  members: 8,
  people: [person('Rita', 1, 'owner'), person('Gabi', 3)],
  me: { role: 'member', progressChapter: null, shareProgress: false },
  book: { id: randomUUID(), title: 'Orgulho e preconceito', author: 'Jane Austen', coverUrl: null, chapters: 61, links: [], stages: [{ id: randomUUID(), position: 1, firstChapter: 1, lastChapter: 10, dueOn: day(7), current: true }] }
}
const sala = {
  id: randomUUID(),
  name: 'Sala de Estar',
  about: 'Romances brasileiros, uma vez por mês.',
  status: 'active',
  joinPolicy: 'invite',
  memberLimit: 100,
  members: 6,
  people: [ana],
  me: { role: 'member', progressChapter: null, shareProgress: false },
  book: { id: randomUUID(), title: 'Vidas secas', author: 'Graciliano Ramos', coverUrl: null, chapters: 13, links: [], stages: [{ id: randomUUID(), position: 1, firstChapter: 1, lastChapter: 6, dueOn: day(14), current: true }] }
}
const at = (h, m) => {
  const d = new Date()
  d.setHours(h, m, 0, 0)
  return d.toISOString()
}
const post = (author, body, time, extra = {}) => ({ id: randomUUID(), body, hidden: false, replyToId: null, createdAt: time, mine: false, author, reactions: [], ...extra })
const me = person('Clara', 6)
const thursday = (() => {
  const d = new Date()
  d.setDate(d.getDate() + ((4 - d.getDay() + 7) % 7 || 7))
  d.setHours(19, 30, 0, 0)
  return d
})()

const server = {
  calls: [],
  profile: null,
  clubs: [quintas, verao],
  posts: {
    [stages[1].id]: [
      post(marina, 'Pergunta da semana: o que vocês acharam do capítulo dos olhos de ressaca?', at(18, 2), {
        reactions: [{ kind: 'agree', count: 4, mine: false }, { kind: 'love', count: 2, mine: false }]
      }),
      post(joana, 'Que imagem! Parece que a Capitu puxa a gente para dentro.', at(19, 40), { reactions: [{ kind: 'agree', count: 4, mine: false }] }),
      post(me, 'E o Bentinho conta tudo do jeito dele. Será que dá para confiar?', at(19, 42), { mine: true }),
      post(duda, 'Eu já desconfiei no capítulo 7, hein.', at(19, 51))
    ],
    [stages[2].id]: [post(marina, 'O que acontece no seminário muda tudo.', at(20, 10))]
  },
  meetings: {
    [quintas.id]: [
      { id: randomUUID(), startsAt: thursday.toISOString(), endsAt: new Date(thursday.getTime() + 90 * 60_000).toISOString(), stageId: stages[1].id, note: null, state: 'scheduled', roomUrl: null, going: 5, people: [marina, joana, duda], myRsvp: null }
    ]
  },
  notices: [{ id: 1, kind: 'join_approved', clubId: quintas.id, clubName: quintas.name, payload: {}, createdAt: new Date().toISOString(), readAt: null }],
  prefs: { meetings: true, roomOpen: true, messages: true, invites: true },
  blocks: []
}
const summary = (c) => {
  const meeting = server.meetings[c.id]?.find((m) => m.state !== 'closed')
  const cur = c.book.stages.find((s) => s.current)
  return {
    id: c.id,
    name: c.name,
    status: c.status,
    membership: 'active',
    role: c.me.role,
    members: c.members,
    book: { title: c.book.title, author: c.book.author, coverUrl: c.book.coverUrl },
    stage: cur ? { firstChapter: cur.firstChapter, lastChapter: cur.lastChapter, dueOn: cur.dueOn } : null,
    nextMeetingAt: meeting?.startsAt ?? null
  }
}

const account = { id: randomUUID(), email: 'clara@example.com', providers: ['google'], createdAt: '2026-12-01T12:00:00.000Z', termsVersion: '9999-12-31', cloud: { mode: 'full' } }
const api = createServer(async (req, res) => {
  let raw = ''
  for await (const chunk of req) raw += chunk
  const body = raw ? JSON.parse(raw) : {}
  const url = new URL(req.url, 'http://x')
  const route = `${req.method} ${url.pathname}`
  const send = (status, json) => res.writeHead(status, { 'content-type': 'application/json' }).end(json === undefined ? '' : JSON.stringify(json))
  const ok = (data) => send(200, { data })
  const none = () => res.writeHead(204).end()
  server.calls.push({ route, body, query: url.search })
  const club = (id) => server.clubs.find((c) => c.id === id)
  let m

  if (route === 'POST /v1/auth/refresh') return ok({ accessToken: `access-${randomUUID()}`, refreshToken: 'refresh-1', expiresIn: 900 })
  if (route === 'GET /v1/me') return ok(account)
  if (route.startsWith('POST /v1/events') || route.startsWith('POST /v1/sync') || route === 'POST /v1/me/terms' || route === 'POST /v1/me/analytics-consent') return none()
  if (route === 'GET /v1/sync/pull') return ok({ changes: [], rev: 0, hasMore: false })

  if (route === 'GET /v1/clubs/profile') return ok(server.profile)
  if (route === 'PUT /v1/clubs/profile') {
    server.profile = { publicId: me.publicId, displayName: body.displayName, avatar: body.avatar }
    return ok(server.profile)
  }
  if (route === 'GET /v1/clubs') return ok(server.clubs.map(summary))
  if (route === 'POST /v1/clubs') {
    if (!server.profile) return send(403, { error: { code: 'PROFILE_REQUIRED' } })
    const c = { ...structuredClone(sala), id: randomUUID(), name: body.name, about: body.about, joinPolicy: body.joinPolicy, people: [me], members: 1, me: { role: 'owner', progressChapter: null, shareProgress: false } }
    c.book = { ...c.book, title: body.book.title, author: body.book.author ?? null, chapters: body.book.chapters, stages: body.stages.map((s, i) => ({ id: randomUUID(), position: i + 1, ...s, current: i === 0 })) }
    server.clubs.push(c)
    return ok({ clubId: c.id })
  }
  if (route === 'GET /v1/clubs/blocks') return ok(server.blocks)
  if ((m = /^PUT \/v1\/clubs\/blocks\/(.+)$/.exec(route))) {
    server.blocks.push({ publicId: m[1], displayName: 'Duda', avatar: 5 })
    return none()
  }
  if ((m = /^GET \/v1\/clubs\/invites\/([\w-]+)$/.exec(route))) {
    if (m[1] !== 'convite-sala-1') return send(404, { error: { code: 'INVITE_INVALID' } })
    return ok({ name: sala.name, about: sala.about, joinPolicy: 'invite', members: 6, owner: { displayName: 'Ana', avatar: 4 }, book: { title: sala.book.title, author: sala.book.author, coverUrl: null } })
  }
  if ((m = /^POST \/v1\/clubs\/invites\/([\w-]+)\/accept$/.exec(route))) {
    if (!server.profile) return send(403, { error: { code: 'PROFILE_REQUIRED' } })
    if (!club(sala.id)) server.clubs.push(sala)
    return ok({ clubId: sala.id, membership: 'active' })
  }
  if ((m = /^GET \/v1\/clubs\/([\w-]+)$/.exec(route))) return club(m[1]) ? ok(club(m[1])) : send(404, { error: { code: 'CLUB_NOT_FOUND' } })
  if ((m = /^PATCH \/v1\/clubs\/([\w-]+)\/me$/.exec(route))) {
    club(m[1]).me.progressChapter = body.progressChapter
    return none()
  }
  if ((m = /^POST \/v1\/clubs\/([\w-]+)\/invites$/.exec(route))) return ok({ code: 'convite-novo-7', expiresAt: new Date(Date.now() + 7 * 864e5).toISOString() })
  if ((m = /^GET \/v1\/clubs\/([\w-]+)\/members$/.exec(route))) {
    const c = club(m[1])
    return ok([...c.people.map((p) => ({ ...p, status: 'active', progressChapter: null })), { ...person('Tomás', 2), status: 'pending', progressChapter: null }])
  }
  if ((m = /^GET \/v1\/clubs\/([\w-]+)\/stages\/([\w-]+)\/posts$/.exec(route))) {
    const c = club(m[1])
    const st = c.book.stages.find((s) => s.id === m[2])
    const locked = (c.me.progressChapter ?? 0) < st.firstChapter && url.searchParams.get('reveal') !== 'true'
    const all = (server.posts[st.id] ?? []).filter((p) => !server.blocks.some((b) => b.publicId === p.author.publicId))
    return ok({ locked, stage: { id: st.id, firstChapter: st.firstChapter, lastChapter: st.lastChapter }, total: all.length, posts: locked ? [] : [...all].reverse() })
  }
  if ((m = /^POST \/v1\/clubs\/([\w-]+)\/stages\/([\w-]+)\/posts$/.exec(route))) {
    if (/https?:/.test(body.body)) return send(422, { error: { code: 'POST_LINKS_NOT_ALLOWED' } })
    const p = post(me, body.body, new Date().toISOString(), { mine: true })
    ;(server.posts[m[2]] ??= []).push(p)
    return ok({ id: p.id, createdAt: p.createdAt })
  }
  if ((m = /^POST \/v1\/clubs\/([\w-]+)\/posts\/([\w-]+)\/reactions$/.exec(route))) {
    const p = Object.values(server.posts).flat().find((x) => x.id === m[2])
    const r = p.reactions.find((x) => x.kind === body.kind) ?? (p.reactions.push({ kind: body.kind, count: 0, mine: false }), p.reactions.at(-1))
    r.mine = !r.mine
    r.count += r.mine ? 1 : -1
    return ok({ on: r.mine })
  }
  if ((m = /^POST \/v1\/clubs\/([\w-]+)\/posts\/([\w-]+)\/report$/.exec(route))) return ok({ id: randomUUID(), dueAt: new Date(Date.now() + 2 * 864e5).toISOString() })
  if ((m = /^GET \/v1\/clubs\/([\w-]+)\/meetings$/.exec(route))) {
    return ok((server.meetings[m[1]] ?? []).map((x) => ({ id: x.id, startsAt: x.startsAt, endsAt: x.endsAt, stageId: x.stageId, open: x.state === 'open', closed: x.state === 'closed', going: x.going })))
  }
  if ((m = /^GET \/v1\/clubs\/([\w-]+)\/meetings\/([\w-]+)$/.exec(route))) return ok(server.meetings[m[1]].find((x) => x.id === m[2]))
  if ((m = /^POST \/v1\/clubs\/([\w-]+)\/meetings\/([\w-]+)\/rsvp$/.exec(route))) {
    const x = server.meetings[m[1]].find((y) => y.id === m[2])
    if (body.going && x.myRsvp !== true) x.going++
    x.myRsvp = body.going
    return none()
  }
  if ((m = /^POST \/v1\/clubs\/([\w-]+)\/meetings$/.exec(route))) {
    const x = { id: randomUUID(), startsAt: body.startsAt, endsAt: new Date(Date.parse(body.startsAt) + 90 * 60_000).toISOString(), stageId: body.stageId, note: null, state: 'scheduled', roomUrl: null, going: 0, people: [], myRsvp: null }
    ;(server.meetings[m[1]] ??= []).push(x)
    return ok({ id: x.id })
  }
  if (route === 'GET /v1/notifications') {
    const after = Number(url.searchParams.get('after') ?? 0)
    return ok(server.notices.filter((n) => n.id > after).sort((a, b) => b.id - a.id))
  }
  if (route === 'GET /v1/notifications/preferences') return ok(server.prefs)
  if (route === 'PUT /v1/notifications/preferences') return ok(Object.assign(server.prefs, body))
  send(404, { error: { code: 'NOT_FOUND' } })
})
await new Promise((r) => api.listen(0, '127.0.0.1', r))
const called = (re) => server.calls.filter((c) => re.test(c.route))

// ---------- App ----------
const app = await electron.launch({
  args: [join(root, 'out', 'main', 'index.js')],
  cwd: root,
  env: { ...process.env, FOLIO_USER_DATA: userData, ELECTRON_RENDERER_URL: '', PINHA_API_URL: `http://127.0.0.1:${api.address().port}`, PINHA_GOOGLE_CLIENT_ID: 'test-client' }
})
let win = await app.firstWindow()
win.on('pageerror', (e) => check('sem erro na página', false, e.message))
await win.waitForSelector('.app-sidebar')
await win.setViewportSize({ width: 1440, height: 864 })

// Conta já guardada: o mesmo caminho do app quando reabre com alguém dentro.
await app.evaluate(({ safeStorage }, a) => {
  globalThis.__seed = { account: JSON.stringify({ ...a, plan: 'cloud', cloud: { mode: 'full', readOnlyUntil: null, usage: null } }), refresh: safeStorage.encryptString('refresh-1').toString('base64') }
}, account)
const seed = await app.evaluate(() => globalThis.__seed)
await win.evaluate(() => window.folio.settings.set({ language: 'pt-BR', theme: 'light', userName: 'Clara' }))
await app.close()
{
  const db = new DatabaseSync(join(userData, 'pinha.db'))
  const put = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
  put.run('account', seed.account)
  put.run('account_refresh', seed.refresh)
  put.run('terms_acceptance', JSON.stringify({ [account.id]: { version: '9999-12-31', acceptedAt: Date.now(), synced: true } }))
  db.close()
}
const app2 = await electron.launch({
  args: [join(root, 'out', 'main', 'index.js')],
  cwd: root,
  env: { ...process.env, FOLIO_USER_DATA: userData, ELECTRON_RENDERER_URL: '', PINHA_API_URL: `http://127.0.0.1:${api.address().port}`, PINHA_GOOGLE_CLIENT_ID: 'test-client' }
})
win = await app2.firstWindow()
win.on('pageerror', (e) => check('sem erro na página', false, e.message))
await win.waitForSelector('.app-sidebar')
await win.setViewportSize({ width: 1440, height: 864 })
await app2.evaluate(({ shell, clipboard }) => {
  globalThis.__opened = []
  shell.openExternal = async (u) => void globalThis.__opened.push(u)
  globalThis.__clip = () => clipboard.readText()
})

const shot = async (name) => {
  if (!shots) return
  await win.waitForTimeout(500)
  await win.screenshot({ path: join(shots, `${name}.png`) })
}
const until = async (test, ms = 8000) => {
  for (let t = 0; t < ms; t += 100) {
    if (await test()) return true
    await new Promise((r) => setTimeout(r, 100))
  }
  return false
}
const rawSetting = (key) => {
  const db = new DatabaseSync(join(userData, 'pinha.db'), { readOnly: true })
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key)
  db.close()
  return row?.value ?? null
}

// ---------- Barra lateral ----------
const nav = await win.$$eval('.app-sidebar .nav-item', (items) => items.map((i) => i.textContent.trim()))
check('Clubes no lugar de Estatísticas', nav.includes('Clubes') && !nav.includes('Estatísticas'), nav.join(', '))
await win.click('.sidebar-note')
await win.waitForSelector('h1:has-text("Estatísticas")')
check('as estatísticas abrem pela nota de dias seguidos, com volta', await win.isVisible('.back-link:has-text("Início")'))

// ---------- Lista e clube (WK1) ----------
await win.click('.app-sidebar .nav-item:has-text("Clubes")')
await win.waitForSelector('.club-card')
await win.waitForSelector('.club-view h1')
check('dois clubes na lista', (await win.$$('.club-card')).length === 2)
check('o primeiro clube abre ao lado', (await win.textContent('.club-view h1')) === 'Clube das Quintas')
check('criar clube aparece para quem tem a Pinha Cloud', await win.isVisible('.clubs-list-head .btn-primary'))
check('cronograma com 4 etapas, a atual marcada', (await win.$$('.club-view .stage-row')).length === 4 && (await win.$$('.club-view .stage-row.current')).length === 1)
check('próximo encontro no cartão verde', (await win.textContent('.club-meeting')).includes('19:30'))
await shot('wk1-clube')

await win.click('.club-book button[aria-label="Um capítulo a mais"]')
await until(() => called(/^PATCH \/v1\/clubs\/.+\/me$/).length > 0)
check('avançar um capítulo vai para o servidor', called(/^PATCH \/v1\/clubs\/.+\/me$/).at(-1)?.body.progressChapter === 7)

// Encontro: vou, e os lembretes ligam sozinhos.
await win.click('.club-meeting .btn')
await win.waitForSelector('.club-dialog')
await shot('encontro')
await win.click('.club-dialog [role="radio"]:has-text("Vou")')
await win.waitForSelector('.club-dialog .switch[aria-checked="true"]')
const reminders = JSON.parse(rawSetting('club_meeting_reminders') ?? '{}')
check('confirmar presença guarda os dois lembretes', Object.values(reminders).some((r) => r.dayBefore && r.quarterBefore))
await shot('encontro-vou')
await win.keyboard.press('Escape')
await win.waitForSelector('.club-dialog', { state: 'detached' })

// ---------- Etapa e conversa (WK2) ----------
await win.click('.club-view .stage-row.current')
await win.waitForSelector('.talk-panel .message')
check('quatro mensagens na conversa', (await win.$$('.talk-panel .message')).length === 4)
check('a minha mensagem fica à direita', (await win.$$('.talk-panel .message.mine')).length === 1)
check('papel de quem cuida aparece', (await win.textContent('.talk-panel')).includes('Criou o clube'))
await shot('wk2-conversa')
await win.fill('.talk-input', 'Capitu sabia de tudo.')
await win.keyboard.press('Enter')
await until(async () => (await win.$$('.talk-panel .message')).length === 5)
check('Enter envia a mensagem', called(/^POST \/v1\/clubs\/.+\/posts$/).at(-1)?.body.body === 'Capitu sabia de tudo.')
await win.fill('.talk-input', 'olha https://spam.example')
await win.keyboard.press('Enter')
await win.waitForSelector('.toast:has-text("sem links")')
check('link na mensagem mostra o aviso do clube', true)
await win.fill('.talk-input', '')
await win.click('.talk-panel .message:not(.mine) >> nth=1 >> .reaction:has-text("Concordo")')
await until(() => called(/reactions$/).length > 0)
check('reagir manda a reação', called(/reactions$/).at(-1)?.body.kind === 'agree')

// Opções da mensagem: botão direito.
await win.click('.talk-panel .message:has-text("Duda") .message-text', { button: 'right' })
await win.waitForSelector('.dialog-options')
await shot('opcoes-mensagem')
await win.click('.option-item:has-text("Denunciar")')
await win.waitForSelector('.club-dialog')
await win.click('.club-dialog .option-item:has-text("Conta o que vem depois")')
await win.click('.club-dialog .btn-primary:has-text("Enviar denúncia")')
await win.waitForSelector('.club-dialog h2:has-text("Obrigado por avisar")')
await shot('denuncia-enviada')
await win.click('.club-dialog .switch')
await win.click('.club-dialog .btn-primary')
await win.waitForSelector('.club-dialog', { state: 'detached' })
check('denúncia com motivo e bloqueio', called(/report$/).at(-1)?.body.reason === 'spoiler' && called(/^PUT \/v1\/clubs\/blocks\//).length === 1)

// Etapa à frente: fechada, com "Ver mesmo assim".
await win.click('.clubs-list .stage-row >> nth=2')
await win.waitForSelector('.talk-locked')
check('etapa à frente chega fechada', (await win.textContent('.talk-locked')).includes('Você está no capítulo 7'))
await shot('etapa-fechada')
await win.click('.talk-locked .btn-primary')
await win.waitForSelector('.talk-panel .message')
check('ver mesmo assim abre a conversa', called(/posts$/).some((c) => c.query.includes('reveal=true')))

// ---------- Convite com perfil ----------
await win.click('.back-link:has-text("Clubes")')
await win.waitForSelector('.club-card')
await win.click('.clubs-list button:has-text("Tenho um convite")')
await win.fill('.club-dialog input', 'pinhabook://clubs/invite/convite-sala-1')
await win.click('.club-dialog .btn-primary')
await win.waitForSelector('.invite-card')
await shot('convite')
await win.click('.club-dialog .btn-primary:has-text("Entrar no clube")')
await win.waitForSelector('.club-dialog h2:has-text("Como o clube vai ver você")')
await win.fill('.club-dialog input', 'Clara')
await win.click('.avatar-picker button >> nth=5')
await shot('perfil')
await win.click('.club-dialog .btn-primary')
await win.waitForSelector('.club-rules')
check('combinados pedem os 18 anos antes', await win.isDisabled('.club-dialog .btn-primary'))
await win.check('.check-row input')
await shot('combinados')
await win.click('.club-dialog .btn-primary')
await win.waitForSelector('.club-view h1:has-text("Sala de Estar")')
check('perfil salvo e convite aceito em seguida', server.profile?.displayName === 'Clara' && server.profile.avatar === 6 && (await win.$$('.club-card')).length === 3)

// ---------- Criar clube ----------
await win.click('.clubs-list-head .btn-primary')
await win.waitForSelector('.club-dialog h2:has-text("Novo clube")')
await win.click('.club-dialog .btn-primary')
check('sem nome, livro e capítulos, o passo 1 não avança', (await win.$$('.club-dialog .field-error')).length >= 2)
await win.fill('.club-dialog input >> nth=0', 'Leitoras da quinta')
await shot('novo-clube-passo-1')
await win.keyboard.press('Escape')
await win.waitForSelector('.club-dialog', { state: 'detached' })

// ---------- Convidar ----------
await win.click('.club-card:has-text("Clube das Quintas")')
await win.waitForSelector('.club-view h1:has-text("Clube das Quintas")')
await win.click('.club-head button[aria-label="Opções do clube"]')
await win.waitForSelector('.dialog-options')
const menu = await win.$$eval('.dialog-options .option-item', (o) => o.map((x) => x.textContent.trim()))
check('menu de quem ajuda a cuidar tem marcar encontro e sair', menu.includes('Marcar encontro') && menu.includes('Sair do clube'), menu.join(', '))
await win.click('.option-item:has-text("Convidar pessoas")')
await win.waitForSelector('.invite-code:has-text("convite-novo-7")')
await win.click('.club-dialog .btn-primary')
await until(async () => (await app2.evaluate(() => globalThis.__clip())).includes('pinhabook://clubs/invite/convite-novo-7'))
check('copiar convite leva link e código', (await app2.evaluate(() => globalThis.__clip())).includes('convite-novo-7'))
await shot('convidar')
await win.keyboard.press('Escape')

// ---------- Avisos ----------
check('a primeira leitura da caixa só marca o ponto de partida', JSON.parse(rawSetting('clubs_last_notice') ?? '{}')[account.id] === 1)
server.notices.push({ id: 2, kind: 'room_open', clubId: quintas.id, clubName: quintas.name, payload: { meetingId: server.meetings[quintas.id][0].id }, createdAt: new Date().toISOString(), readAt: null })
await app2.evaluate(({ app }) => app.emit('browser-window-focus'))
await until(() => JSON.parse(rawSetting('clubs_last_notice') ?? '{}')[account.id] === 2)
check('aviso novo é lido da caixa de entrada', called(/^GET \/v1\/notifications$/).some((c) => c.query === '?after=1'))
await app2.evaluate(({ BrowserWindow }, target) => BrowserWindow.getAllWindows()[0].webContents.send('clubs:open', target), { kind: 'meeting', clubId: quintas.id, meetingId: server.meetings[quintas.id][0].id })
await win.waitForSelector('.club-dialog')
check('clicar no aviso abre o encontro', (await win.textContent('.club-dialog')).includes('Clube das Quintas'))
await win.keyboard.press('Escape')

await win.click('.app-sidebar .nav-item:has-text("Ajustes")')
await win.click('.settings-nav button:has-text("Clubes e avisos")')
await win.waitForSelector('.settings-panel .switch')
await win.click('.settings-panel .switch >> nth=2')
await until(() => called(/^PUT \/v1\/notifications\/preferences$/).length > 0)
check('desligar respostas vai para o servidor', called(/^PUT \/v1\/notifications\/preferences$/).at(-1)?.body.messages === false)
check('pessoa bloqueada aparece nos Ajustes', (await win.textContent('.settings-panel')).includes('Duda'))
await shot('ajustes-avisos')

await app2.close()
api.close()
console.log(failed ? `\n${failed} falha(s)` : '\ntudo certo')
process.exit(failed ? 1 : 0)
