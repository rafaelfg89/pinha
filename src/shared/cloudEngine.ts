/**
 * Motor da Pinha Cloud nos apps: quais livros sobem, como cada um sobe e o que fazer quando o
 * servidor recusa (contrato em api/README.md › Livros na nuvem).
 *
 * Este arquivo é IGUAL em src/shared/cloudEngine.ts e mobile/src/data/cloudEngine.ts: mudou um,
 * copie para o outro. Cada app só ensina a falar com a API e a ler os bytes do livro (`CloudTransport`).
 *
 * Regras de produto (docs/CONTA-E-ASSINATURA.md): com a assinatura, todo livro sobe sozinho, um por
 * vez; quem tem a nuvem só para baixar não envia nada. Livro que o servidor recusa por ser dele
 * (proteção, tamanho, arquivo que não confere) não é tentado de novo; nuvem cheia para a fila toda.
 */

export type CloudMode = 'full' | 'read_only' | 'none'

export type CloudFile = { md5: string; sizeBytes: number; format: string; createdAt: string }

export type CloudUsage = { usedBytes: number; files: number; quotaBytes: number }

/** Um livro deste aparelho que pode subir. `ref` é do app: o caminho ou o endereço do arquivo. */
export type UploadCandidate = { md5: string; sizeBytes: number; format: string; title: string; ref: string }

/** Por que um livro ficou fora da nuvem para sempre (até a pessoa trocar o arquivo). */
export type CloudProblem = 'protected' | 'too_large' | 'unreadable'

export type UploadOutcome =
  | { kind: 'stored'; file: CloudFile }
  | { kind: 'skipped'; problem: CloudProblem }
  /** A nuvem está cheia: nenhum outro livro sobe até alguém abrir espaço. */
  | { kind: 'full' }
  /** A assinatura acabou ou ficou só para baixar no meio do caminho. */
  | { kind: 'stopped' }
  /** Sem internet, servidor ocupado ou o app pediu para parar: tenta na próxima volta. */
  | { kind: 'retry' }

/** O erro que os clientes dos apps lançam: `status` 0 é falta de rede. */
export type TransportError = { status: number; code: string; meta?: Record<string, unknown> }

export type CloudTransport = {
  /** JSON com a sessão da conta; devolve o `data` da resposta. */
  call<T>(method: 'GET' | 'POST' | 'DELETE', path: string, body?: unknown): Promise<T>
  /** `PUT /v1/uploads/:id?offset=N` com `length` bytes do livro a partir de `offset`. */
  sendPart(uploadId: string, offset: number, length: number, book: UploadCandidate): Promise<{ receivedBytes: number }>
}

type UploadView = { id: string; sizeBytes: number; receivedBytes: number; chunkMaxBytes: number }
type StartUpload = { status: 'exists'; file: CloudFile } | { status: 'upload'; upload: UploadView }

const MD5 = /^[a-f0-9]{32}$/
export const isMd5 = (value: string | null | undefined): value is string => !!value && MD5.test(value)

const asError = (e: unknown): TransportError =>
  e && typeof e === 'object' && 'status' in e && 'code' in e ? (e as TransportError) : { status: 0, code: 'UNKNOWN' }

/** O que fazer com cada recusa do servidor. `null`: o envio pode continuar (tratado em `uploadBook`). */
export function classify(error: TransportError): UploadOutcome | null {
  switch (error.code) {
    case 'CLOUD_REQUIRED':
    case 'CLOUD_READ_ONLY':
      return { kind: 'stopped' }
    case 'CLOUD_QUOTA_EXCEEDED':
      return { kind: 'full' }
    case 'BOOK_TOO_LARGE':
      return { kind: 'skipped', problem: 'too_large' }
    case 'BOOK_DRM_PROTECTED':
      return { kind: 'skipped', problem: 'protected' }
    case 'BOOK_FORMAT_MISMATCH':
    case 'BOOK_INVALID':
    case 'UPLOAD_CHECKSUM_MISMATCH':
    case 'UPLOAD_OVERFLOW':
      return { kind: 'skipped', problem: 'unreadable' }
    case 'UPLOAD_OFFSET_MISMATCH':
    case 'UPLOAD_NOT_FOUND':
      return null
    default:
      return { kind: 'retry' }
  }
}

/**
 * Sobe um livro. Retoma de onde o servidor parou (ele devolve o mesmo envio aberto para o mesmo
 * MD5), acerta o passo quando uma parte chega fora de ordem e recomeça uma vez se o envio expirou.
 * `keepGoing` é consultado entre as partes: o app para quando a conta muda ou o Wi-Fi cai.
 */
export async function uploadBook(t: CloudTransport, book: UploadCandidate, keepGoing: () => boolean = () => true): Promise<UploadOutcome> {
  if (!isMd5(book.md5) || book.sizeBytes <= 0) return { kind: 'skipped', problem: 'unreadable' }
  let restarted = false
  for (;;) {
    let start: StartUpload
    try {
      start = await t.call<StartUpload>('POST', '/v1/uploads', { md5: book.md5, sizeBytes: book.sizeBytes, format: book.format })
    } catch (e) {
      return classify(asError(e)) ?? { kind: 'retry' }
    }
    if (start.status === 'exists') return { kind: 'stored', file: start.file }

    const upload = start.upload
    let received = upload.receivedBytes
    let expired = false
    while (received < book.sizeBytes) {
      if (!keepGoing()) return { kind: 'retry' }
      const length = Math.min(upload.chunkMaxBytes, book.sizeBytes - received)
      try {
        received = (await t.sendPart(upload.id, received, length, book)).receivedBytes
      } catch (e) {
        const error = asError(e)
        if (error.code === 'UPLOAD_OFFSET_MISMATCH' && typeof error.meta?.receivedBytes === 'number') {
          received = error.meta.receivedBytes
          continue
        }
        if (error.code === 'UPLOAD_NOT_FOUND') {
          expired = true
          break
        }
        return classify(error) ?? { kind: 'retry' }
      }
    }
    if (expired) {
      if (restarted) return { kind: 'retry' }
      restarted = true
      continue
    }

    try {
      return { kind: 'stored', file: await t.call<CloudFile>('POST', `/v1/uploads/${upload.id}/complete`) }
    } catch (e) {
      const error = asError(e)
      if (error.code === 'UPLOAD_NOT_FOUND' && !restarted) {
        restarted = true
        continue
      }
      return classify(error) ?? { kind: 'retry' }
    }
  }
}

/** Os livros deste aparelho que ainda faltam na nuvem, menores primeiro: aparecem nos outros antes. */
export function pendingUploads(local: UploadCandidate[], inCloud: ReadonlySet<string>, skipped: Readonly<Record<string, CloudProblem>>): UploadCandidate[] {
  const seen = new Set<string>()
  return local
    .filter((b) => {
      if (!isMd5(b.md5) || inCloud.has(b.md5) || skipped[b.md5] || seen.has(b.md5)) return false
      seen.add(b.md5)
      return true
    })
    .sort((a, b) => a.sizeBytes - b.sizeBytes)
}

/**
 * Sobe a fila inteira, um livro por vez. Para no primeiro sinal de que não adianta continuar
 * (nuvem cheia, assinatura parada, sem internet) e devolve o motivo; o app tenta de novo depois.
 */
export async function uploadQueue(
  t: CloudTransport,
  queue: UploadCandidate[],
  hooks: {
    keepGoing: () => boolean
    onStart?: (book: UploadCandidate, index: number) => void
    onStored: (book: UploadCandidate, file: CloudFile) => void
    onSkipped: (book: UploadCandidate, problem: CloudProblem) => void
  },
): Promise<'done' | 'full' | 'stopped' | 'retry'> {
  for (let i = 0; i < queue.length; i++) {
    if (!hooks.keepGoing()) return 'retry'
    const book = queue[i]!
    hooks.onStart?.(book, i)
    const outcome = await uploadBook(t, book, hooks.keepGoing)
    if (outcome.kind === 'stored') hooks.onStored(book, outcome.file)
    else if (outcome.kind === 'skipped') hooks.onSkipped(book, outcome.problem)
    else return outcome.kind
  }
  return 'done'
}

/** A URL assinada de um livro da nuvem; vale 5 minutos, então é pedida na hora de baixar. */
export function downloadUrl(t: CloudTransport, md5: string): Promise<{ url: string; sizeBytes: number; format: string }> {
  return t.call('POST', `/v1/files/${md5}/url`)
}

export function listCloudFiles(t: CloudTransport): Promise<CloudFile[]> {
  return t.call<CloudFile[]>('GET', '/v1/files')
}

export function removeCloudFile(t: CloudTransport, md5: string): Promise<void> {
  return t.call<void>('DELETE', `/v1/files/${md5}`)
}
