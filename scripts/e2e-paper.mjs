// Leitura no papel no app Electron de verdade: capa, sessão, notificação do Windows e barra de tarefas.
//   npm run test:e2e:paper        [FOLIO_E2E_SHOTS=<pasta p/ screenshots>]
// Perfil temporário: não mexe na sua biblioteca. No processo principal só as bordas são trocadas:
// a resposta do seletor de arquivos, o relógio (Date.now), Notification.show e setProgressBar.
// O que o Windows desenha (o balão e a barra colorida) continua sendo conferência manual.
import { _electron as electron } from 'playwright-core'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const shots = process.env.FOLIO_E2E_SHOTS
if (shots) mkdirSync(shots, { recursive: true })
const userData = mkdtempSync(join(tmpdir(), 'pinha-paper-e2e-'))
const files = mkdtempSync(join(tmpdir(), 'pinha-paper-img-'))
const goodImage = join(root, 'src/renderer/src/assets/illustrations/person-shelf.webp')
// Extensão certa, conteúdo que o Chromium não abre (o mesmo caso de um HEIC renomeado).
const badImage = join(files, 'capa.jpg')
writeFileSync(badImage, 'isto não é uma imagem')

let failed = 0
const check = (name, ok, info = '') => {
  if (!ok) failed++
  console.log(`${ok ? '✓' : '✗'} ${name} ${info}`)
}
const MIN = 60_000

let app, win
async function launch() {
  app = await electron.launch({
    args: [join(root, 'out', 'main', 'index.js')],
    cwd: root,
    env: { ...process.env, FOLIO_USER_DATA: userData, ELECTRON_RENDERER_URL: '' }
  })
  win = await app.firstWindow()
  win.on('pageerror', (e) => check('sem erro na página', false, e.message))
  await win.waitForSelector('.app-sidebar')
  await app.evaluate(({ BrowserWindow, Notification, dialog }) => {
    const w = BrowserWindow.getAllWindows()[0]
    const probe = (globalThis.__probe = { notifications: [], bar: [], focused: true, picked: null, filters: null, offset: 0, realNow: Date.now })
    Date.now = () => probe.realNow() + probe.offset
    Notification.prototype.show = function () {
      probe.notifications.push({ title: this.title, body: this.body })
      probe.last = this
    }
    const setBar = w.setProgressBar.bind(w)
    w.setProgressBar = (value, options) => {
      probe.bar.push({ value, mode: options?.mode ?? null })
      setBar(value, options)
    }
    w.isFocused = () => probe.focused
    dialog.showOpenDialog = async (_w, options) => {
      probe.filters = options.filters
      return probe.picked ? { canceled: false, filePaths: [probe.picked] } : { canceled: true, filePaths: [] }
    }
  })
}
const setProbe = (patch) => app.evaluate((_e, p) => void Object.assign(globalThis.__probe, p), patch)
const probe = () => app.evaluate(() => ({ notifications: globalThis.__probe.notifications, bar: globalThis.__probe.bar, filters: globalThis.__probe.filters }))
const reset = () => app.evaluate(() => void Object.assign(globalThis.__probe, { notifications: [], bar: [] }))
const lastBar = async () => (await probe()).bar.at(-1)
const session = () => win.evaluate(() => window.folio.session.get())
const shot = async (name) => {
  if (!shots) return
  await win.waitForTimeout(500)
  await win.screenshot({ path: join(shots, `${name}.png`) })
}
/** Adianta o relógio do main e reagenda a próxima troca (setSound reagenda sem mexer no cronômetro). */
async function advance(ms) {
  await app.evaluate((_e, d) => void (globalThis.__probe.offset += d), ms)
  await win.evaluate(() => window.folio.session.setSound(true))
}
const waitNotifications = async (n) => {
  for (let i = 0; i < 40; i++) {
    if ((await probe()).notifications.length >= n) return
    await win.waitForTimeout(250)
  }
}
const waitToast = (text) => win.waitForSelector(`.toast:has-text("${text}")`, { timeout: 10_000 })
const pomodoro = { mode: 'pomodoro', readMinutes: 25, restMinutes: 5, blocks: 2 }

await launch()
await win.evaluate(() => window.folio.settings.set({ language: 'pt-BR' }))
await win.reload()
await win.waitForSelector('.app-sidebar')

// ---------- Capa: seletor, imagem ruim e imagem boa ----------
await win.click('.app-sidebar .nav-item:has-text("Biblioteca")')
await win.click('button:has-text("Livro de papel")')
await win.waitForSelector('.paper-form')
await setProbe({ picked: badImage })
await win.click('.paper-form button:has-text("Escolher foto")')
await win.waitForSelector('[role="alertdialog"]')
const notice = await win.textContent('[role="alertdialog"]')
check('imagem ilegível mostra o aviso da marca', notice.includes('Essa imagem não abriu') && notice.includes('JPG, PNG ou WebP'))
await shot('image-error')
const extensions = (await probe()).filters.flatMap((f) => f.extensions)
check('o seletor não oferece HEIC', !extensions.some((x) => /hei[cf]|\*/i.test(x)), extensions.join(', '))
await win.click('[role="alertdialog"] button')
await win.waitForSelector('[role="alertdialog"]', { state: 'detached' })
check('o formulário continua aberto depois do aviso', await win.isVisible('.paper-form'))
await setProbe({ picked: join(files, 'sumiu.png') })
await win.click('.paper-form button:has-text("Escolher foto")')
await win.waitForSelector('[role="alertdialog"]')
check('arquivo que sumiu: aviso sem texto técnico', !/ENOENT|Error/i.test(await win.textContent('[role="alertdialog"]')))
await win.click('[role="alertdialog"] button')
await win.waitForSelector('[role="alertdialog"]', { state: 'detached' })
await setProbe({ picked: goodImage })
await win.click('.paper-form button:has-text("Escolher foto")')
await win.waitForSelector('.paper-form .cover img')
await win.getByLabel('Título', { exact: true }).fill('Dom Casmurro')
await win.fill('.paper-form input[placeholder="256"]', '256')
await win.click('.paper-form .btn-primary')
await win.waitForSelector('.paper-page')
const book = (await win.evaluate(() => window.folio.paper.list()))[0]
check('foto escolhida no PC vira a capa', book.coverImage?.startsWith('data:image/jpeg') && readdirSync(join(userData, 'paper-covers')).length === 1)
check('sem leitura ainda, o tempo é "0 min"', (await win.textContent('.paper-numbers .number >> nth=0')).startsWith('0 min'))
await win.evaluate(async (b) => window.folio.paper.update(b, { coverImage: null }), book.id)
check('remover a foto apaga o arquivo', readdirSync(join(userData, 'paper-covers')).length === 0)

// ---------- Barra de tarefas: ligar, pausar, descartar ----------
await reset()
await win.evaluate(([id, plan]) => window.folio.session.start(id, plan, true), [book.id, pomodoro])
let bar = await lastBar()
check('sessão ligada: barra de tarefas com progresso', bar.value > 0 && bar.mode === 'normal', JSON.stringify(bar))
await win.evaluate(() => window.folio.session.pause())
bar = await lastBar()
check('pausa: barra no modo pausado', bar.value > 0 && bar.mode === 'paused', JSON.stringify(bar))
await win.evaluate(() => window.folio.session.resume())
check('continuar: barra volta ao normal', (await lastBar()).mode === 'normal')
await win.evaluate(() => window.folio.session.discard())
check('descartar limpa a barra', (await lastBar()).value === -1 && (await session()) === null)

// ---------- Notificação: só com a janela sem foco ----------
await win.evaluate(([id, plan]) => window.folio.session.start(id, plan, true), [book.id, pomodoro])
await reset()
await advance(25 * MIN - 1500)
await waitToast('Hora de descansar')
check('janela em foco: aviso no app, sem notificação do Windows', (await probe()).notifications.length === 0)
bar = await lastBar()
check('descanso: barra no modo pausado, perto da metade', bar.mode === 'paused' && bar.value > 0.4 && bar.value < 0.5, JSON.stringify(bar))

await setProbe({ focused: false })
await advance(5 * MIN - 1500)
await waitNotifications(1)
let sent = (await probe()).notifications
check('janela sem foco: uma notificação do Windows', sent.length === 1 && sent[0].title === 'Hora de voltar a ler', JSON.stringify(sent))
check('a notificação diz o bloco e o livro', sent[0]?.body.includes('Bloco 2 de 2') && sent[0]?.body.includes('Dom Casmurro'))

await win.click('.app-sidebar .nav-item:has-text("Ajustes")')
await app.evaluate(() => globalThis.__probe.last.emit('click'))
await win.waitForSelector('.session-screen', { timeout: 5000 })
check('clicar na notificação abre a sessão', true)

// Janela minimizada de verdade: vale como sem foco, mesmo que o sistema ainda diga que tem foco.
await reset()
await setProbe({ focused: true })
await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].minimize())
await advance(25 * MIN - 1500)
await waitNotifications(1)
sent = (await probe()).notifications
check('janela minimizada: notificação no fim da sessão', sent.length === 1 && sent[0].title === 'Sessão concluída', JSON.stringify(sent))
check('fim do plano limpa a barra', (await lastBar()).value === -1 && (await session()).endedAt !== null)
await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].restore())
await win.evaluate(() => window.folio.session.finish({ endPage: 40, note: '', finishedBook: false }))
let saved = await win.evaluate((id) => window.folio.paper.get(id), book.id)
check('sessão salva com 50 min e a página', saved.readSeconds >= 2990 && saved.readSeconds <= 3000 && saved.currentPage === 40, `${saved.readSeconds}s`)

// ---------- PC em suspensão: o temporizador atrasa e vale a fase de agora ----------
await setProbe({ focused: false })
await reset()
await win.evaluate(([id, plan]) => window.folio.session.start(id, plan, true), [book.id, pomodoro])
await app.evaluate(() => {
  // Agenda com 1,5 s para a troca e então pula 3 h: é o que acontece quando o PC acorda.
  globalThis.__probe.offset += 25 * 60_000 - 1500
})
await win.evaluate(() => window.folio.session.setSound(true))
await app.evaluate(() => void (globalThis.__probe.offset += 3 * 60 * 60_000))
await waitNotifications(1)
sent = (await probe()).notifications
const slept = await session()
check('PC dormiu além do plano: só "Sessão concluída"', sent.length === 1 && sent[0].title === 'Sessão concluída', JSON.stringify(sent.map((n) => n.title)))
check('e a sessão termina na hora certa', slept.endedAt !== null && Math.abs(slept.endedAt - slept.clock.startedAt - slept.clock.pausedTotal - 55 * MIN) < 1000)
await win.evaluate(() => window.folio.session.discard())

// ---------- A sessão sobrevive ao app fechado ----------
await win.evaluate((id) => window.folio.session.start(id, { mode: 'free', readMinutes: 0, restMinutes: 0, blocks: 1 }, false), book.id)
bar = await lastBar()
check('leitura livre: barra em movimento, sem porcentagem', bar.mode === 'indeterminate', JSON.stringify(bar))
const before = await session()
await app.close()
await launch()
const after = await session()
check('a sessão continua depois de fechar e abrir o app', after?.id === before.id && after.clock.startedAt === before.clock.startedAt)
await win.evaluate(() => window.folio.session.discard())
check('descartar limpa a barra também depois de reabrir', (await lastBar()).value === -1)
check('perfil temporário em uso', existsSync(join(userData, 'pinha.db')))
await app.close()

console.log(failed ? `\n${failed} verificação(ões) falharam` : '\nleitura no papel: tudo certo')
process.exit(failed ? 1 : 0)
