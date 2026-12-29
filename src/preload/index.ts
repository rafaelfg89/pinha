import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { SyncCollection } from '@shared/syncEngine'
import type { ClubTarget } from '@shared/clubs'
import type { AccountState, ActiveSession, CloudNotice, CloudState, FolioApi, SessionBoundaryEvent } from '@shared/types'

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
    clearCache: call('dictionary:clearCache'),
    claimWordCue: call('dictionary:claimWordCue')
  },
  vocab: {
    list: call('vocab:list'),
    get: call('vocab:get'),
    save: call('vocab:save'),
    setStatus: call('vocab:setStatus'),
    remove: call('vocab:remove')
  },
  bookmarks: { list: call('bookmarks:list'), toggle: call('bookmarks:toggle'), remove: call('bookmarks:remove') },
  highlights: { list: call('highlights:list'), add: call('highlights:add'), setColor: call('highlights:setColor'), remove: call('highlights:remove') },
  stats: { addReading: call('stats:addReading'), summary: call('stats:summary') },
  paper: {
    list: call('paper:list'),
    get: call('paper:get'),
    add: call('paper:add'),
    update: call('paper:update'),
    setStatus: call('paper:setStatus'),
    remove: call('paper:remove'),
    restore: call('paper:restore'),
    pickImage: call('paper:pickImage'),
    sessions: call('paper:sessions'),
    pagesPerHour: call('paper:pagesPerHour'),
    notes: call('paper:notes'),
    addNote: call('paper:addNote'),
    updateNote: call('paper:updateNote'),
    removeNote: call('paper:removeNote'),
    restoreNote: call('paper:restoreNote'),
    finished: call('paper:finished'),
    finishedSeconds: call('paper:finishedSeconds'),
    readSecondsToday: call('paper:readSecondsToday')
  },
  bookLookup: {
    search: call('lookup:search'),
    cancel: call('lookup:cancel'),
    pages: call('lookup:pages'),
    cover: call('lookup:cover')
  },
  session: {
    get: call('session:get'),
    start: call('session:start'),
    pause: call('session:pause'),
    resume: call('session:resume'),
    skipRest: call('session:skipRest'),
    setSound: call('session:setSound'),
    stop: call('session:stop'),
    finish: call('session:finish'),
    discard: call('session:discard')
  },
  settings: { get: call('settings:get'), set: call('settings:set'), openDataFolder: call('settings:openDataFolder') },
  clubs: {
    call: call('clubs:call'),
    cover: call('clubs:cover'),
    reminders: call('clubs:reminders'),
    setReminders: call('clubs:setReminders'),
    takePending: call('clubs:takePending'),
    openExternal: call('clubs:openExternal'),
    copy: call('clubs:copy')
  },
  cloud: {
    get: call('cloud:get'),
    download: call('cloud:download'),
    downloadAll: call('cloud:downloadAll'),
    remove: call('cloud:remove'),
    keep: call('cloud:keep'),
    openPlans: call('cloud:openPlans')
  },
  account: {
    get: call('account:get'),
    signIn: call('account:signIn'),
    cancelSignIn: call('account:cancelSignIn'),
    acceptTerms: call('account:acceptTerms'),
    declineTerms: call('account:declineTerms'),
    signOut: call('account:signOut'),
    remove: call('account:remove'),
    exportData: call('account:exportData')
  },
  sharing: { screenViewed: call('sharing:screenViewed'), forget: call('sharing:forget') },
  appVersion: call('app:version'),
  onAccountChange(cb) {
    const listener = (_e: unknown, s: AccountState): void => cb(s)
    ipcRenderer.on('account:changed', listener)
    return () => ipcRenderer.removeListener('account:changed', listener)
  },
  onSync(cb) {
    const listener = (_e: unknown, changed: SyncCollection[]): void => cb(changed)
    ipcRenderer.on('sync:changed', listener)
    return () => ipcRenderer.removeListener('sync:changed', listener)
  },
  onCloudChange(cb) {
    const listener = (_e: unknown, state: CloudState): void => cb(state)
    ipcRenderer.on('cloud:changed', listener)
    return () => ipcRenderer.removeListener('cloud:changed', listener)
  },
  onCloudNotice(cb) {
    const listener = (_e: unknown, notice: CloudNotice): void => cb(notice)
    ipcRenderer.on('cloud:notice', listener)
    return () => ipcRenderer.removeListener('cloud:notice', listener)
  },
  onOpenDocument(cb) {
    const listener = (_e: unknown, id: string): void => cb(id)
    ipcRenderer.on('app:open-document', listener)
    return () => ipcRenderer.removeListener('app:open-document', listener)
  },
  onSessionChange(cb) {
    const listener = (_e: unknown, s: ActiveSession | null): void => cb(s)
    ipcRenderer.on('session:changed', listener)
    return () => ipcRenderer.removeListener('session:changed', listener)
  },
  onSessionBoundary(cb) {
    const listener = (_e: unknown, ev: SessionBoundaryEvent): void => cb(ev)
    ipcRenderer.on('session:boundary', listener)
    return () => ipcRenderer.removeListener('session:boundary', listener)
  },
  onSessionOpen(cb) {
    const listener = (_e: unknown, bookId: string): void => cb(bookId)
    ipcRenderer.on('session:open', listener)
    return () => ipcRenderer.removeListener('session:open', listener)
  },
  onClubOpen(cb) {
    const listener = (_e: unknown, target: ClubTarget): void => cb(target)
    ipcRenderer.on('clubs:open', listener)
    return () => ipcRenderer.removeListener('clubs:open', listener)
  },
  onClubsChanged(cb) {
    const listener = (): void => cb()
    ipcRenderer.on('clubs:changed', listener)
    return () => ipcRenderer.removeListener('clubs:changed', listener)
  },
  onAppError(cb) {
    const listener = (): void => cb()
    ipcRenderer.on('app:error', listener)
    return () => ipcRenderer.removeListener('app:error', listener)
  }
}

contextBridge.exposeInMainWorld('folio', api)
