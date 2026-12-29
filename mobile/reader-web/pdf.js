// Leitor de PDF (pdf.js) dentro da WebView do app.
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs'
import { applyMarkColors, clearMark, keyNav, markRange, on, post, reportError, sentenceAround, THEMES, watchSelection, wideSpread, wordAt } from './common.js'
import { markAt, paintMarks, quoteOf } from './textMarks'

globalThis.pdfjsLib = pdfjsLib

/* global __PDF_WORKER__ */
const workerUrl = URL.createObjectURL(new Blob([__PDF_WORKER__], { type: 'text/javascript' }))
pdfjsLib.GlobalWorkerOptions.workerPort = new Worker(workerUrl)

// limites do desktop para o caso sem increaseScale
const MIN_SCALE = 0.25
const MAX_SCALE = 5

let viewer = null
let linkService = null
let pdf = null
let outlineDests = []
let restored = false
let marks = []
// Enquanto o leitor não mexer no zoom, a página acompanha a largura da janela
// (girar, dobrar/desdobrar, tela dividida).
let fitWidth = true

async function loadViewer() {
  // O visualizador lê `globalThis.pdfjsLib`; por isso entra depois da biblioteca.
  return import('pdfjs-dist/legacy/web/pdf_viewer.mjs')
}

// Link para fora do PDF: o leitor não sai do lugar; o app pergunta se abre no navegador.
document.addEventListener(
  'click',
  e => {
    const a = e.target instanceof Element ? e.target.closest('a[href]') : null
    if (!a || !/^https?:/i.test(a.href)) return
    e.preventDefault()
    e.stopPropagation()
    post({ type: 'link', href: a.href })
  },
  true,
)

on('open', async ({ file, locator, settings, marks: saved }) => {
  applySettings(settings)
  marks = saved ?? []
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
    layout()
    viewer.currentScaleValue = 'page-width'
    const page = Math.min(Math.max(parseInt(locator ?? '1', 10) || 1, 1), pdf.numPages)
    if (page > 1) viewer.currentPageNumber = page
    setTimeout(() => {
      restored = true
      report()
    }, 250)
  })
  eventBus.on('textlayerrendered', e => paintPage(e.source.div))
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

// Texto de todas as páginas para a busca "Em outros contextos" (uma vez por livro).
// Página a página, cedendo a vez entre elas para não travar a leitura.
on('extractText', async () => {
  if (!pdf) return
  const BATCH = 10
  let batch = []
  for (let n = 1; n <= pdf.numPages; n++) {
    try {
      const page = await pdf.getPage(n)
      const tc = await page.getTextContent()
      let text = ''
      for (const it of tc.items) text += (it.str ?? '') + (it.hasEOL ? '\n' : '')
      batch.push({ page: n, locator: String(n), label: null, text })
    } catch {
      // página sem texto ou com erro: segue para a próxima
    }
    if (batch.length >= BATCH) {
      post({ type: 'text', chunks: batch })
      batch = []
    }
    await new Promise(r => setTimeout(r, 0))
  }
  post({ type: 'text', chunks: batch })
  post({ type: 'textDone' })
})

on('goLocator', ({ locator }) => {
  const n = parseInt(locator, 10)
  if (viewer && n > 0) viewer.currentPageNumber = Math.min(n, pdf?.numPages ?? n)
})
// Janela larga e deitada: duas páginas lado a lado (ímpar à esquerda), como um livro aberto.
function layout() {
  if (!viewer) return
  const spread = wideSpread() ? 1 /* SpreadMode.ODD */ : 0 /* SpreadMode.NONE */
  if (viewer.spreadMode !== spread) viewer.spreadMode = spread
  if (fitWidth) viewer.currentScaleValue = 'page-width'
}
let resizeTimer = 0
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer)
  resizeTimer = setTimeout(() => {
    const page = viewer?.currentPageNumber
    layout()
    if (page) viewer.currentPageNumber = page
  }, 120)
})
keyNav(document, () => viewer?.nextPage(), () => viewer?.previousPage())

on('next', () => viewer?.nextPage())
on('prev', () => viewer?.previousPage())
on('goStart', () => {
  if (viewer) viewer.currentPageNumber = 1
})
on('goToc', ({ id }) => {
  const dest = outlineDests[Number(id)]
  if (dest) linkService?.goToDestination(dest)
})
// Zoom com os mesmos passos do desktop (pdf.js increaseScale/decreaseScale, ×1,1);
// tocar no valor volta a "ajustar à largura".
on('zoom', ({ dir }) => {
  if (!viewer) return
  if (dir === 0) {
    fitWidth = true
    viewer.currentScaleValue = 'page-width'
    return
  }
  fitWidth = false
  if (dir > 0 && viewer.increaseScale) viewer.increaseScale()
  else if (dir < 0 && viewer.decreaseScale) viewer.decreaseScale()
  else viewer.currentScale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, viewer.currentScale * (dir > 0 ? 1.1 : 1 / 1.1)))
})
on('settings', ({ settings }) => applySettings(settings))

// ---------- Trechos marcados ----------

function paintPage(page) {
  const layer = page.querySelector('.textLayer')
  const number = Number(page.dataset.pageNumber)
  if (layer) paintMarks(page, layer, marks.filter(m => m.page === number), layer)
}
on('marks', ({ marks: next }) => {
  marks = next
  document.querySelectorAll('.pdfViewer .page').forEach(paintPage)
})
watchSelection(document, range => {
  const start = range.startContainer
  const layer = (start.nodeType === 3 ? start.parentElement : start)?.closest('.textLayer')
  const quote = layer && quoteOf(layer, range)
  if (!quote) return null
  const page = Number(layer.closest('.page').dataset.pageNumber)
  return { text: quote.text, page, locator: `${page}#${quote.offset}` }
})

function applySettings(s) {
  const theme = THEMES[s?.theme] ?? THEMES.light
  document.documentElement.style.setProperty('--reader-bg', theme.bg)
  document.documentElement.style.setProperty('--reader-mark', theme.mark)
  applyMarkColors(theme)
  // Noite: inverte a página (texto claro sobre fundo escuro), mantendo as cores aproximadas.
  document.body.classList.toggle('invert', !!theme.dark)
}

// Toque numa palavra → dicionário. A camada de texto do pdf.js fica sobre a página.
document.addEventListener('click', e => {
  if (e.target.closest?.('a')) return
  try {
    const hit = wordAt(document, e.clientX, e.clientY)
    const pageEl = e.target.closest?.('.page')
    const mark = pageEl && markAt(pageEl, e.clientX, e.clientY)
    if (mark) {
      clearMark()
      post({ type: 'mark', id: mark.id, word: hit?.word ?? null, sentence: hit ? sentenceAround(pageEl.querySelector('.textLayer'), hit.range) : null })
      return
    }
    if (!hit) {
      clearMark()
      post({ type: 'tap' })
      return
    }
    const page = Number(pageEl?.dataset.pageNumber) || viewer?.currentPageNumber || null
    const sentence = sentenceAround(pageEl?.querySelector('.textLayer'), hit.range)
    markRange(hit.range)
    post({ type: 'word', word: hit.word, sentence, page, locator: page ? String(page) : null })
  } catch (err) {
    reportError(err)
  }
})

post({ type: 'ready' })
