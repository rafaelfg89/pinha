// Leitor de e-books (EPUB, MOBI, AZW3, FB2, CBZ via foliate-js) e de texto simples.
import { Overlayer } from 'foliate-js/overlayer.js'
import { makeBook } from 'foliate-js/view.js'
import {
  addFontsTo,
  applyMarkColors,
  clearMark,
  fonts,
  keyNav,
  wideSpread,
  LINE_HEIGHTS,
  markRange,
  on,
  post,
  reportError,
  sentenceAround,
  THEMES,
  watchSelection,
  wordAt,
} from './common.js'
import { sanitizeBook } from './sanitize.js'
import { markAt, paintMarks, quoteOf } from './textMarks'

const MIME = {
  epub: 'application/epub+zip',
  mobi: 'application/x-mobipocket-ebook',
  azw3: 'application/vnd.amazon.ebook',
  fb2: 'application/x-fictionbook+xml',
  cbz: 'application/vnd.comicbook+zip',
}

const FAMILIES = {
  literata: "'Literata', Georgia, serif",
  inter: "'Inter', system-ui, sans-serif",
  atkinson: "'Atkinson Hyperlegible', system-ui, sans-serif",
}

let settings = null
let view = null // foliate-view (e-books)
let text = null // modo texto simples
let last = null
let marks = []

on('open', async ({ file, locator, settings: s, marks: saved }) => {
  settings = s
  marks = saved ?? []
  if (file.format === 'txt') return openText(file.bytes, locator)
  view = document.createElement('foliate-view')
  document.body.append(view)
  const blob = new File([file.bytes], `livro.${file.format}`, { type: MIME[file.format] ?? '' })
  try {
    const book = await makeBook(blob)
    // O livro não é confiável: <script>, on* e javascript: saem de cada seção.
    sanitizeBook(book)
    // Celular em pé: quadrinhos e livros de página fixa mostram uma página por vez.
    if (book.rendition?.layout === 'pre-paginated' && window.innerWidth < window.innerHeight) {
      book.rendition = { ...book.rendition, spread: 'none' }
    }
    await view.open(book)
  } catch (e) {
    post({ type: 'error', message: String(e?.message ?? e), fatal: true })
    return
  }
  const r = view.renderer
  r.setAttribute('flow', 'paginated')
  r.setAttribute('margin', '28px')
  // Duas páginas só em janela larga deitada (tablet, dobrável aberto). O vão
  // entre elas fica no centro — onde está a dobra na postura livro.
  r.setAttribute('gap', '8%')
  r.setAttribute('max-inline-size', '680px')
  const columns = () => r.setAttribute('max-column-count', wideSpread() ? '2' : '1')
  columns()
  window.addEventListener('resize', columns)
  applyBookStyles()
  keyNav(document, () => view.goRight(), () => view.goLeft())

  view.addEventListener('create-overlay', () => drawMarks())
  view.addEventListener('draw-annotation', ({ detail: { draw, annotation } }) => draw(Overlayer.highlight, { color: `var(--mark-${annotation.color})` }))
  view.addEventListener('load', ({ detail: { doc, index } }) => {
    addFontsTo(doc)
    // página fixa (quadrinhos) não tem onde pintar a marca
    if (!view.isFixedLayout) watchSelection(doc, range => readBookSelection(doc, index, range))
    doc.addEventListener('click', e => onBookClick(doc, e))
    keyNav(doc, () => view.goRight(), () => view.goLeft())
  })
  // Link para fora do livro: o leitor não sai do lugar; o app pergunta se abre no navegador.
  view.addEventListener('external-link', e => {
    e.preventDefault()
    post({ type: 'link', href: String(e.detail.href) })
  })
  view.addEventListener('relocate', ({ detail: d }) => {
    last = d
    const fixed = view.isFixedLayout
    const sections = view.book.sections.length
    const index = d.section?.current ?? 0
    post({
      type: 'relocate',
      locator: d.cfi ?? null,
      // página fixa: conta por página; texto ajustável: pela posição no livro
      progress: fixed ? (sections > 1 ? index / (sections - 1) : 1) : (d.fraction ?? 0),
      page: fixed ? index + 1 : d.location ? d.location.current + 1 : null,
      pageCount: fixed ? sections : (d.location?.total ?? null),
      chapter: fixed ? null : d.tocItem?.label?.trim() || null,
    })
  })
  // EPUB sem posição salva pula capa e sumário e abre no começo do texto.
  // "section:3" vem de um resultado da busca: abre no começo daquele capítulo
  const section = /^section:(\d+)$/.exec(locator ?? '')
  await view.init({ lastLocation: section ? null : locator || null, showTextStart: !locator && file.format === 'epub' })
  if (section) await view.goTo(Number(section[1]))
  post({
    type: 'opened',
    // quadrinhos: o "sumário" são nomes de arquivo (001.png…), não ajuda
    toc: file.format === 'cbz' ? [] : flatToc(view.book.toc),
    reflowable: !view.isFixedLayout,
    title: titleOf(view.book.metadata?.title),
    author: authorOf(view.book.metadata?.author),
  })
})

function authorOf(a) {
  const one = x => (typeof x === 'string' ? x : x?.name ? titleOf(x.name) : null)
  const list = (Array.isArray(a) ? a : [a]).map(one).filter(Boolean)
  return list.length ? list.join(', ') : null
}

function titleOf(t) {
  if (!t) return null
  if (typeof t === 'string') return t
  return Object.values(t)[0] ?? null
}

function flatToc(items, depth = 0, out = []) {
  for (const it of items ?? []) {
    if (out.length >= 400) break
    if (it.href) out.push({ id: it.href, label: (it.label ?? '').trim() || '—', depth })
    flatToc(it.subitems, depth + 1, out)
  }
  return out
}

function bookCss() {
  const s = settings ?? {}
  const theme = THEMES[s.theme] ?? THEMES.light
  const lh = LINE_HEIGHTS[s.lineHeight] ?? LINE_HEIGHTS.normal
  const family = FAMILIES[s.font]
  return `
    html { color-scheme: ${theme.dark ? 'dark' : 'light'}; font-size: ${Math.round(16 * (s.size ?? 100) / 100)}px !important; }
    /* fundo transparente: a cor do tema vem da página por trás, inclusive nas margens */
    html, body { background: transparent !important; color: ${theme.fg} !important; }
    body *:not(img):not(svg):not(image) { color: ${theme.fg} !important; background-color: transparent !important; border-color: currentColor; }
    a, a * { color: ${theme.link} !important; }
    ${family ? `body, body p, body li, body div, body span, body blockquote, body td { font-family: ${family} !important; }` : ''}
    p, li, blockquote, dd {
      line-height: ${lh} !important;
      text-align: ${s.justify ? 'justify' : 'start'} !important;
      -webkit-hyphens: auto; hyphens: auto; widows: 2; orphans: 2;
    }
    [align="center"] { text-align: center !important; }
    pre { white-space: pre-wrap !important; }
    img, svg { max-width: 100%; height: auto; }
    mark.pinha-word { background: ${theme.mark} !important; color: inherit !important; border-radius: 3px; padding: 0 1px; }
  `
}

function applyBookStyles() {
  const theme = THEMES[settings?.theme] ?? THEMES.light
  document.documentElement.style.setProperty('--reader-bg', theme.bg)
  document.documentElement.style.setProperty('--reader-fg', theme.fg)
  // mesmo esquema de cor dos capítulos; senão o navegador pinta um fundo opaco atrás deles
  document.documentElement.style.colorScheme = theme.dark ? 'dark' : 'light'
  document.documentElement.style.setProperty('--reader-mark', theme.mark)
  applyMarkColors(theme)
  if (view?.renderer) {
    view.renderer.setStyles?.(bookCss())
    for (const { doc } of view.renderer.getContents?.() ?? []) addFontsTo(doc)
  }
  if (text) applyTextStyles()
}

// ---------- Trechos marcados ----------

/** Página do livro e posição atuais, como no evento de palavra. */
const bookPage = () => (view.isFixedLayout ? (last?.section?.current ?? 0) + 1 : last?.location ? last.location.current + 1 : null)

function readBookSelection(doc, index, range) {
  const quote = quoteOf(doc.body, range)
  return quote && { text: quote.text, page: bookPage(), locator: view.getCFI(index, range) }
}

/** Pinta as marcas dos capítulos abertos; as dos outros entram quando eles abrirem. */
async function drawMarks() {
  for (const { locator, color } of marks) {
    // um ponto que não existe neste arquivo só deixa a marca sem pintura
    if (locator?.startsWith('epubcfi(')) await view.addAnnotation({ value: locator, color }).catch(() => {})
  }
}

function paintText() {
  if (text) paintMarks(text.firstElementChild, text.firstElementChild, marks)
}

on('marks', async ({ marks: next }) => {
  const old = marks
  marks = next
  if (text) return paintText()
  if (!view) return
  for (const { locator } of old) {
    if (locator?.startsWith('epubcfi(')) await view.deleteAnnotation({ value: locator }).catch(() => {})
  }
  await drawMarks()
})

function onBookClick(doc, e) {
  if (e.target.closest?.('a[href]')) return
  try {
    const hit = wordAt(doc, e.clientX, e.clientY)
    const block = hit && (hit.range.startContainer.parentElement?.closest('p, li, blockquote, dd, td, h1, h2, h3, h4, h5, h6, div') ?? doc.body)
    const sentence = hit && sentenceAround(block, hit.range)
    const [locator] = view.renderer.getContents().find(x => x.doc === doc)?.overlayer?.hitTest({ x: e.clientX, y: e.clientY }) ?? []
    const mark = locator && marks.find(m => m.locator === locator)
    if (mark) {
      clearMark()
      post({ type: 'mark', id: mark.id, word: hit?.word ?? null, sentence })
      return
    }
    if (hit) {
      markRange(hit.range)
      post({ type: 'word', word: hit.word, sentence, page: bookPage(), locator: last?.cfi ?? null })
      return
    }
    clearMark()
    // Toque nas bordas vira a página; no meio, não faz nada.
    const frame = doc.defaultView?.frameElement
    const x = e.clientX + (frame ? frame.getBoundingClientRect().left : 0)
    // A troca de capítulo destrói o iframe deste toque: navega fora do evento.
    if (x < window.innerWidth * 0.28) setTimeout(() => view.goLeft())
    else if (x > window.innerWidth * 0.72) setTimeout(() => view.goRight())
    else post({ type: 'tap' })
  } catch (err) {
    reportError(err)
  }
}

// ---------- Texto simples (TXT) ----------

function decodeText(bytes) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder('windows-1252').decode(bytes)
  }
}

function openText(bytes, locator) {
  const raw = decodeText(bytes).replace(/\r\n?/g, '\n').replace(/^﻿/, '')
  text = document.createElement('div')
  text.id = 'txt'
  const article = document.createElement('article')
  // Parágrafos separados por linha em branco; quebras simples (texto "duro" do Gutenberg) viram espaço.
  for (const para of raw.split(/\n\s*\n/)) {
    const t = para.replace(/\s*\n\s*/g, ' ').trim()
    if (!t) continue
    const p = document.createElement('p')
    p.textContent = t
    article.append(p)
  }
  text.append(article)
  document.body.append(text)
  applyBookStyles()
  addFontsTo(document)
  const frac = parseFloat(String(locator ?? '').replace(/^txt:/, ''))
  requestAnimationFrame(() => {
    if (frac > 0) text.scrollTop = frac * (text.scrollHeight - text.clientHeight)
    reportText()
  })
  let pending = 0
  text.addEventListener('scroll', () => {
    if (pending) return
    pending = setTimeout(() => {
      pending = 0
      reportText()
    }, 250)
  })
  text.addEventListener('click', e => {
    const hit = wordAt(document, e.clientX, e.clientY)
    const mark = markAt(article, e.clientX, e.clientY)
    if (mark) {
      clearMark()
      post({ type: 'mark', id: mark.id, word: hit?.word ?? null, sentence: hit ? sentenceAround(hit.range.startContainer.parentElement?.closest('p'), hit.range) : null })
      return
    }
    if (!hit) {
      clearMark()
      post({ type: 'tap' })
      return
    }
    const block = hit.range.startContainer.parentElement?.closest('p') ?? text
    const sentence = sentenceAround(block, hit.range)
    markRange(hit.range)
    const max = text.scrollHeight - text.clientHeight
    post({ type: 'word', word: hit.word, sentence, page: textPage().page, locator: `txt:${(max > 0 ? text.scrollTop / max : 0).toFixed(5)}` })
  })
  watchSelection(document, range => {
    const quote = quoteOf(article, range)
    if (!quote) return null
    const max = text.scrollHeight - text.clientHeight
    // um respiro acima do trecho, para ele não abrir colado no topo
    const top = text.scrollTop + range.getBoundingClientRect().top - text.clientHeight * 0.2
    const frac = max > 0 ? Math.min(1, Math.max(0, top / max)) : 0
    return { text: quote.text, page: textPage().page, locator: `txt:${frac.toFixed(5)}#${quote.offset}` }
  })
  // Letra, largura ou fonte nova mudam as linhas de lugar.
  new ResizeObserver(paintText).observe(article)
  post({ type: 'opened', toc: [], reflowable: true, title: null, author: null })
}

function textPage() {
  const h = Math.max(1, text.clientHeight)
  return { page: Math.floor(text.scrollTop / h) + 1, pageCount: Math.max(1, Math.ceil(text.scrollHeight / h)) }
}

function reportText() {
  const max = text.scrollHeight - text.clientHeight
  const progress = max > 0 ? Math.min(1, text.scrollTop / max) : 1
  const { page, pageCount } = textPage()
  post({ type: 'relocate', locator: `txt:${progress.toFixed(5)}`, progress, page, pageCount, chapter: null })
}

function applyTextStyles() {
  const s = settings ?? {}
  const theme = THEMES[s.theme] ?? THEMES.light
  Object.assign(text.style, {
    background: theme.bg,
    color: theme.fg,
    fontSize: `${Math.round(18 * (s.size ?? 100) / 100)}px`,
    lineHeight: String(LINE_HEIGHTS[s.lineHeight] ?? LINE_HEIGHTS.normal),
    textAlign: s.justify ? 'justify' : 'start',
    fontFamily: FAMILIES[s.font] ?? FAMILIES.literata,
  })
}

// ---------- Comandos do app ----------

on('settings', ({ settings: s }) => {
  settings = s
  addFontsTo(document)
  applyBookStyles()
})
on('fontsReady', () => {
  addFontsTo(document)
  for (const { doc } of view?.renderer?.getContents?.() ?? []) addFontsTo(doc)
})
// Texto do livro para a busca "Em outros contextos" (uma vez por livro).
on('extractText', async () => {
  if (text) return extractPlainText()
  if (!view?.book || view.isFixedLayout) return post({ type: 'textDone' })
  const book = view.book
  // capítulo de cada seção, pelo sumário
  const labels = new Map()
  for (const it of flatToc(book.toc)) {
    try {
      const [id] = book.splitTOCHref?.(it.id) ?? []
      const i = book.sections.findIndex(s => s.id === id)
      if (i >= 0 && !labels.has(i)) labels.set(i, it.label)
    } catch {
      // item do sumário sem seção correspondente
    }
  }
  let last = null
  for (let i = 0; i < book.sections.length; i++) {
    const s = book.sections[i]
    if (s.linear === 'no' || !s.createDocument) continue
    try {
      const doc = await s.createDocument()
      const body = (doc.body?.textContent ?? doc.documentElement?.textContent ?? '').trim()
      if (labels.has(i)) last = labels.get(i)
      if (body) post({ type: 'text', chunks: [{ page: i + 1, locator: `section:${i}`, label: labels.get(i) ?? last, text: body }] })
    } catch {
      // seção que não abre: segue
    }
    await new Promise(r => setTimeout(r, 0))
  }
  post({ type: 'textDone' })
})

function extractPlainText() {
  const paras = [...text.querySelectorAll('p')].map(p => p.textContent ?? '')
  const total = paras.reduce((a, p) => a + p.length, 0) || 1
  let at = 0
  let page = 1
  let buf = ''
  const chunks = []
  for (const p of paras) {
    if (buf.length + p.length > 2500 && buf) {
      chunks.push({ page, locator: `txt:${(at / total).toFixed(5)}`, label: null, text: buf })
      at += buf.length
      page++
      buf = ''
    }
    buf += (buf ? '\n' : '') + p
  }
  if (buf) chunks.push({ page, locator: `txt:${(at / total).toFixed(5)}`, label: null, text: buf })
  for (let i = 0; i < chunks.length; i += 20) post({ type: 'text', chunks: chunks.slice(i, i + 20) })
  post({ type: 'textDone' })
}

on('next', () => {
  if (view) return view.goRight()
  if (text) text.scrollBy({ top: text.clientHeight * 0.9, behavior: 'smooth' })
})
on('prev', () => {
  if (view) return view.goLeft()
  if (text) text.scrollBy({ top: -text.clientHeight * 0.9, behavior: 'smooth' })
})
on('goStart', () => {
  if (view) return view.goToFraction(0)
  if (text) text.scrollTop = 0
})
on('goToc', ({ id }) => view?.goTo(id))
on('goLocator', ({ locator }) => {
  const section = /^section:(\d+)$/.exec(locator)
  if (view) return section ? view.goTo(Number(section[1])) : view.goTo(locator)
  if (text) {
    const frac = parseFloat(String(locator).replace(/^txt:/, ''))
    if (frac >= 0) text.scrollTop = frac * (text.scrollHeight - text.clientHeight)
  }
})

void fonts
post({ type: 'ready' })
