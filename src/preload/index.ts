import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { FolioApi } from '@shared/types'

const call =
  (channel: string) =>
  (...args: unknown[]): Promise<any> =>
    ipcRenderer.invoke(channel, ...args)

const api: FolioApi = {
  library: {
    list: call('library:list'),
    get: call('library:get'),
    importFiles: call('library:importFiles'),
    importFolder: call('library:importFolder'),
    updateMeta: call('library:updateMeta'),
    markOpened: call('library:markOpened'),
    remove: call('library:remove'),
    relocate: call('library:relocate'),
    readFile: call('library:readFile'),
    showInFolder: call('library:showInFolder'),
    getPathForFile: (file: File) => webUtils.getPathForFile(file)
  },
  progress: { save: call('progress:save') },
  index: { begin: call('index:begin'), addPages: call('index:addPages'), finish: call('index:finish') },
  dictionary: {
    lookup: call('dictionary:lookup'),
    contexts: call('dictionary:contexts'),
    translate: call('dictionary:translate'),
    clearCache: call('dictionary:clearCache')
  },
  vocab: {
    list: call('vocab:list'),
    get: call('vocab:get'),
    save: call('vocab:save'),
    setStatus: call('vocab:setStatus'),
    remove: call('vocab:remove')
  },
  bookmarks: { list: call('bookmarks:list'), toggle: call('bookmarks:toggle'), remove: call('bookmarks:remove') },
  highlights: { list: call('highlights:list'), add: call('highlights:add'), remove: call('highlights:remove') },
  stats: { addReading: call('stats:addReading'), summary: call('stats:summary') },
  settings: { get: call('settings:get'), set: call('settings:set'), openDataFolder: call('settings:openDataFolder') },
  onOpenDocument(cb) {
    const listener = (_e: unknown, id: string): void => cb(id)
    ipcRenderer.on('app:open-document', listener)
    return () => ipcRenderer.removeListener('app:open-document', listener)
  },
  onAppError(cb) {
    const listener = (): void => cb()
    ipcRenderer.on('app:error', listener)
    return () => ipcRenderer.removeListener('app:error', listener)
  }
}

contextBridge.exposeInMainWorld('folio', api)
