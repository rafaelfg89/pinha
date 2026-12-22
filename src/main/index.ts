import { app, BrowserWindow, nativeTheme, net, protocol, session, shell, type WebContents } from 'electron'
import { copyFileSync, existsSync, mkdirSync } from 'node:fs'
import { join, normalize, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { closeDb, openDb } from './db'
import { disposeSessions, initSessions, sessionWindowReady } from './services/session'
import { registerIpc } from './ipc'
import { accountState, initAccount } from './services/account'
import { clubsAccountChanged, initClubs, openTarget, queueTarget, stopClubs, targetFromUrl } from './services/clubs'
import { disposeTelemetry, initTelemetry, resetTelemetry } from './services/telemetry'
import { importPaths } from './services/library'
import { finishSync, initSync } from './services/sync'
import { cloudAccountChanged, initCloud, stopCloud } from './services/cloud'
import { getRaw, getSettings, setRaw } from './services/settings'

// Em produção o renderer é servido por app://folio/ (fetch e workers do pdf.js funcionam; file:// não).
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }
])

// Todo renderer roda em sandbox, mesmo um que alguém esqueça de configurar.
app.enableSandbox()

// Nome do app: Pinha Book. A pasta de dados continua %APPDATA%\Pinha (dev, testes e instalado).
app.setName('Pinha Book')
if (process.platform === 'win32') app.setAppUserModelId('com.studioaraucaria.pinha')
// Perfil isolado para testes automatizados (não mexe na biblioteca real).
if (process.env['FOLIO_USER_DATA']) app.setPath('userData', process.env['FOLIO_USER_DATA'])
else {
  const dir = join(app.getPath('appData'), 'Pinha')
  migrateFromFolio(join(app.getPath('appData'), 'Folio'), dir)
  app.setPath('userData', dir)
}

/** O app se chamava Folio: traz a biblioteca antiga (folio.db) na primeira execução como Pinha. */
function migrateFromFolio(oldDir: string, newDir: string): void {
  try {
    if (existsSync(join(newDir, 'pinha.db')) || !existsSync(join(oldDir, 'folio.db'))) return
    mkdirSync(newDir, { recursive: true })
    for (const suffix of ['', '-wal', '-shm']) {
      const from = join(oldDir, `folio.db${suffix}`)
      if (existsSync(from)) copyFileSync(from, join(newDir, `pinha.db${suffix}`))
    }
  } catch (err) {
    console.error('[migração Folio → Pinha]', err)
  }
}

const isDev = !app.isPackaged && !!process.env['ELECTRON_RENDERER_URL']
let win: BrowserWindow | null = null
let pendingPdf: string | null = null
let pendingLink: string | null = null
let closing = false

// Sem a caixa de erro nativa do Electron: o erro vai para o log e o app mostra o próprio aviso.
process.on('uncaughtException', (err) => {
  console.error('[main] erro não tratado', err)
  if (win && !win.isDestroyed()) win.webContents.send('app:error')
})
process.on('unhandledRejection', (reason) => {
  console.error('[main] promessa rejeitada sem tratamento', reason)
})

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', (_e, argv) => {
    // Abriu de novo antes de o app terminar de fechar: volta assim que este sair.
    if (closing) app.relaunch()
    if (!win) return
    if (win.isMinimized()) win.restore()
    win.focus()
    const pdf = pdfFromArgv(argv)
    if (pdf) void openExternalPdf(pdf)
    const link = linkFromArgv(argv)
    if (link) openLink(link)
  })
  app.whenReady().then(start)
}

/** Convite de clube aberto pelo link pinhabook:// (o Windows passa o link como argumento). */
function linkFromArgv(argv: string[]): string | null {
  return argv.slice(1).find((a) => /^pinhabook:\/\//i.test(a)) ?? null
}

function openLink(url: string): void {
  const target = targetFromUrl(url)
  if (target) openTarget(target)
}

function pdfFromArgv(argv: string[]): string | null {
  return argv.slice(1).find((a) => a.toLowerCase().endsWith('.pdf') && existsSync(a)) ?? null
}

async function openExternalPdf(path: string): Promise<void> {
  const [doc] = await importPaths([path])
  if (doc && win) win.webContents.send('app:open-document', doc.id)
}

const COLORS = {
  light: { bg: '#F6EEE3', fg: '#161513' },
  dark: { bg: '#14221B', fg: '#F6EEE3' }
}

function applyTheme(): void {
  nativeTheme.themeSource = getSettings().theme
  const c = nativeTheme.shouldUseDarkColors ? COLORS.dark : COLORS.light
  if (win && process.platform === 'win32') {
    win.setTitleBarOverlay({ color: c.bg, symbolColor: c.fg, height: 36 })
    win.setBackgroundColor(c.bg)
  }
}

function start(): void {
  hardenSessions()
  openDb()
  nativeTheme.themeSource = getSettings().theme

  const rendererDir = join(__dirname, '../renderer')
  protocol.handle('app', (req) => {
    const { pathname } = new URL(req.url)
    const file = normalize(join(rendererDir, decodeURIComponent(pathname)))
    if (!file.startsWith(rendererDir + sep)) return new Response('Not found', { status: 404 })
    return net.fetch(pathToFileURL(file).toString())
  })

  registerIpc(() => win, applyTheme)
  initSessions(() => win)
  initClubs(() => win)
  initAccount((state) => {
    if (!state.account) resetTelemetry()
    if (win && !win.isDestroyed()) win.webContents.send('account:changed', state)
    cloudAccountChanged()
    clubsAccountChanged(state.account?.id ?? null)
  })
  clubsAccountChanged(accountState().account?.id ?? null)
  initTelemetry()
  initSync(() => win)
  initCloud(() => win)
  nativeTheme.on('updated', applyTheme)

  // Links pinhabook:// (convites de clube) abrem o app. Em desenvolvimento, o registro fica de fora.
  if (app.isPackaged) app.setAsDefaultProtocolClient('pinhabook')

  createWindow()
  pendingPdf = pdfFromArgv(process.argv)
  pendingLink = linkFromArgv(process.argv)

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
}

function createWindow(): void {
  let bounds: { width: number; height: number; x?: number; y?: number; maximized?: boolean } = {
    width: 1440,
    height: 900
  }
  try {
    bounds = { ...bounds, ...JSON.parse(getRaw('window') ?? '{}') }
  } catch {
    /* usa o padrão */
  }
  const c = nativeTheme.shouldUseDarkColors ? COLORS.dark : COLORS.light

  win = new BrowserWindow({
    width: bounds.width,
    height: bounds.height,
    x: bounds.x,
    y: bounds.y,
    minWidth: 1024,
    minHeight: 680,
    show: false,
    title: 'Pinha Book',
    // No app instalado o ícone vem do .exe; em dev usamos o PNG.
    icon: app.isPackaged ? undefined : join(__dirname, '../../build/icon.png'),
    backgroundColor: c.bg,
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: c.bg, symbolColor: c.fg, height: 36 },
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      navigateOnDragDrop: false,
      safeDialogs: true,
      spellcheck: false
    }
  })
  if (bounds.maximized) win.maximize()

  win.once('ready-to-show', () => win?.show())

  win.webContents.on('did-finish-load', () => {
    sessionWindowReady()
    if (pendingPdf) {
      const p = pendingPdf
      pendingPdf = null
      void openExternalPdf(p)
    }
    if (pendingLink) {
      // A tela pede o alvo assim que liga os ouvintes (clubs:takePending).
      const target = targetFromUrl(pendingLink)
      pendingLink = null
      if (target) queueTarget(target)
    }
  })

  win.on('close', () => {
    if (!win) return
    const b = win.getNormalBounds()
    setRaw('window', JSON.stringify({ ...b, maximized: win.isMaximized() }))
  })
  win.on('closed', () => {
    win = null
  })

  if (isDev) void win.loadURL(process.env['ELECTRON_RENDERER_URL']!)
  else void win.loadURL('app://folio/index.html')
}

// ---------- Endurecimento (auditoria B15) ----------

/** A origem do próprio app: app://folio em produção, o servidor do Vite em desenvolvimento. */
function isAppUrl(url: string): boolean {
  try {
    const u = new URL(url)
    if (u.protocol === 'app:' && u.host === 'folio') return true
    return isDev && u.origin === new URL(process.env['ELECTRON_RENDERER_URL']!).origin
  } catch {
    return false
  }
}

/** Só links da web e de e-mail saem para o navegador do sistema; o resto é ignorado. */
function openOutside(url: string): void {
  if (/^https?:\/\//i.test(url) || /^mailto:/i.test(url)) void shell.openExternal(url)
}

// A única permissão que o app usa é copiar texto (dicionário e palavras salvas).
const ALLOWED_PERMISSIONS = new Set(['clipboard-sanitized-write'])

function hardenSessions(): void {
  const ses = session.defaultSession
  // Câmera, microfone, localização, notificações, MIDI, HID, USB, serial...: negados por padrão.
  ses.setPermissionRequestHandler((_wc, permission, callback, details) => {
    callback(ALLOWED_PERMISSIONS.has(permission) && isAppUrl(details.requestingUrl))
  })
  ses.setPermissionCheckHandler((_wc, permission, origin) => ALLOWED_PERMISSIONS.has(permission) && isAppUrl(origin))
  ses.setDevicePermissionHandler(() => false)
  // O app não baixa nada pelo renderer (a nuvem baixa no processo principal).
  ses.on('will-download', (e) => e.preventDefault())
}

/** Vale para toda página que o app criar: nada de webview, janela nova ou navegação para fora. */
app.on('web-contents-created', (_e, contents: WebContents) => {
  contents.on('will-attach-webview', (e) => e.preventDefault())
  // Links externos (dentro dos PDFs) abrem no navegador; o app nunca abre outra janela.
  contents.setWindowOpenHandler(({ url }) => {
    openOutside(url)
    return { action: 'deny' }
  })
  const stayInApp = (e: Electron.Event, url: string): void => {
    if (isAppUrl(url)) return
    e.preventDefault()
    openOutside(url)
  }
  contents.on('will-navigate', stayInApp)
  contents.on('will-redirect', stayInApp)
})

app.on('window-all-closed', () => {
  closing = true
  disposeSessions()
  disposeTelemetry()
  stopCloud()
  stopClubs()
  void finishSync().finally(() => {
    closeDb()
    app.quit()
  })
})
