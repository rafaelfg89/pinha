import { app, shell, type BrowserWindow } from 'electron'
import { createWriteStream, existsSync } from 'node:fs'
import { mkdir, open, rename, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { ReadableStream as WebReadableStream } from 'node:stream/web'
import {
  downloadUrl,
  listCloudFiles,
  pendingUploads,
  removeCloudFile,
  uploadQueue,
  type CloudFile,
  type CloudProblem,
  type CloudTransport,
  type UploadCandidate
} from '@shared/cloudEngine'
import type { CloudMode, CloudNotice, CloudState } from '@shared/types'
import { t } from '../i18n'
import { accessToken, accountState, refreshAccount } from './account'
import { ApiError, PLANS_URL, putBytes, request } from './api'
import { hashFile, importPaths, keptOffCloud, listFileless, listUploadable, md5ById, setKeepOffCloud } from './library'
import { getRaw, setRaw } from './settings'

/**
 * A Pinha Cloud neste computador (regras em docs/CONTA-E-ASSINATURA.md; motor em @shared/cloudEngine).
 *
 * Com a assinatura ativa, todo livro com arquivo sobe sozinho, um por vez. Livro que chegou de outro
 * aparelho e está na nuvem aparece na estante e baixa quando a pessoa abre; o arquivo baixado fica na
 * pasta do Pinha Book (os importados continuam onde a pessoa os guardou). Este app só lê PDF: livro
 * de outro formato fica fora da estante daqui. Com a assinatura encerrada, a nuvem fica só para baixar.
 */

const TICK = 60_000
/** Nuvem cheia: tenta de novo de vez em quando (alguém pode ter aberto espaço em outro aparelho). */
const FULL_RETRY = 30 * 60_000
const FILES_KEY = 'cloud_files'
const SKIPPED_KEY = 'cloud_skipped'
const FULL_NOTICE_KEY = 'cloud_full_notice'

let getWindow: () => BrowserWindow | null = () => null
let files: CloudFile[] = []
let filesAccount: string | null = null
let uploading: { done: number; total: number } | null = null
const downloads = new Map<string, number>()
const inFlight = new Map<string, Promise<string>>()
let full = false
let lastFullTry = 0
let running: Promise<void> | null = null
let timer: ReturnType<typeof setInterval> | null = null
let lastRun = 0
let failures = 0
let closing = false

// ---------- Quem e como ----------

/** A conta que pode usar a nuvem agora (com os termos aceitos), ou null. */
function currentAccount(): string | null {
  const s = accountState()
  return s.account && s.termsAccepted ? s.account.id : null
}

function currentMode(): CloudMode {
  return currentAccount() ? (accountState().account?.cloud?.mode ?? 'none') : 'none'
}

async function freshToken(): Promise<string> {
  const token = await accessToken()
  if (!token) throw new ApiError(0, 'NETWORK')
  return token
}

const transport: CloudTransport = {
  call: async (method, path, body) => request(method, path, { token: await freshToken(), body, timeout: 30_000 }),
  async sendPart(uploadId, offset, length, book) {
    const handle = await open(book.ref, 'r')
    try {
      const bytes = Buffer.alloc(length)
      const { bytesRead } = await handle.read(bytes, 0, length, offset)
      // O arquivo mudou desde que o MD5 foi calculado: o servidor recusaria no fim de qualquer jeito.
      if (bytesRead !== length) throw new ApiError(422, 'UPLOAD_CHECKSUM_MISMATCH')
      return await putBytes<{ receivedBytes: number }>(`/v1/uploads/${uploadId}?offset=${offset}`, bytes, await freshToken())
    } finally {
      await handle.close()
    }
  }
}

// ---------- O que fica guardado entre aberturas ----------

function readJson<T>(key: string, fallback: T): T {
  try {
    return (JSON.parse(getRaw(key) || 'null') as T) ?? fallback
  } catch {
    return fallback
  }
}

/** A lista da nuvem da última conversa, para a estante não esvaziar sem internet. */
function loadFiles(accountId: string): void {
  if (filesAccount === accountId) return
  const cached = readJson<{ account: string; files: CloudFile[] } | null>(FILES_KEY, null)
  files = cached?.account === accountId ? cached.files : []
  filesAccount = accountId
  full = false
}

function saveFiles(): void {
  if (filesAccount) setRaw(FILES_KEY, JSON.stringify({ account: filesAccount, files }))
}

/** Livros que o servidor recusou pelo arquivo em si: não adianta tentar de novo. */
const skipped = (): Record<string, CloudProblem> => readJson<Record<string, CloudProblem>>(SKIPPED_KEY, {})

function skip(md5: string, problem: CloudProblem): void {
  setRaw(SKIPPED_KEY, JSON.stringify({ ...skipped(), [md5]: problem }))
}

/** A nuvem abriu espaço: o aviso de cheia pode aparecer de novo da próxima vez. */
function roomAgain(): void {
  full = false
  lastFullTry = 0
  setRaw(FULL_NOTICE_KEY, '')
}

// ---------- Estado para a tela ----------

export function cloudState(): CloudState {
  const mode = currentMode()
  if (mode === 'none') return { mode, remote: [], storedDocIds: [], keptOffDocIds: [], files: 0, uploading: null, downloads: {}, full: false }
  const byMd5 = new Map(files.map((f) => [f.md5, f]))
  return {
    mode,
    // Só PDF: é o que este app abre.
    remote: listFileless()
      .filter((r) => byMd5.get(r.md5)?.format === 'pdf')
      .map((r) => r.doc),
    storedDocIds: listUploadable()
      .filter((b) => byMd5.has(b.md5))
      .map((b) => b.id),
    keptOffDocIds: keptOffCloud(),
    files: files.length,
    uploading,
    downloads: Object.fromEntries(downloads),
    full
  }
}

function emit(): void {
  const win = getWindow()
  if (win && !win.isDestroyed()) win.webContents.send('cloud:changed', cloudState())
}

function notice(n: CloudNotice): void {
  const win = getWindow()
  if (win && !win.isDestroyed()) win.webContents.send('cloud:notice', n)
}

// ---------- Ciclo ----------

export function cloudNow(): Promise<void> {
  running ??= cycle().finally(() => (running = null))
  return running
}

async function cycle(): Promise<void> {
  const accountId = currentAccount()
  const mode = currentMode()
  if (!accountId || mode === 'none' || closing) return
  lastRun = Date.now()
  const active = (): boolean => !closing && currentAccount() === accountId && currentMode() === mode
  try {
    loadFiles(accountId)
    if (!accountState().account?.cloud?.usage) await refreshAccount()
    files = await listCloudFiles(transport)
    if (!active()) return
    saveFiles()
    emit()
    if (mode === 'full') await uploadAll(active)
    failures = 0
  } catch (err) {
    failures++
    if (!(err instanceof ApiError)) console.error('[nuvem] falhou', err)
    else if (err.status !== 0) console.error(`[nuvem] recusada: ${err.status} ${err.code}`)
  } finally {
    uploading = null
    if (active()) emit()
  }
}

async function uploadAll(active: () => boolean): Promise<void> {
  if (full && Date.now() - lastFullTry < FULL_RETRY) return
  const local: UploadCandidate[] = listUploadable()
    .filter((b) => existsSync(b.filePath))
    .map((b) => ({ md5: b.md5, sizeBytes: b.size, format: 'pdf', title: b.title, ref: b.filePath }))
  const queue = pendingUploads(local, new Set(files.map((f) => f.md5)), skipped())
  if (!queue.length) return
  lastFullTry = Date.now()
  const progress = { done: 0, total: queue.length }
  uploading = progress
  emit()
  let stored = 0
  const result = await uploadQueue(transport, queue, {
    keepGoing: active,
    onStored(_book, file) {
      files = [...files.filter((f) => f.md5 !== file.md5), file]
      saveFiles()
      progress.done++
      stored++
      if (full) roomAgain()
      emit()
    },
    onSkipped(book, problem) {
      skip(book.md5, problem)
      progress.done++
      if (problem === 'protected') notice({ kind: 'protected', title: book.title })
      emit()
    }
  })
  if (result === 'full') {
    full = true
    if (!getRaw(FULL_NOTICE_KEY)) {
      setRaw(FULL_NOTICE_KEY, '1')
      notice({ kind: 'full' })
    }
  }
  if (result === 'retry') failures++
  // Subiu algo (o uso mudou) ou a assinatura mudou no meio: confere a conta.
  if (stored || result === 'stopped') await refreshAccount()
}

// ---------- Baixar e tirar ----------

const booksDir = (): string => join(app.getPath('userData'), 'livros')

/** Baixa um livro da nuvem para a pasta do Pinha Book e o põe na estante. Devolve o id para abrir. */
export function downloadBook(docId: string): Promise<string> {
  let job = inFlight.get(docId)
  if (!job) {
    job = download(docId).finally(() => {
      inFlight.delete(docId)
      downloads.delete(docId)
      emit()
    })
    inFlight.set(docId, job)
  }
  return job
}

async function download(docId: string): Promise<string> {
  const twin = listFileless().find((r) => r.doc.id === docId)
  if (!twin || currentMode() === 'none') throw new Error(t('cloud.error.download'))
  const dest = join(booksDir(), `${twin.md5}.pdf`)
  if (!existsSync(dest)) {
    downloads.set(docId, 0)
    emit()
    const part = `${dest}.part`
    try {
      await mkdir(booksDir(), { recursive: true })
      // O pedaço guardado não bate com a nuvem (arquivo trocado, disco com problema): recomeça do zero, uma vez.
      if (!(await fetchInto(docId, twin.md5, part))) {
        await rm(part, { force: true })
        if (!(await fetchInto(docId, twin.md5, part))) {
          await rm(part, { force: true })
          throw new Error('arquivo diferente do da nuvem')
        }
      }
      await rename(part, dest)
    } catch (err) {
      // O que já chegou fica em `.part`: a próxima tentativa continua dali, sem baixar de novo.
      if (!(err instanceof ApiError && err.status === 0)) console.error('[nuvem] download falhou', err instanceof ApiError ? `${err.status} ${err.code}` : err)
      throw new Error(t('cloud.error.download'))
    }
  }
  // O livro sem arquivo ganha o arquivo e segue de onde estava (library.importPaths).
  const [doc] = await importPaths([dest])
  if (!doc) throw new Error(t('cloud.error.download'))
  return doc.id
}

const sizeOf = (path: string): Promise<number> => stat(path).then((s) => s.size, () => 0)

/**
 * Baixa o livro para `part`, continuando do tamanho que ele já tem (`Range: bytes=N-`), com um link
 * assinado novo a cada tentativa. Devolve se o arquivo completo bate com o MD5 da nuvem.
 */
async function fetchInto(docId: string, md5: string, part: string): Promise<boolean> {
  const link = await downloadUrl(transport, md5)
  const total = link.sizeBytes > 0 ? link.sizeBytes : 0
  let offset = await sizeOf(part)
  if (total && offset > total) {
    await rm(part, { force: true })
    offset = 0
  }
  if (!total || offset < total) {
    const get = (from: number): Promise<Response> =>
      fetch(link.url, { headers: from ? { range: `bytes=${from}-` } : {}, signal: AbortSignal.timeout(60 * 60_000) })
    let res = await get(offset)
    if (res.status === 416) {
      // A nuvem não tem esse trecho: o pedaço guardado não é deste arquivo.
      await res.body?.cancel()
      await rm(part, { force: true })
      offset = 0
      res = await get(0)
    }
    if (!res.ok || !res.body) throw new Error(`download ${res.status}`)
    if (res.status === 206) {
      // Continua só se o trecho começa exatamente onde o pedaço guardado termina.
      const start = /^bytes (\d+)-/.exec(res.headers.get('content-range') ?? '')
      if (!start || Number(start[1]) !== offset) {
        await res.body.cancel()
        return false
      }
    } else offset = 0 // 200: o servidor mandou o arquivo inteiro, que substitui o pedaço
    const size = total || offset + Number(res.headers.get('content-length')) || 0
    let received = offset
    let shown = size ? received / size : 0
    downloads.set(docId, shown)
    emit()
    const meter = new Transform({
      transform(chunk: Buffer, _enc, done) {
        received += chunk.length
        const ratio = size ? Math.min(1, received / size) : 0
        // Avisa a tela a cada 2%, não a cada pedaço.
        if (ratio - shown >= 0.02) {
          shown = ratio
          downloads.set(docId, ratio)
          emit()
        }
        done(null, chunk)
      }
    })
    await pipeline(Readable.fromWeb(res.body as WebReadableStream), meter, createWriteStream(part, { flags: offset ? 'a' : 'w' }))
  }
  return (await hashFile(part)).md5 === md5
}

/** Baixa, um por vez, todos os livros da nuvem que ainda não estão aqui. */
export async function downloadAll(): Promise<void> {
  for (const doc of cloudState().remote) {
    if (closing || currentMode() === 'none') return
    await downloadBook(doc.id).catch(() => {})
  }
}

/** Tira da nuvem. Nos aparelhos onde já foi baixado, o livro continua. */
export async function removeFromCloud(docId: string): Promise<void> {
  const md5 = md5ById().get(docId)
  if (!md5) return
  try {
    await removeCloudFile(transport, md5)
  } catch (err) {
    if (!(err instanceof ApiError && err.code === 'CLOUD_FILE_NOT_FOUND')) throw new Error(t('cloud.error.remove'))
  }
  files = files.filter((f) => f.md5 !== md5)
  saveFiles()
  // O livro tirado de propósito não volta a subir sozinho, em nenhum aparelho (a marca vai pelo sync).
  setKeepOffCloud(md5, true)
  roomAgain()
  emit()
  void refreshAccount()
}

/** Devolve à nuvem um livro que a pessoa tinha tirado: ele sobe na próxima volta. */
export function keepInCloud(docId: string): void {
  const md5 = md5ById().get(docId)
  if (!md5) return
  setKeepOffCloud(md5, false)
  emit()
  void cloudNow()
}

export async function openPlans(): Promise<void> {
  if (/^https:\/\//.test(PLANS_URL) || !app.isPackaged) await shell.openExternal(PLANS_URL)
}

// ---------- Vida do app ----------

function tick(): void {
  if (running || currentMode() === 'none') return
  const waited = Date.now() - lastRun
  // Sem internet ou com o servidor fora, espera cada vez mais, até meia hora.
  if (failures && waited < Math.min(30 * 60_000, TICK * 2 ** failures)) return
  void cloudNow()
}

/** A conta entrou, saiu ou mudou de plano. */
export function cloudAccountChanged(): void {
  const id = currentAccount()
  if (id) loadFiles(id)
  else {
    files = []
    filesAccount = null
    full = false
  }
  emit()
  if (currentMode() !== 'none') void cloudNow()
}

export function initCloud(window: () => BrowserWindow | null): void {
  getWindow = window
  timer = setInterval(tick, TICK)
  app.on('browser-window-focus', () => {
    if (Date.now() - lastRun > 30_000) void cloudNow()
  })
  cloudAccountChanged()
}

/** Ao fechar: o envio em andamento para entre uma parte e outra e continua na próxima abertura. */
export function stopCloud(): void {
  closing = true
  if (timer) clearInterval(timer)
  timer = null
}
