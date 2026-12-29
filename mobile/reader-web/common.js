// Código comum às duas páginas de leitura (PDF e e-books) que rodam dentro da
// WebView do app. Conversa com o React Native por mensagens JSON:
//   app → página: window.__pinha.receive({ type, ... })  (via injectJavaScript)
//   página → app: window.ReactNativeWebView.postMessage(JSON)
// O livro chega em pedaços base64 (begin → chunk… → end), porque a página não
// tem acesso direto aos arquivos do app.

export function post(msg) {
  window.ReactNativeWebView?.postMessage(JSON.stringify(msg))
}

export function reportError(e) {
  post({ type: 'error', message: String(e?.message ?? e) })
}

window.addEventListener('error', e => reportError(e.error ?? e.message))
// Erros que as bibliotecas só escrevem no console também vão para o log do app.
const consoleError = console.error.bind(console)
console.error = (...args) => {
  consoleError(...args)
  post({ type: 'error', message: args.map(a => String(a?.stack ?? a?.message ?? a)).join(' ').slice(0, 800) })
}
window.addEventListener('unhandledrejection', e => reportError(e.reason))

const handlers = {}
export function on(type, fn) {
  handlers[type] = fn
}

let incoming = null
window.__pinha = {
  receive(msg) {
    try {
      if (msg.type === 'begin') {
        incoming = { ...msg, parts: new Array(msg.chunks) }
        return
      }
      if (msg.type === 'chunk') {
        incoming.parts[msg.i] = base64ToBytes(msg.b64)
        return
      }
      if (msg.type === 'end') {
        const bytes = concat(incoming.parts)
        const file = { name: incoming.name, format: incoming.format, bytes }
        incoming = null
        Promise.resolve(handlers.open?.({ ...msg, file })).catch(reportError)
        return
      }
      Promise.resolve(handlers[msg.type]?.(msg)).catch(reportError)
    } catch (e) {
      reportError(e)
    }
  },
}

export function base64ToBytes(b64) {
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

function concat(parts) {
  const size = parts.reduce((a, p) => a + p.length, 0)
  const out = new Uint8Array(size)
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

// ---------- Temas de leitura (mesmos valores do app) ----------

// Cores dos trechos marcados (as mesmas de MARK_COLORS, em src/theme/tokens.ts).
const LIGHT_MARKS = { yellow: '#F9D98A', green: '#C5D6BA', pink: '#F7C6C8' }
const DARK_MARKS = { yellow: '#6B5414', green: '#3B5A40', pink: '#74404A' }

export const THEMES = {
  light: { bg: '#F6EEE3', fg: '#161513', link: '#B04A10', mark: 'rgba(249, 217, 138, 0.85)', dark: false, marks: LIGHT_MARKS },
  sepia: { bg: '#EFDFC4', fg: '#3E2A1C', link: '#B04A10', mark: 'rgba(226, 90, 16, 0.28)', dark: false, marks: LIGHT_MARKS },
  dark: { bg: '#14221B', fg: '#F6EEE3', link: '#F2A06B', mark: 'rgba(107, 84, 20, 0.85)', dark: true, marks: DARK_MARKS },
  contrast: { bg: '#000000', fg: '#FFE14D', link: '#9AD7FF', mark: 'rgba(255, 255, 255, 0.35)', dark: true, marks: DARK_MARKS },
}

export const LINE_HEIGHTS = { compact: 1.35, normal: 1.6, wide: 1.9 }

// Fontes enviadas pelo app (bytes da fonte), aplicadas em cada documento.
export const fonts = new Map() // família → ArrayBuffer
on('font', ({ family, b64 }) => {
  fonts.set(family, base64ToBytes(b64).buffer)
})

/** Registra as fontes já recebidas num documento (o principal ou um iframe do livro). */
export function addFontsTo(doc) {
  const win = doc.defaultView
  if (!win?.FontFace) return
  doc.__pinhaFonts ??= new Set()
  for (const [family, buffer] of fonts) {
    if (doc.__pinhaFonts.has(family)) continue
    try {
      const face = new win.FontFace(family, buffer.slice(0))
      doc.fonts.add(face)
      face.load().catch(() => {})
      doc.__pinhaFonts.add(family)
    } catch {
      // fonte inválida: o texto cai na fonte padrão
    }
  }
}

// ---------- Palavra tocada ----------

const WORD = /[\p{L}\p{M}]+(?:['’\-][\p{L}\p{M}]+)*/gu

/** Palavra sob o ponto (x, y) do documento, ou null se o toque caiu fora do texto. */
export function wordAt(doc, x, y) {
  let node = null
  let offset = 0
  if (doc.caretRangeFromPoint) {
    const r = doc.caretRangeFromPoint(x, y)
    if (r) {
      node = r.startContainer
      offset = r.startOffset
    }
  } else if (doc.caretPositionFromPoint) {
    const p = doc.caretPositionFromPoint(x, y)
    if (p) {
      node = p.offsetNode
      offset = p.offset
    }
  }
  if (!node || node.nodeType !== 3) return null
  const text = node.textContent ?? ''
  for (const m of text.matchAll(WORD)) {
    const start = m.index
    const end = start + m[0].length
    if (offset < start || offset > end) continue
    const range = doc.createRange()
    range.setStart(node, start)
    range.setEnd(node, end)
    // caretRangeFromPoint "gruda" no texto mais próximo: confere se o dedo está mesmo em cima
    const hit = [...range.getClientRects()].some(
      rc => x >= rc.left - 6 && x <= rc.right + 6 && y >= rc.top - 6 && y <= rc.bottom + 6,
    )
    return hit ? { word: m[0], range } : null
  }
  return null
}

/** Frase em volta da palavra, montada a partir do texto do bloco. */
export function sentenceAround(container, range) {
  if (!container) return null
  const doc = container.ownerDocument
  const walker = doc.createTreeWalker(container, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT)
  let full = ''
  let idx = -1
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n.nodeType === 1) {
      if (n.tagName === 'BR') full += ' '
      continue
    }
    if (n === range.startContainer) idx = full.length + range.startOffset
    full += n.textContent ?? ''
  }
  if (idx < 0) return null
  const start = full.slice(0, idx).search(/[^.!?]*$/)
  const endRel = full.slice(idx).search(/[.!?](\s|$)/)
  const end = endRel < 0 ? full.length : idx + endRel + 1
  let s = full
    .slice(start, end)
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(chapter|letter|cap[ií]tulo|part|parte)\s+[\divxlc]+\.?\s+/i, '')
  if (s.length > 420) {
    const local = idx - start
    s = '…' + s.slice(Math.max(0, local - 200), local + 200).trim() + '…'
  }
  return s || null
}

// ---------- Destaque da palavra consultada ----------

let marked = null
export function markRange(range) {
  clearMark()
  try {
    const mark = range.startContainer.ownerDocument.createElement('mark')
    mark.className = 'pinha-word'
    range.surroundContents(mark)
    marked = mark
  } catch {
    marked = null
  }
}

export function clearMark() {
  const m = marked
  marked = null
  if (!m?.parentNode) return
  const parent = m.parentNode
  while (m.firstChild) parent.insertBefore(m.firstChild, m)
  parent.removeChild(m)
  parent.normalize()
}
on('clearMark', clearMark)

// ---------- Trechos marcados ----------

/** Cores do tema para as marcas. No escuro elas clareiam o fundo em vez de escurecer o texto. */
export function applyMarkColors(theme) {
  const { style } = document.documentElement
  for (const [name, color] of Object.entries(theme.marks)) style.setProperty(`--mark-${name}`, color)
  style.setProperty('--mark-blend', theme.dark ? 'screen' : 'multiply')
}

const SELECTION_DELAY = 300
const selectable = new Set()

/** Avisa o app do trecho selecionado em `doc`: `read(range)` devolve { text, page, locator } ou null. */
export function watchSelection(doc, read) {
  selectable.add(doc)
  let timer = 0
  let active = false
  let dismissing = false
  const current = () => {
    const sel = doc.getSelection()
    return sel && !sel.isCollapsed && sel.rangeCount ? sel.getRangeAt(0) : null
  }
  doc.addEventListener('selectionchange', () => {
    clearTimeout(timer)
    timer = setTimeout(() => {
      const range = current()
      let quote = null
      try {
        if (range) clearMark()
        quote = range && read(range)
      } catch (e) {
        reportError(e)
      }
      if (quote) post({ type: 'selection', ...quote })
      else if (active) post({ type: 'deselect' })
      active = !!quote
    }, SELECTION_DELAY)
  })
  // O toque que desfaz a seleção só faz isso: não abre o dicionário nem vira a página.
  doc.addEventListener('pointerdown', () => (dismissing = !!current()), true)
  doc.addEventListener(
    'click',
    e => {
      if (!dismissing) return
      dismissing = false
      e.preventDefault()
      e.stopImmediatePropagation()
      doc.getSelection()?.removeAllRanges()
    },
    true,
  )
}

on('clearSelection', () => {
  for (const doc of selectable) {
    // capítulo que já saiu da tela
    if (doc.defaultView) doc.getSelection()?.removeAllRanges()
    else selectable.delete(doc)
  }
})

// ---------- Teclado (tablet com teclado, Chromebook, iPad) ----------

/** Setas, Page Up/Down e espaço viram a página — como no desktop. */
export function keyNav(doc, next, prev) {
  doc.addEventListener('keydown', e => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return
    const k = e.key
    if (k === 'ArrowRight' || k === 'PageDown' || (k === ' ' && !e.shiftKey)) next()
    else if (k === 'ArrowLeft' || k === 'PageUp' || (k === ' ' && e.shiftKey)) prev()
    else return
    e.preventDefault()
    post({ type: 'tap' })
  })
}

/** Janela larga e deitada (≥ 840 de largura): cabe uma página dupla, como num livro aberto. */
export function wideSpread() {
  return window.innerWidth >= 840 && window.innerWidth > window.innerHeight
}
