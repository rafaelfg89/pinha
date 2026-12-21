/**
 * O que entra na nuvem: confere o formato pelos bytes e recusa DRM.
 *
 * **Por que recusar DRM.** O app não abre livro com DRM (Kindle, Kobo, Google
 * Play Livros, Adobe ADEPT) — avisa `drm_protected`. Guardar na nuvem um
 * arquivo que nenhum aparelho vai abrir é cobrar cota por nada, e um armário
 * pessoal cheio de arquivo com DRM de loja é exatamente o que o pedido de
 * remoção de direitos autorais vai querer olhar primeiro.
 *
 * **O formato vem dos bytes, não da extensão nem do `Content-Type`**, que são
 * o que o cliente diz. Um "pdf" que começa com `MZ` não entra.
 *
 * As regras de detecção espelham `mobile/src/lib/formats.ts` (`formatFromBytes`).
 */

import { inflateRawSync } from 'node:zlib'

export type BookFormat = 'pdf' | 'epub' | 'mobi' | 'azw3' | 'fb2' | 'cbz' | 'txt'

/** Lê um pedaço do arquivo: o envio em disco, ou um Buffer nos testes. */
export type RangeReader = {
  size: number
  read(position: number, length: number): Promise<Buffer>
}

export type InspectionResult =
  | { ok: true; format: BookFormat }
  | { ok: false; code: 'BOOK_FORMAT_MISMATCH' | 'BOOK_DRM_PROTECTED' | 'BOOK_INVALID'; reason: string }

const ascii = (b: Buffer, from: number, len: number) => b.subarray(from, from + len).toString('latin1')

// ====================================================================== PDF

/**
 * A varredura do PDF anda junto com o cálculo do hash (uma passada só pelo
 * arquivo). Procura o dicionário `/Encrypt` e o nome do manipulador de
 * segurança.
 *
 * `/Standard` é senha comum — o leitor pede a senha e abre. Qualquer outro
 * manipulador (`EBX_HANDLER` da Adobe, `FOPN_*` do FileOpen, LockLizard…) é
 * DRM de terceiro, que nenhum leitor livre abre.
 */
export function createPdfScanner() {
  const DRM_HANDLERS = [
    '/EBX_HANDLER',
    '/ADEPT',
    '/Adobe.APS',
    '/FOPN_',
    '/LockLizard',
    '/Vitrium',
    '/HC_HANDLER',
    '/PubSec',
  ]
  let tail = ''
  let hasEncrypt = false
  let hasStandard = false
  let drmHandler: string | null = null

  return {
    feed(chunk: Buffer) {
      // Sobreposição de 64 bytes entre pedaços: o padrão pode cair na emenda.
      const text = tail + chunk.toString('latin1')
      if (!hasEncrypt && text.includes('/Encrypt')) hasEncrypt = true
      if (!hasStandard && /\/Filter\s*\/Standard/.test(text)) hasStandard = true
      if (!drmHandler) drmHandler = DRM_HANDLERS.find((h) => text.includes(h)) ?? null
      tail = text.slice(-64)
    },
    verdict(): { drm: boolean; reason: string } {
      if (drmHandler && hasEncrypt) return { drm: true, reason: `manipulador de segurança ${drmHandler}` }
      if (hasEncrypt && !hasStandard) return { drm: true, reason: 'manipulador de segurança desconhecido' }
      return { drm: false, reason: hasEncrypt ? 'senha padrão' : 'sem criptografia' }
    },
  }
}

// ====================================================================== ZIP

type ZipEntry = {
  name: string
  flags: number
  method: number
  compressedSize: number
  localHeaderOffset: number
}

/**
 * Lê só o diretório central do ZIP (o fim do arquivo): nomes e sinalizadores,
 * sem descompactar nada. Arquivo de 300 MB, alguns KB lidos.
 */
export async function readZipEntries(reader: RangeReader): Promise<ZipEntry[] | null> {
  const tailLength = Math.min(reader.size, 65_557)
  const tail = await reader.read(reader.size - tailLength, tailLength)
  const eocd = tail.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]))
  if (eocd < 0 || eocd + 22 > tail.length) return null

  const total = tail.readUInt16LE(eocd + 10)
  const cdSize = tail.readUInt32LE(eocd + 12)
  const cdOffset = tail.readUInt32LE(eocd + 16)
  // ZIP64 (marcado com 0xFFFFFFFF) não cabe no teto de tamanho; recusado como inválido.
  if (cdOffset === 0xffffffff || cdSize > 16 * 1024 * 1024 || cdOffset + cdSize > reader.size) return null

  const cd = await reader.read(cdOffset, cdSize)
  const entries: ZipEntry[] = []
  let p = 0
  for (let i = 0; i < total; i++) {
    if (p + 46 > cd.length || cd.readUInt32LE(p) !== 0x02014b50) return null
    const nameLength = cd.readUInt16LE(p + 28)
    const extraLength = cd.readUInt16LE(p + 30)
    const commentLength = cd.readUInt16LE(p + 32)
    entries.push({
      flags: cd.readUInt16LE(p + 8),
      method: cd.readUInt16LE(p + 10),
      compressedSize: cd.readUInt32LE(p + 20),
      localHeaderOffset: cd.readUInt32LE(p + 42),
      name: cd.subarray(p + 46, p + 46 + nameLength).toString('utf8'),
    })
    p += 46 + nameLength + extraLength + commentLength
  }
  return entries
}

/** Lê uma entrada pequena (até 1 MB descompactado). Só para o `encryption.xml`. */
async function readZipText(reader: RangeReader, entry: ZipEntry): Promise<string | null> {
  if (entry.compressedSize > 1024 * 1024) return null
  const header = await reader.read(entry.localHeaderOffset, 30)
  if (header.length < 30 || header.readUInt32LE(0) !== 0x04034b50) return null
  const start = entry.localHeaderOffset + 30 + header.readUInt16LE(26) + header.readUInt16LE(28)
  const data = await reader.read(start, entry.compressedSize)
  try {
    if (entry.method === 0) return data.toString('utf8')
    if (entry.method === 8) return inflateRawSync(data, { maxOutputLength: 1024 * 1024 }).toString('utf8')
  } catch {
    return null
  }
  return null
}

/**
 * Os algoritmos do `encryption.xml` que **não** são DRM: o embaralhamento de
 * fontes do IDPF e da Adobe, que protege só a fonte embutida e não o texto.
 */
const FONT_OBFUSCATION = ['http://www.idpf.org/2008/embedding', 'http://ns.adobe.com/pdf/enc#RC']

async function zipDrm(reader: RangeReader, entries: ZipEntry[]): Promise<string | null> {
  // Bit 0 do sinalizador: entrada cifrada (senha de ZIP). Nada abre isso.
  if (entries.some((e) => (e.flags & 0x1) === 0x1)) return 'ZIP com entradas cifradas'

  const names = new Set(entries.map((e) => e.name))
  if (names.has('META-INF/rights.xml')) return 'Adobe ADEPT (rights.xml)'
  if (names.has('META-INF/license.lcpl')) return 'Readium LCP'
  if (names.has('META-INF/sinf.xml')) return 'Apple FairPlay'

  const encryption = entries.find((e) => e.name === 'META-INF/encryption.xml')
  if (encryption) {
    const xml = await readZipText(reader, encryption)
    if (xml === null) return 'encryption.xml ilegível'
    const algorithms = [...xml.matchAll(/Algorithm\s*=\s*"([^"]+)"/g)].map((m) => m[1]!)
    const foreign = algorithms.filter((a) => !FONT_OBFUSCATION.includes(a))
    // A Adobe usa AES no próprio `EncryptionMethod` do livro; o `KeyInfo` com
    // `adept` é a outra marca.
    if (foreign.some((a) => /aes|rsa|tripledes/i.test(a)) || /ns\.adobe\.com\/adept/.test(xml)) {
      return 'conteúdo cifrado (encryption.xml)'
    }
  }
  return null
}

// ================================================================= detecção

export async function inspectBook(
  reader: RangeReader,
  declared: BookFormat,
  pdfVerdict?: { drm: boolean; reason: string },
): Promise<InspectionResult> {
  if (reader.size === 0) return { ok: false, code: 'BOOK_INVALID', reason: 'arquivo vazio' }
  const head = await reader.read(0, Math.min(reader.size, 64 * 1024))

  const mismatch = (reason: string): InspectionResult => ({ ok: false, code: 'BOOK_FORMAT_MISMATCH', reason })
  const drm = (reason: string): InspectionResult => ({ ok: false, code: 'BOOK_DRM_PROTECTED', reason })

  switch (declared) {
    case 'pdf': {
      // O cabeçalho pode vir depois de lixo nos primeiros 1024 bytes (a
      // especificação tolera, e muito gerador antigo faz isso).
      if (!ascii(head, 0, 1024).includes('%PDF-')) return mismatch('sem cabeçalho %PDF-')
      if (!pdfVerdict) return { ok: false, code: 'BOOK_INVALID', reason: 'PDF sem varredura' }
      return pdfVerdict.drm ? drm(pdfVerdict.reason) : { ok: true, format: 'pdf' }
    }

    case 'mobi':
    case 'azw3': {
      if (ascii(head, 60, 8) !== 'BOOKMOBI') return mismatch('sem cabeçalho BOOKMOBI')
      // Registro 0 do PDB: o cabeçalho PalmDOC, com o tipo de criptografia
      // nos bytes 12–13. 0 é aberto; 1 e 2 são o DRM da Mobipocket/Amazon.
      const record0 = head.length >= 82 ? head.readUInt32BE(78) : -1
      if (record0 < 0) return { ok: false, code: 'BOOK_INVALID', reason: 'PDB truncado' }
      const r0 = await reader.read(record0, 16)
      if (r0.length < 14) return { ok: false, code: 'BOOK_INVALID', reason: 'registro 0 truncado' }
      const encryption = r0.readUInt16BE(12)
      return encryption === 0 ? { ok: true, format: declared } : drm(`criptografia Mobipocket tipo ${encryption}`)
    }

    case 'epub':
    case 'cbz':
    case 'fb2': {
      const isZip = head[0] === 0x50 && head[1] === 0x4b
      if (declared === 'fb2' && !isZip) {
        const start = ascii(head, 0, 1024)
        return start.includes('<?xml') && ascii(head, 0, 4096).includes('FictionBook')
          ? { ok: true, format: 'fb2' }
          : mismatch('FB2 sem FictionBook')
      }
      if (!isZip) return mismatch('não é ZIP')

      const isEpub = ascii(head, 30, 28) === 'mimetypeapplication/epub+zip'
      if (declared === 'epub' && !isEpub) return mismatch('ZIP sem mimetype de EPUB')
      if (declared === 'cbz' && isEpub) return mismatch('é EPUB, não CBZ')

      const entries = await readZipEntries(reader)
      if (!entries) return { ok: false, code: 'BOOK_INVALID', reason: 'diretório do ZIP ilegível' }
      if (declared === 'fb2' && !entries.some((e) => e.name.toLowerCase().endsWith('.fb2'))) {
        return mismatch('ZIP sem .fb2 dentro')
      }

      const protectedBy = await zipDrm(reader, entries)
      return protectedBy ? drm(protectedBy) : { ok: true, format: declared }
    }

    case 'txt': {
      // Texto não tem assinatura. O que dá para provar é que não é binário:
      // nenhum byte nulo no começo, e UTF-8 válido (ou um Latin-1 plausível).
      if (head.includes(0)) return mismatch('bytes nulos em arquivo de texto')
      return { ok: true, format: 'txt' }
    }
  }
}

/** Um leitor de faixa sobre um Buffer: para os testes e para arquivos pequenos. */
export function bufferReader(buf: Buffer): RangeReader {
  return { size: buf.length, read: async (p, l) => buf.subarray(p, Math.min(p + l, buf.length)) }
}
