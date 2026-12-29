import { BrowserWindow, clipboard, dialog, ipcMain, shell, app, type IpcMainInvokeEvent } from 'electron'
import * as lib from './services/library'
import * as reading from './services/reading'
import * as dict from './services/dictionary'
import * as vocab from './services/vocabulary'
import * as settings from './services/settings'
import * as paper from './services/paper'
import * as session from './services/session'
import * as account from './services/account'
import * as telemetry from './services/telemetry'
import * as sync from './services/sync'
import * as cloud from './services/cloud'
import * as lookup from './services/bookLookup'
import * as clubs from './services/clubs'
import { safeExternalUrl, safeRoomUrl } from '@shared/clubs'
import { readFile, stat, writeFile } from 'node:fs/promises'
import { extname, join } from 'node:path'
import { t } from './i18n'
import type {
  BookNote,
  DocMetaUpdate,
  FinishSessionInput,
  NewHighlight,
  NewPaperBook,
  PageText,
  PaperBookPatch,
  PaperStatus,
  ReadingPosition,
  SaveWordInput,
  Settings,
  SignInProvider,
  VocabStatus
} from '@shared/types'
import { highlightColor } from '@shared/types'
import type { TimerPlan } from '@shared/timer'

const str = (v: unknown, name = 'valor'): string => {
  if (typeof v !== 'string' || !v) throw new Error(`${name} inválido`)
  return v
}
const int = (v: unknown, name = 'número'): number => {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`${name} inválido`)
  return Math.floor(v)
}

/** Só a página do próprio app conversa com o processo principal (nunca um quadro de fora). */
function fromApp(e: IpcMainInvokeEvent): boolean {
  const url = e.senderFrame?.url ?? ''
  if (url.startsWith('app://folio/')) return true
  const dev = process.env['ELECTRON_RENDERER_URL']
  return !app.isPackaged && !!dev && url.startsWith(dev)
}

function handle(channel: string, fn: (...args: any[]) => unknown): void {
  ipcMain.handle(channel, (e, ...args) => {
    if (!fromApp(e)) throw new Error('origem não permitida')
    return fn(...args)
  })
}

function progressBucket(p: number): string {
  if (p <= 0) return '0'
  if (p >= 100) return '100'
  return p <= 25 ? '1-25' : p <= 50 ? '26-50' : p <= 75 ? '51-75' : '76-99'
}

export function registerIpc(getWindow: () => BrowserWindow | null, onTheme: () => void): void {
  // Livro novo na estante: com a Pinha Cloud, ele já começa a subir.
  const afterImport = <T>(docs: T): T => {
    void cloud.cloudNow()
    return docs
  }

  // Biblioteca
  handle('library:list', () => lib.listDocuments())
  handle('library:get', (id) => lib.getDocument(str(id, 'id')))
  handle('library:importFiles', async (paths?: unknown) => {
    let list: string[] = Array.isArray(paths) ? paths.filter((p): p is string => typeof p === 'string') : []
    if (!list.length) {
      const win = getWindow()
      const r = await dialog.showOpenDialog(win!, {
        title: t('dialog.openPdf.title'),
        properties: ['openFile', 'multiSelections'],
        filters: [{ name: t('dialog.openPdf.filter'), extensions: ['pdf'] }]
      })
      if (r.canceled) return []
      list = r.filePaths
    }
    return afterImport(await lib.importPaths(list))
  })
  handle('library:importFolder', async () => {
    const r = await dialog.showOpenDialog(getWindow()!, {
      title: t('dialog.importFolder.title'),
      properties: ['openDirectory']
    })
    if (r.canceled || !r.filePaths[0]) return []
    return afterImport(await lib.importPaths(await lib.findPdfs(r.filePaths[0])))
  })
  handle('library:updateMeta', (id, meta: DocMetaUpdate) => lib.updateMeta(str(id), meta ?? {}))
  handle('library:markOpened', (id) => {
    const doc = lib.getDocument(str(id))
    lib.markOpened(id)
    if (!doc) return
    const progress = doc.position && doc.pageCount ? Math.round((doc.position.page / doc.pageCount) * 100) : 0
    telemetry.track('book_opened', { format: 'pdf', source: 'library', resumed: !!doc.position, progress_bucket: progressBucket(progress) })
  })
  // A confirmação é um aviso do próprio app (renderer); aqui só tira da biblioteca.
  handle('library:remove', (id) => {
    const doc = lib.getDocument(str(id))
    if (!doc) return false
    lib.removeDocument(doc.id)
    return true
  })
  handle('library:relocate', async (id) => {
    const r = await dialog.showOpenDialog(getWindow()!, {
      title: t('dialog.relocate.title'),
      properties: ['openFile'],
      filters: [{ name: t('dialog.openPdf.filter'), extensions: ['pdf'] }]
    })
    if (r.canceled || !r.filePaths[0]) return null
    return lib.relocateDocument(str(id), r.filePaths[0])
  })
  handle('library:readFile', (id) => lib.readDocumentFile(str(id)))
  handle('library:showInFolder', (id) => {
    const doc = lib.getDocument(str(id))
    if (doc) shell.showItemInFolder(doc.filePath)
  })

  // Progresso e índice
  handle('progress:save', (id, pos: Omit<ReadingPosition, 'maxPage' | 'updatedAt'>) =>
    reading.savePosition(str(id), {
      page: int(pos?.page, 'página'),
      top: typeof pos.top === 'number' ? pos.top : null,
      left: typeof pos.left === 'number' ? pos.left : null,
      scale: typeof pos.scale === 'string' ? pos.scale.slice(0, 16) : null
    })
  )
  handle('index:begin', (id) => reading.indexBegin(str(id)))
  handle('index:addPages', (id, pages: PageText[]) =>
    reading.indexAddPages(str(id), Array.isArray(pages) ? pages.slice(0, 200) : [])
  )
  handle('index:finish', (id) => reading.indexFinish(str(id)))

  // Dicionário
  handle('dictionary:lookup', async (word) => {
    dict.dismissWordCue()
    const entry = await dict.lookup(str(word, 'palavra').slice(0, 64))
    // Só o fato de consultar; a palavra não vai junto.
    telemetry.track('word_looked_up', {
      kind: 'word',
      result: entry.status === 'ok' ? 'found' : entry.status === 'offline' ? 'error' : 'not_found',
      from_cache: entry.fromCache
    })
    return entry
  })
  handle('dictionary:contexts', (word) => dict.contexts(str(word, 'palavra').slice(0, 64)))
  handle('dictionary:translate', (text) => dict.translateText(str(text, 'texto')))
  handle('dictionary:claimWordCue', () => dict.claimWordCue())
  handle('dictionary:clearCache', () => dict.clearDictionaryCache())

  // Vocabulário
  handle('vocab:list', () => vocab.listVocab())
  handle('vocab:get', (term) => vocab.getVocab(str(term)))
  handle('vocab:save', (input: SaveWordInput) => {
    const saved = vocab.saveWord(input)
    telemetry.track('word_saved', { kind: /\s/.test(saved.term) ? 'phrase' : 'word' })
    return saved
  })
  handle('vocab:setStatus', (id, status: VocabStatus) => vocab.setVocabStatus(str(id), status))
  handle('vocab:remove', (id) => vocab.removeVocab(str(id)))

  // Marcadores e trechos
  handle('bookmarks:list', (docId?: unknown) => reading.listBookmarks(typeof docId === 'string' ? docId : undefined))
  handle('bookmarks:toggle', (docId, page) => reading.toggleBookmark(str(docId), int(page)))
  handle('bookmarks:remove', (id) => reading.removeBookmark(str(id)))
  handle('highlights:list', () => reading.listHighlights())
  handle('highlights:add', (input) => {
    const h = input as NewHighlight
    return reading.addHighlight({
      documentId: str(h?.documentId),
      page: int(h.page),
      text: str(h.text),
      locator: typeof h.locator === 'string' ? h.locator.slice(0, 100) : null,
      color: highlightColor(h.color)
    })
  })
  handle('highlights:setColor', (id, color) => reading.setHighlightColor(str(id), highlightColor(color)))
  handle('highlights:remove', (id) => reading.removeHighlight(str(id)))

  // Estatísticas
  handle('stats:addReading', (docId, seconds, pages) =>
    reading.addReading(str(docId), int(seconds), int(pages))
  )
  handle('stats:summary', () => reading.statsSummary())

  // Ajustes
  handle('settings:get', () => settings.getSettings())
  handle('settings:set', (patch: Partial<Settings>) => {
    const before = settings.getSettings()
    const next = settings.setSettings(patch ?? {})
    if (patch?.theme) onTheme()
    telemetry.sharingChanged(before, next)
    sync.settingsChanged(before, next)
    return next
  })
  handle('settings:openDataFolder', () => shell.openPath(app.getPath('userData')))

  // Leitura no papel
  const page = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
  handle('paper:list', () => paper.listPaperBooks())
  handle('paper:get', (id) => paper.getPaperBook(str(id)))
  handle('paper:add', (input: NewPaperBook) => paper.addPaperBook(input ?? ({} as NewPaperBook)))
  handle('paper:update', (id, patch: PaperBookPatch) => paper.updatePaperBook(str(id), patch ?? {}))
  handle('paper:setStatus', (id, status: PaperStatus) => paper.setPaperStatus(str(id), status))
  handle('paper:remove', (id) => paper.hidePaperBook(str(id)))
  handle('paper:restore', (id) => paper.restorePaperBook(str(id)))
  // Foto da capa: o seletor do Windows continua nativo; a imagem volta inteira e o renderer reduz.
  handle('paper:pickImage', async () => {
    const r = await dialog.showOpenDialog(getWindow()!, {
      title: t('paper.photo.pickTitle'),
      properties: ['openFile'],
      filters: [{ name: t('paper.photo.filter'), extensions: ['jpg', 'jpeg', 'png', 'webp'] }]
    })
    const file = r.filePaths[0]
    if (r.canceled || !file) return null
    if ((await stat(file)).size > 40 * 1024 * 1024) throw new Error(t('paper.photo.tooLarge'))
    const ext = extname(file).toLowerCase()
    const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg'
    return `data:${mime};base64,${(await readFile(file)).toString('base64')}`
  })
  handle('paper:sessions', (id, limit) => paper.listSessions(str(id), typeof limit === 'number' ? limit : 20))
  handle('paper:pagesPerHour', (id) => paper.pagesPerHour(str(id)))
  handle('paper:notes', (id) => paper.listNotes(str(id)))
  handle('paper:addNote', (id, text, p) => paper.addNote(str(id), String(text ?? ''), page(p)))
  handle('paper:updateNote', (id, text, p) => paper.updateNote(str(id), String(text ?? ''), page(p)))
  handle('paper:removeNote', (id) => paper.removeNote(str(id)))
  handle('paper:restoreNote', (note: BookNote) => paper.restoreNote(note))
  handle('paper:finished', (year) => paper.listFinished(int(year)))
  handle('paper:finishedSeconds', (ids) => paper.finishedSeconds(Array.isArray(ids) ? ids : []))
  handle('paper:readSecondsToday', () => paper.readSecondsToday())

  // Busca do livro de papel no Open Library
  handle('lookup:search', (query) => lookup.searchLookup(String(query ?? '').slice(0, 120)))
  handle('lookup:cancel', () => lookup.cancelLookup())
  handle('lookup:pages', (id) => lookup.lookupPages(str(id)))
  handle('lookup:cover', (id, size) => lookup.lookupCover(str(id), size === 'L' ? 'L' : 'M'))

  // Sessão com cronômetro
  handle('session:get', () => session.getSession())
  handle('session:start', (id, plan: TimerPlan, sound) => session.startSession(str(id), plan, !!sound))
  handle('session:pause', () => session.pauseSession())
  handle('session:resume', () => session.resumeSession())
  handle('session:skipRest', () => session.skipRest())
  handle('session:setSound', (on) => session.setSessionSound(!!on))
  handle('session:stop', () => session.stopSession())
  handle('session:finish', (input: FinishSessionInput) => {
    const done = session.finishSession(input ?? { endPage: null, note: '', finishedBook: false })
    if (done) telemetry.track('reading_session_ended', { format: 'paper', minutes: done.readSeconds / 60, pages_read: done.pages })
  })
  handle('session:discard', () => session.discardSession())

  // Conta e dados compartilhados
  const termsAccepted = (): void => {
    telemetry.onTermsAccepted()
    void sync.syncNow()
  }
  let entered: { method: SignInProvider; newAccount: boolean } | null = null
  const trackEntry = (): void => {
    if (!entered || !account.accountState().termsAccepted) return
    telemetry.track(entered.newAccount ? 'signup_completed' : 'login_completed', { method: entered.method })
    entered = null
    termsAccepted()
  }
  handle('account:get', () => account.accountState())
  handle('account:signIn', async (provider) => {
    if (provider !== 'google' && provider !== 'apple') throw new Error('provedor inválido')
    const result = await account.signIn(provider)
    if (result.ok) {
      entered = { method: provider, newAccount: result.newAccount }
      trackEntry()
      const win = getWindow()
      if (win?.isMinimized()) win.restore()
      win?.focus()
    }
    return result
  })
  handle('account:cancelSignIn', () => account.cancelSignIn())
  handle('account:acceptTerms', () => {
    const state = account.acceptTerms()
    // Aceite pedido de novo (termos novos) sem uma entrada nesta abertura do app.
    if (entered) trackEntry()
    else termsAccepted()
    return state
  })
  handle('account:declineTerms', () => account.declineTerms())
  handle('account:signOut', () => account.signOut())
  handle('account:remove', () => account.deleteAccount())
  handle('account:exportData', async () => {
    const data = await account.exportAccountData()
    const r = await dialog.showSaveDialog(getWindow()!, {
      title: t('privacy.export.saveTitle'),
      defaultPath: join(app.getPath('documents'), t('privacy.export.fileName')),
      filters: [{ name: 'JSON', extensions: ['json'] }]
    })
    if (r.canceled || !r.filePath) return false
    await writeFile(r.filePath, data, 'utf8')
    return true
  })
  // Clubes de leitura
  handle('clubs:call', (method, path, body) => clubs.clubCall(method, path, body))
  handle('clubs:cover', (url) => clubs.clubCover(url))
  handle('clubs:reminders', (id) => clubs.getReminders(id))
  handle('clubs:setReminders', (meeting, choice) => clubs.setReminders(meeting, choice))
  handle('clubs:takePending', () => clubs.takePendingTarget())
  // A sala do encontro e os links de compra abrem no navegador; só endereços da web.
  handle('clubs:openExternal', (url, kind) => {
    const safe = typeof url === 'string' ? (kind === 'room' ? safeRoomUrl(url) : safeExternalUrl(url)) : null
    if (safe) return shell.openExternal(safe)
  })
  handle('clubs:copy', (text) => clipboard.writeText(String(text ?? '').slice(0, 2000)))
  // Pinha Cloud
  handle('cloud:get', () => cloud.cloudState())
  handle('cloud:download', (id) => cloud.downloadBook(str(id, 'id')))
  handle('cloud:downloadAll', () => cloud.downloadAll())
  handle('cloud:remove', (id) => cloud.removeFromCloud(str(id, 'id')))
  handle('cloud:keep', (id) => cloud.keepInCloud(str(id, 'id')))
  handle('cloud:openPlans', () => cloud.openPlans())
  handle('sharing:screenViewed', (screen) => telemetry.track('screen_viewed', { screen }))
  handle('sharing:forget', () => telemetry.forgetSentData())
  handle('app:version', () => app.getVersion())
}
