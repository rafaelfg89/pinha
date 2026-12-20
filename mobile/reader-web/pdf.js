// Leitor de PDF (pdf.js) dentro da WebView do app.
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs'
import { clearMark, markRange, on, post, reportError, sentenceAround, THEMES, wordAt } from './common.js'

globalThis.pdfjsLib = pdfjsLib

/* global __PDF_WORKER__ */
const workerUrl = URL.createObjectURL(new Blob([__PDF_WORKER__], { type: 'text/javascript' }))
pdfjsLib.GlobalWorkerOptions.workerPort = new Worker(workerUrl)

const MIN_SCALE = 0.5
const MAX_SCALE = 4

let viewer = null
let linkService = null
let pdf = null
let outlineDests = []
let restored = false

async function loadViewer() {
  // O visualizador lê `globalThis.pdfjsLib`; por isso entra depois da biblioteca.
  return import('pdfjs-dist/legacy/web/pdf_viewer.mjs')
}

on('open', async ({ file, locator, settings }) => {
  applySettings(settings)
  const { EventBus, PDFLinkService, PDFViewer, LinkTarget } = await loadViewer()
  const container = document.getElementById('viewerContainer')
  const eventBus = new EventBus()
  linkService = new PDFLinkService({ eventBus, externalLinkTarget: LinkTarget.BLANK })
  viewer = new PDFViewer({
    container,
    viewer: document.getElementById('viewer'),
    eventBus,
    linkService,
    textLayerMode: 1,
    removePageBorders: false,
  })
  linkService.setViewer(viewer)

  try {
    pdf = await pdfjsLib.getDocument({ data: file.bytes, isEvalSupported: false }).promise
  } catch (e) {
    post({ type: 'error', message: String(e?.message ?? e), fatal: true })
    return
  }
  viewer.setDocument(pdf)
  linkService.setDocument(pdf)

  eventBus.on('pagesinit', () => {
    viewer.currentScaleValue = 'page-width'
    const page = Math.min(Math.max(parseInt(locator ?? '1', 10) || 1, 1), pdf.numPages)
    if (page > 1) viewer.currentPageNumber = page
    setTimeout(() => {
      restored = true
      report()
    }, 250)
  })
  eventBus.on('pagechanging', () => restored && report())
  eventBus.on('scalechanging', e => post({ type: 'scale', percent: Math.round(e.scale * 100) }))

  const toc = await flatOutline()
  post({ type: 'opened', pageCount: pdf.numPages, toc, reflowable: false })
})

function report() {
  if (!viewer || !pdf) return
  const page = viewer.currentPageNumber
  post({
    type: 'relocate',
    locator: String(page),
    page,
    pageCount: pdf.numPages,
    progress: pdf.numPages > 1 ? (page - 1) / (pdf.numPages - 1) : 1,
    chapter: null,
  })
}

async function flatOutline() {
  outlineDests = []
  let outline = null
  try {
    outline = await pdf.getOutline()
  } catch {
    return []
  }
  const out = []
  const walk = (items, depth) => {
    for (const it of items ?? []) {
      if (out.length >= 400) return
      if (it.dest) {
        outlineDests.push(it.dest)
        out.push({ id: String(outlineDests.length - 1), label: (it.title ?? '').trim() || '—', depth })
      }
      walk(it.items, depth + 1)
    }
  }
  walk(outline, 0)
  return out
}

on('next', () => viewer?.nextPage())
on('prev', () => viewer?.previousPage())
on('goStart', () => {
  if (viewer) viewer.currentPageNumber = 1
})
on('goToc', ({ id }) => {
  const dest = outlineDests[Number(id)]
  if (dest) linkService?.goToDestination(dest)
})
on('zoom', ({ dir }) => {
  if (!viewer) return
  const next = dir === 0 ? null : viewer.currentScale * (dir > 0 ? 1.25 : 0.8)
  if (next === null) viewer.currentScaleValue = 'page-width'
  else viewer.currentScale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, next))
})
on('settings', ({ settings }) => applySettings(settings))

function applySettings(s) {
  const theme = THEMES[s?.theme] ?? THEMES.light
  document.documentElement.style.setProperty('--reader-bg', theme.bg)
  document.documentElement.style.setProperty('--reader-mark', theme.mark)
  // Noite: inverte a página (texto claro sobre fundo escuro), mantendo as cores aproximadas.
  document.body.classList.toggle('invert', !!theme.dark)
}

// Toque numa palavra → dicionário. A camada de texto do pdf.js fica sobre a página.
document.addEventListener('click', e => {
  if (e.target.closest?.('a')) return
  try {
    const hit = wordAt(document, e.clientX, e.clientY)
    if (!hit) {
      clearMark()
      post({ type: 'tap' })
      return
    }
    const pageEl = e.target.closest?.('.page')
    const page = Number(pageEl?.dataset.pageNumber) || viewer?.currentPageNumber || null
    const sentence = sentenceAround(pageEl?.querySelector('.textLayer'), hit.range)
    markRange(hit.range)
    post({ type: 'word', word: hit.word, sentence, page })
  } catch (err) {
    reportError(err)
  }
})

post({ type: 'ready' })
