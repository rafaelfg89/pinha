import * as pdfjsLib from 'pdfjs-dist'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import 'pdfjs-dist/web/pdf_viewer.css'
import type { PageText } from '@shared/types'

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl
// O pdf_viewer.mjs lê a biblioteca de globalThis.pdfjsLib.
;(globalThis as unknown as { pdfjsLib: typeof pdfjsLib }).pdfjsLib = pdfjsLib

export type { PDFDocumentProxy }

const asset = (p: string): string => new URL(p, document.baseURI).href

const tasks = new WeakMap<PDFDocumentProxy, { destroy(): Promise<void> }>()

export async function openPdf(data: Uint8Array): Promise<PDFDocumentProxy> {
  const task = pdfjsLib.getDocument({
    data,
    cMapUrl: asset('./pdfjs/cmaps/'),
    cMapPacked: true,
    standardFontDataUrl: asset('./pdfjs/standard_fonts/'),
    wasmUrl: asset('./pdfjs/wasm/'),
    iccUrl: asset('./pdfjs/iccs/')
  })
  const pdf = await task.promise
  tasks.set(pdf, task)
  return pdf
}

/** No pdf.js 6 o documento é liberado pela tarefa de carregamento. */
export async function closePdf(pdf: PDFDocumentProxy | null | undefined): Promise<void> {
  if (!pdf) return
  await tasks.get(pdf)?.destroy()
  tasks.delete(pdf)
}

export function loadViewer(): Promise<typeof import('pdfjs-dist/web/pdf_viewer.mjs')> {
  return import('pdfjs-dist/web/pdf_viewer.mjs')
}

/** Miniatura da primeira página (capa), em JPEG data URL. */
export async function renderCover(pdf: PDFDocumentProxy, width = 320): Promise<string> {
  const page = await pdf.getPage(1)
  const base = page.getViewport({ scale: 1 })
  const viewport = page.getViewport({ scale: width / base.width })
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(viewport.width)
  canvas.height = Math.round(viewport.height)
  await page.render({ canvas, viewport }).promise
  const url = canvas.toDataURL('image/jpeg', 0.82)
  page.cleanup()
  return url
}

export async function pdfInfo(pdf: PDFDocumentProxy): Promise<{ title: string | null; author: string | null }> {
  try {
    const meta = await pdf.getMetadata()
    const info = meta.info as { Title?: string; Author?: string }
    return { title: info?.Title?.trim() || null, author: info?.Author?.trim() || null }
  } catch {
    return { title: null, author: null }
  }
}

export async function extractPages(pdf: PDFDocumentProxy, from: number, to: number): Promise<PageText[]> {
  const out: PageText[] = []
  for (let n = from; n <= to; n++) {
    const page = await pdf.getPage(n)
    const tc = await page.getTextContent()
    let text = ''
    for (const item of tc.items) {
      if (!('str' in item)) continue
      text += item.str
      if (item.hasEOL) text += text.endsWith('-') ? '' : ' '
    }
    out.push({ page: n, text: text.replace(/-\s+(?=\p{Ll})/gu, '').replace(/\s+/g, ' ') })
    page.cleanup()
  }
  return out
}

export interface OutlineEntry {
  title: string
  page: number | null
  depth: number
}

/** Sumário achatado (até 2 níveis) com a página de cada item. */
export async function flatOutline(pdf: PDFDocumentProxy): Promise<OutlineEntry[]> {
  const outline = await pdf.getOutline()
  if (!outline) return []
  const out: OutlineEntry[] = []
  async function walk(items: typeof outline, depth: number): Promise<void> {
    for (const it of items ?? []) {
      let page: number | null = null
      try {
        const dest = typeof it.dest === 'string' ? await pdf.getDestination(it.dest) : it.dest
        if (Array.isArray(dest) && dest[0]) {
          const ref = dest[0]
          page = typeof ref === 'number' ? ref + 1 : (await pdf.getPageIndex(ref)) + 1
        }
      } catch {
        page = null
      }
      out.push({ title: it.title, page, depth })
      if (depth < 1 && it.items?.length) await walk(it.items, depth + 1)
    }
  }
  await walk(outline, 0)
  return out
}
