// Clubes no app Electron contra a API DE VERDADE (Postgres local), não um servidor de mentira.
//   PINHA_E2E_API=http://127.0.0.1:3342 node scripts/e2e-clubs-api.mjs   [FOLIO_E2E_SHOTS=<pasta>]
// Precisa da API rodando em development com o seed de demonstração (`npm run db:seed -- --demo` em api/,
// que cria o "Clube das Quintas"). A conta e a sessão saem de api/scripts/dev-session.ts, pelo próprio
// servidor; o resto passa pelas telas. O que a tela faz é conferido no banco.
import { _electron as electron } from 'playwright-core'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const API = process.env.PINHA_E2E_API ?? 'http://127.0.0.1:3342'
const shots = process.env.FOLIO_E2E_SHOTS
if (shots) mkdirSync(shots, { recursive: true })
const userData = mkdtempSync(join(tmpdir(), 'pinha-clubs-api-e2e-'))

let failed = 0
const check = (name, ok, info = '') => {
  if (!ok) failed++
  console.log(`${ok ? '✓' : '✗'} ${name} ${info}`)
}

// ---------- Conta e sessão emitidas pelo servidor ----------
const health = await fetch(`${API}/health`).then((r) => r.ok, () => false)
if (!health) {
  console.error(`API fora do ar em ${API}`)
  process.exit(1)
}
const session = JSON.parse(
  execFileSync(process.execPath, ['--env-file=.env', '--experimental-strip-types', '--no-warnings', 'scripts/dev-session.ts', '--invite', 'Clube das Quintas'], {
    cwd: join(root, 'api'),
    encoding: 'utf8'
  })
)
/** Consulta no Postgres da API (o container do docker-compose). */
const dbName = new URL(execFileSync(process.execPath, ['--env-file=.env', '-e', 'process.stdout.write(process.env.DATABASE_URL)'], { cwd: join(root, 'api'), encoding: 'utf8' }).replace(/^"|"$/g, '')).pathname.slice(1)
const sql = (query) => execFileSync('docker', ['exec', 'pinha-db', 'psql', '-U', 'pinha', '-d', dbName, '-tAc', query], { encoding: 'utf8' }).trim()
const me = session.accountId

// A moderação também pela API de verdade: o backoffice (entrada local) oculta o spoiler denunciado
// do seed, e a conversa precisa mostrar a mensagem como retirada.
{
  const login = await fetch(`${API}/v1/admin/auth/dev`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'admin@pinha.local' }) }).then((r) => r.json())
  const admin = { authorization: `Bearer ${login.data.token}` }
  const open = await fetch(`${API}/v1/admin/reports?status=open`, { headers: admin }).then((r) => r.json())
  for (const r of open.data.filter((x) => x.club === 'Clube das Quintas' && x.reason === 'spoiler')) {
    await fetch(`${API}/v1/admin/reports/${r.id}/resolve`, { method: 'POST', headers: { ...admin, 'content-type': 'application/json' }, body: JSON.stringify({ action: 'hide_post' }) })
  }
}

// Links de compra do livro atual, como o dono deixaria: uma livraria conhecida e a página do próprio dono.
const quintasBook = sql(`select b.id from club_book b join club c on c.id = b.club_id where c.name = 'Clube das Quintas' and b.current`)
const ownerName = sql(`select p.display_name from club_member m join club c on c.id = m.club_id join public_profile p on p.account_id = m.account_id where c.name = 'Clube das Quintas' and m.role = 'owner'`)
sql(`delete from club_book_link where book_id = '${quintasBook}'`)
sql(`insert into club_book_link (book_id, label, url, partnership, created_at) values ('${quintasBook}', 'Amazon', 'https://www.amazon.com.br/dp/8535914846', false, now() - interval '1 minute'), ('${quintasBook}', 'Amazon', 'https://www.editora-exemplo.com.br/dom-casmurro', true, now())`)

// Um clube aberto e aprovado na busca, para Descobrir (23/12): o "Leituras de Verão" do seed.
sql(`update club set join_policy = 'open', listing = 'listed', listing_reviewed_at = now() where name = 'Leituras de Verão'`)

// ---------- App ----------
const env = { ...process.env, FOLIO_USER_DATA: userData, ELECTRON_RENDERER_URL: '', PINHA_API_URL: API, PINHA_GOOGLE_CLIENT_ID: 'test-client' }
let app = await electron.launch({ args: [join(root, 'out', 'main', 'index.js')], cwd: root, env })
let win = await app.firstWindow()
await win.waitForSelector('.app-sidebar')
await win.evaluate(() => window.folio.settings.set({ language: 'pt-BR', theme: 'light', userName: 'Clara' }))
const sealed = await app.evaluate(({ safeStorage }, token) => safeStorage.encryptString(token).toString('base64'), session.refreshToken)
await app.close()
{
  const db = new DatabaseSync(join(userData, 'pinha.db'))
  const put = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
  put.run('account', JSON.stringify({ id: me, email: null, providers: ['google'], createdAt: Date.now(), plan: 'free', cloud: { mode: 'none', readOnlyUntil: null, usage: null } }))
  put.run('account_refresh', sealed)
  put.run('terms_acceptance', JSON.stringify({ [me]: { version: '2026-12-23', acceptedAt: Date.now(), synced: true } }))
  db.close()
}
app = await electron.launch({ args: [join(root, 'out', 'main', 'index.js')], cwd: root, env })
win = await app.firstWindow()
win.on('pageerror', (e) => check('sem erro na página', false, e.message))
await win.waitForSelector('.app-sidebar')
await win.setViewportSize({ width: 1440, height: 864 })

const shot = async (name) => {
  if (!shots) return
  await win.waitForTimeout(500)
  await win.screenshot({ path: join(shots, `api-${name}.png`) })
}
const until = async (test, ms = 10000) => {
  for (let t = 0; t < ms; t += 200) {
    if (await test()) return true
    await new Promise((r) => setTimeout(r, 200))
  }
  return false
}

try {
  // ---------- Sem clube ----------
  await win.click('.app-sidebar .nav-item:has-text("Clubes")')
  await win.waitForSelector('.clubs-list')
  await until(async () => (await win.$$('.skeleton')).length === 0)
  check('conta nova: nenhum clube ainda', (await win.$$('.club-card')).length === 0)
  check('conta sem Pinha Cloud não vê "Criar clube"', !(await win.isVisible('.clubs-list-head .btn-primary')))

  // ---------- Convite, perfil e combinados ----------
  await win.click('.clubs-list button:has-text("Tenho um convite")')
  await win.fill('.club-dialog input', `pinhabook://clubs/invite/${session.inviteCode}`)
  await win.click('.club-dialog .btn-primary')
  await win.waitForSelector('.invite-card')
  check('o convite mostra o clube do servidor', (await win.textContent('.invite-card')).includes('Clube das Quintas'))
  await shot('convite')
  await win.click('.club-dialog .btn-primary:has-text("Entrar no clube")')
  await win.waitForSelector('.club-dialog h2:has-text("Como o clube vai ver você")')
  check('sem perfil, o servidor pede o perfil antes de entrar', true)
  await win.fill('.club-dialog input', 'Clara')
  await win.click('.avatar-picker button >> nth=5')
  await win.click('.club-dialog .btn-primary')
  await win.waitForSelector('.club-rules')
  await win.check('.check-row input')
  await win.click('.club-dialog .btn-primary')
  await win.waitForSelector('.club-view h1:has-text("Clube das Quintas")')
  check('perfil salvo no banco', sql(`select display_name || '|' || avatar from public_profile where account_id = '${me}'`) === 'Clara|6')
  check('entrou no clube no banco', sql(`select m.status from club_member m join club c on c.id = m.club_id where m.account_id = '${me}' and c.name = 'Clube das Quintas'`) === 'active')
  check('cronograma de 4 etapas vindo do servidor', (await win.$$('.club-view .stage-row')).length === 4)
  await shot('clube')

  // ---------- Progresso ----------
  await win.click('.club-book button[aria-label="Um capítulo a mais"]')
  await until(() => sql(`select m.progress_chapter from club_member m where m.account_id = '${me}'`) === '1')
  check('avançar capítulo grava no banco', sql(`select m.progress_chapter from club_member m where m.account_id = '${me}'`) === '1')

  // ---------- Encontro ----------
  await win.click('.club-meeting .btn')
  await win.waitForSelector('.club-dialog [role="radio"]:has-text("Vou")')
  await win.click('.club-dialog [role="radio"]:has-text("Vou")')
  await until(() => sql(`select going from club_meeting_rsvp where account_id = '${me}'`) === 't')
  check('presença confirmada no banco', sql(`select going from club_meeting_rsvp where account_id = '${me}'`) === 't')
  await win.waitForSelector('.club-dialog .switch[aria-checked="true"]')
  check('lembretes ligados no computador', true)
  await shot('encontro')
  await win.keyboard.press('Escape')

  // ---------- Conversa ----------
  // Clara está no capítulo 1: a conversa dos capítulos 5 a 8 chega fechada.
  await win.click('.club-view .stage-row:has-text("Capítulos 5 a 8")')
  await win.waitForSelector('.talk-locked')
  check('etapa à frente chega fechada pelo servidor', true)
  await win.click('.talk-locked .btn-primary')
  await win.waitForSelector('.talk-panel .message')
  const texts = await win.$$eval('.talk-panel .message-text', (els) => els.map((e) => e.textContent))
  check('mensagens do servidor na conversa', texts.some((t) => t.includes('olhos de ressaca')))
  check('a mensagem oculta pela moderação aparece como retirada, sem o texto', texts.some((t) => t.includes('retirada pela moderação')) && !texts.some((t) => t.includes('vocês vão ver')))
  await win.fill('.talk-input', 'Cheguei agora, mas já gostei da Capitu.')
  await win.keyboard.press('Enter')
  await until(() => sql(`select count(*) from club_post where author_id = '${me}'`) === '1')
  check('mensagem gravada no banco', sql(`select body from club_post where author_id = '${me}'`) === 'Cheguei agora, mas já gostei da Capitu.')
  await win.fill('.talk-input', 'Vejam em https://exemplo.com')
  await win.keyboard.press('Enter')
  await win.waitForSelector('.toast:has-text("sem links")')
  check('link recusado pelo servidor, com o aviso do app', sql(`select count(*) from club_post where author_id = '${me}'`) === '1')
  await win.waitForSelector('.toast', { state: 'detached' }).catch(() => {})
  await win.fill('.talk-input', 'Entra no t.me/grupo que a gente conversa')
  await win.keyboard.press('Enter')
  await win.waitForSelector('.toast:has-text("sem links")')
  check('link disfarçado recusado pelo servidor (auditoria 23/12)', sql(`select count(*) from club_post where author_id = '${me}'`) === '1')
  await win.waitForSelector('.toast', { state: 'detached' }).catch(() => {})
  await win.fill('.talk-input', 'Sai daqui, nigger')
  await win.keyboard.press('Enter')
  await win.waitForSelector('.toast:has-text("não cabe no clube")')
  check('ofensa recusada, com o texto do app (auditoria 23/12)', sql(`select count(*) from club_post where author_id = '${me}'`) === '1')
  await win.fill('.talk-input', '')
  await win.click('.talk-panel .message:has-text("Joana") .reaction:has-text("Concordo")', { force: true })
  await until(() => sql(`select count(*) from club_post_reaction where account_id = '${me}'`) === '1')
  check('reação gravada no banco', sql(`select kind from club_post_reaction where account_id = '${me}'`) === 'agree')
  await shot('conversa')

  // ---------- Denúncia ----------
  await win.click('.talk-panel .message:has-text("Joana") .message-text', { button: 'right' })
  await win.waitForSelector('.dialog-options')
  await win.click('.option-item:has-text("Denunciar")')
  await win.click('.club-dialog .option-item:has-text("Outro motivo")')
  await win.click('.club-dialog .btn-primary:has-text("Enviar denúncia")')
  await win.waitForSelector('.club-dialog h2:has-text("Obrigado por avisar")')
  check('denúncia gravada no banco, com prazo', sql(`select reason || '|' || (due_at > now()) from content_report where reporter_id = '${me}' and post_id is not null`) === 'other|true')
  await win.click('.club-dialog .btn-primary')

  // ---------- Links de compra (decisão de 23/12) ----------
  await win.click('.app-sidebar .nav-item:has-text("Clubes")')
  await win.click('.club-card:has-text("Clube das Quintas")')
  await win.waitForSelector('.club-view button:has-text("Comprar na Amazon")')
  const buttons = await win.$$eval('.club-view button[title^="https://"]', (els) => els.map((e) => e.textContent ?? ''))
  check('livraria conhecida: "Comprar na Amazon" com o endereço', buttons[0]?.includes('Comprar na Amazon') && buttons[0]?.includes('amazon.com.br'))
  check('página própria: nome de quem criou, nunca o rótulo digitado', buttons[1]?.includes(`Comprar com ${ownerName}`) && buttons[1]?.includes('editora-exemplo.com.br') && !buttons[1]?.includes('Amazon'), `(${buttons[1]})`)
  await shot('links')
  await win.click('.club-view button[aria-label="Denunciar link"] >> nth=1')
  await win.waitForSelector('.club-dialog h2:has-text("O que tem de errado neste link?")')
  await win.click('.club-dialog .option-item:has-text("Golpe ou página falsa")')
  await win.click('.club-dialog .btn-primary:has-text("Enviar denúncia")')
  await win.waitForSelector('.club-dialog h2:has-text("Obrigado por avisar")')
  check('denúncia do link gravada no banco', sql(`select reason || '|' || link_url from content_report where reporter_id = '${me}' and link_url is not null`) === 'scam|https://www.editora-exemplo.com.br/dom-casmurro')
  await win.click('.club-dialog .btn-primary:has-text("Voltar para o clube")')

  // ---------- Descobrir clubes (23/12) ----------
  await win.click('.clubs-list button[aria-label="Descobrir clubes"]')
  await win.fill('.club-dialog .search-field input', 'Leituras de Ver')
  await win.waitForSelector('.club-dialog .discover-card:has-text("Leituras de Verão")')
  const cards = await win.$$eval('.club-dialog .discover-card', (els) => els.map((e) => e.textContent ?? ''))
  check('a busca acha o clube aprovado, e só os da busca', cards.length >= 1 && cards.every((c) => !c.includes('Clube das Quintas')), `(${cards.length})`)
  await shot('descobrir')
  await win.click('.club-dialog .discover-card:has-text("Leituras de Verão")')
  await win.waitForSelector('.club-dialog .btn-ember:has-text("Entrar no clube")')
  await win.click('.club-dialog .btn-ember:has-text("Entrar no clube")')
  await win.waitForSelector('.club-view h1:has-text("Leituras de Verão")')
  check('entrar pela busca grava no banco', sql(`select m.status from club_member m join club c on c.id = m.club_id where m.account_id = '${me}' and c.name = 'Leituras de Verão'`) === 'active')

  // ---------- Avisos ----------
  await win.click('.app-sidebar .nav-item:has-text("Ajustes")')
  await win.click('.settings-nav button:has-text("Clubes e avisos")')
  await win.waitForSelector('.settings-panel .switch')
  await win.click('.settings-panel .switch >> nth=2')
  await until(() => sql(`select messages from notification_preference where account_id = '${me}'`) === 'f')
  check('preferência de aviso gravada no banco', sql(`select messages from notification_preference where account_id = '${me}'`) === 'f')
  await shot('ajustes')
} catch (err) {
  failed++
  console.log(`✗ parou: ${err.message.split('\n')[0]}`)
  if (shots) await win.screenshot({ path: join(shots, 'api-erro.png') }).catch(() => {})
} finally {
  await app.close()
}
console.log(failed ? `\n${failed} falha(s)` : '\ntudo certo')
process.exit(failed ? 1 : 0)
