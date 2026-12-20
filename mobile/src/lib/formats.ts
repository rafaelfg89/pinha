// Formatos de livro aceitos pelo Pinha Book.
// - PDF: pdf.js (o mesmo motor do desktop), página fixa, com "Ver como texto"
//   quando o PDF tem camada de texto.
// - EPUB, MOBI, AZW3, FB2, CBZ: foliate-js (JavaScript puro, roda numa WebView
//   e também no Electron). EPUB/MOBI/AZW3/FB2 são reflow; CBZ é imagem.
// - TXT: renderizado direto como texto.
// Arquivos com DRM (Kindle, Kobo, Google Play Livros) não abrem: o app avisa
// com o código "drm_protected" em vez de falhar em silêncio.

export type BookFormat = 'pdf' | 'epub' | 'mobi' | 'azw3' | 'fb2' | 'cbz' | 'txt'
export type Engine = 'pdfjs' | 'foliate' | 'text'
export type Layout = 'fixed' | 'reflow' | 'image'

export interface FormatInfo {
  format: BookFormat
  label: string
  extensions: string[]
  mimeTypes: string[]
  engine: Engine
  layout: Layout
  /** Chave do texto de descrição no catálogo de idiomas (src/i18n/messages.ts). */
  descriptionKey: string
}

export const FORMATS: FormatInfo[] = [
  { format: 'pdf', label: 'PDF', extensions: ['pdf'], mimeTypes: ['application/pdf'], engine: 'pdfjs', layout: 'fixed', descriptionKey: 'format.pdf' },
  { format: 'epub', label: 'EPUB', extensions: ['epub'], mimeTypes: ['application/epub+zip'], engine: 'foliate', layout: 'reflow', descriptionKey: 'format.epub' },
  { format: 'mobi', label: 'MOBI', extensions: ['mobi', 'prc'], mimeTypes: ['application/x-mobipocket-ebook'], engine: 'foliate', layout: 'reflow', descriptionKey: 'format.mobi' },
  { format: 'azw3', label: 'AZW3', extensions: ['azw3', 'kf8'], mimeTypes: ['application/vnd.amazon.ebook'], engine: 'foliate', layout: 'reflow', descriptionKey: 'format.azw3' },
  { format: 'fb2', label: 'FB2', extensions: ['fb2', 'fbz'], mimeTypes: ['application/x-fictionbook+xml'], engine: 'foliate', layout: 'reflow', descriptionKey: 'format.fb2' },
  { format: 'cbz', label: 'CBZ', extensions: ['cbz'], mimeTypes: ['application/vnd.comicbook+zip', 'application/x-cbz'], engine: 'foliate', layout: 'image', descriptionKey: 'format.cbz' },
  { format: 'txt', label: 'TXT', extensions: ['txt'], mimeTypes: ['text/plain'], engine: 'text', layout: 'reflow', descriptionKey: 'format.txt' },
]

/** Tipos MIME para o seletor de arquivos do sistema. */
export const PICKER_MIME_TYPES = Array.from(new Set(FORMATS.flatMap(f => f.mimeTypes).concat('application/octet-stream')))

export function formatFromFileName(name: string): FormatInfo | undefined {
  const ext = name.toLowerCase().split('.').pop() ?? ''
  return FORMATS.find(f => f.extensions.includes(ext))
}

/**
 * Detecta o formato pelos primeiros bytes, para arquivos sem extensão confiável
 * (comum quando o arquivo vem de "Compartilhar" em outro app).
 */
export function formatFromBytes(head: Uint8Array): BookFormat | undefined {
  const ascii = (from: number, len: number) => String.fromCharCode(...head.subarray(from, from + len))
  if (ascii(0, 5) === '%PDF-') return 'pdf'
  if (ascii(60, 8) === 'BOOKMOBI') return 'mobi' // MOBI e AZW3 compartilham o cabeçalho PDB
  if (head[0] === 0x50 && head[1] === 0x4b) {
    // ZIP: EPUB guarda "mimetypeapplication/epub+zip" logo no começo; o resto é CBZ ou FB2 zipado.
    if (ascii(30, 28) === 'mimetypeapplication/epub+zip') return 'epub'
    return 'cbz'
  }
  if (ascii(0, 64).includes('<?xml') && ascii(0, 512).includes('FictionBook')) return 'fb2'
  return undefined
}

/** Rótulo do formato para selos ("EPUB", "PDF"…). */
export function formatLabelOf(format: string): string {
  return FORMATS.find(f => f.format === format)?.label ?? format.toUpperCase()
}
