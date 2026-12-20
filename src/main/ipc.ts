import { BrowserWindow, dialog, ipcMain, shell, app } from 'electron'
import * as lib from './services/library'
import * as reading from './services/reading'
import * as dict from './services/dictionary'
import * as vocab from './services/vocabulary'
import * as settings from './services/settings'
import { t } from './i18n'
import type { DocMetaUpdate, PageText, ReadingPosition, SaveWordInput, Settings, VocabStatus } from '@shared/types'

const str = (v: unknown, name = 'valor'): string => {
  if (typeof v !== 'string' || !v) throw new Error(`${name} inválido`)
  return v
}
const int = (v: unknown, name = 'número'): number => {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`${name} inválido`)
  return Math.floor(v)
}

function handle(channel: string, fn: (...args: any[]) => unknown): void {
  ipcMain.handle(channel, (_e, ...args) => fn(...args))
}

export function registerIpc(getWindow: () => BrowserWindow | null, onTheme: () => void): void {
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
    return lib.importPaths(list)
  })
  handle('library:importFolder', async () => {
    const r = await dialog.showOpenDialog(getWindow()!, {
      title: t('dialog.importFolder.title'),
      properties: ['openDirectory']
    })
    if (r.canceled || !r.filePaths[0]) return []
    return lib.importPaths(await lib.findPdfs(r.filePaths[0]))
  })
  handle('library:updateMeta', (id, meta: DocMetaUpdate) => lib.updateMeta(str(id), meta ?? {}))
  handle('library:markOpened', (id) => lib.markOpened(str(id)))
  handle('library:remove', async (id) => {
    const doc = lib.getDocument(str(id))
    if (!doc) return false
    const r = await dialog.showMessageBox(getWindow()!, {
      type: 'question',
      buttons: [t('dialog.remove.confirm'), t('dialog.cancel')],
      defaultId: 1,
      cancelId: 1,
      title: t('dialog.remove.title'),
      message: t('dialog.remove.message', { title: doc.title }),
      detail: t('dialog.remove.detail')
    })
    if (r.response !== 0) return false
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
  handle('dictionary:lookup', (word) => dict.lookup(str(word, 'palavra').slice(0, 64)))
  handle('dictionary:contexts', (word) => dict.contexts(str(word, 'palavra').slice(0, 64)))
  handle('dictionary:translate', (text) => dict.translateText(str(text, 'texto')))
  handle('dictionary:clearCache', () => dict.clearDictionaryCache())

  // Vocabulário
  handle('vocab:list', () => vocab.listVocab())
  handle('vocab:get', (term) => vocab.getVocab(str(term)))
  handle('vocab:save', (input: SaveWordInput) => vocab.saveWord(input))
  handle('vocab:setStatus', (id, status: VocabStatus) => vocab.setVocabStatus(str(id), status))
  handle('vocab:remove', (id) => vocab.removeVocab(str(id)))

  // Marcadores e trechos
  handle('bookmarks:list', (docId?: unknown) => reading.listBookmarks(typeof docId === 'string' ? docId : undefined))
  handle('bookmarks:toggle', (docId, page) => reading.toggleBookmark(str(docId), int(page)))
  handle('bookmarks:remove', (id) => reading.removeBookmark(str(id)))
  handle('highlights:list', () => reading.listHighlights())
  handle('highlights:add', (docId, page, text) => reading.addHighlight(str(docId), int(page), str(text)))
  handle('highlights:remove', (id) => reading.removeHighlight(str(id)))

  // Estatísticas
  handle('stats:addReading', (docId, seconds, pages) =>
    reading.addReading(str(docId), int(seconds), int(pages))
  )
  handle('stats:summary', () => reading.statsSummary())

  // Ajustes
  handle('settings:get', () => settings.getSettings())
  handle('settings:set', (patch: Partial<Settings>) => {
    const next = settings.setSettings(patch ?? {})
    if (patch?.theme) onTheme()
    return next
  })
  handle('settings:openDataFolder', () => shell.openPath(app.getPath('userData')))
}
