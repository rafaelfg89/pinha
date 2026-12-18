import { useEffect, useRef } from 'react'
import type { Doc } from '@shared/types'
import { closePdf, extractPages, openPdf, pdfInfo, renderCover } from './pdf'
import { invalidate } from './store'
import { useApp } from '../app-context'

const BATCH = 20

/**
 * Fila em segundo plano: para cada PDF novo gera capa, lê título/autor/páginas
 * e indexa o texto (busca full-text e "em outros contextos").
 */
export function useBackgroundProcessing(docs: Doc[] | undefined): void {
  const { setProcessing } = useApp()
  const running = useRef(false)
  const failed = useRef(new Set<string>())
  const latest = useRef<Doc[]>([])
  latest.current = docs ?? []

  useEffect(() => {
    if (running.current || !docs) return
    const pending = (): Doc[] =>
      latest.current.filter(
        (d) => !d.missing && !failed.current.has(d.id) && (!d.cover || !d.pageCount || !d.indexedAt)
      )
    if (!pending().length) return

    running.current = true
    void (async () => {
      let done = 0
      for (let next = pending()[0]; next; next = pending()[0]) {
        const total = done + pending().length
        setProcessing({ title: next.title, done, total })
        try {
          await processDoc(next)
        } catch (err) {
          console.warn('[processamento] falhou:', next.title, err)
          failed.current.add(next.id)
        }
        done++
        // a lista é atualizada pelo invalidate; espera o React buscar de novo
        await new Promise((r) => setTimeout(r, 400))
      }
      setProcessing({ title: null, done: 0, total: 0 })
      running.current = false
    })()
  }, [docs, setProcessing])
}

async function processDoc(doc: Doc): Promise<void> {
  const data = await window.folio.library.readFile(doc.id)
  const pdf = await openPdf(data)
  try {
    if (!doc.cover || !doc.pageCount) {
      const [cover, info] = await Promise.all([renderCover(pdf), pdfInfo(pdf)])
      await window.folio.library.updateMeta(doc.id, {
        cover,
        pageCount: pdf.numPages,
        title: info.title,
        author: info.author
      })
      invalidate('docs')
    }
    if (!doc.indexedAt) {
      await window.folio.index.begin(doc.id)
      for (let p = 1; p <= pdf.numPages; p += BATCH) {
        const pages = await extractPages(pdf, p, Math.min(pdf.numPages, p + BATCH - 1))
        await window.folio.index.addPages(doc.id, pages)
        await new Promise((r) => setTimeout(r, 0))
      }
      await window.folio.index.finish(doc.id)
      invalidate('docs')
    }
  } finally {
    await closePdf(pdf)
  }
}
