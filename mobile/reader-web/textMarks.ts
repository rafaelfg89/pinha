/**
 * Acha e pinta na página os trechos marcados. O arquivo é o mesmo no Windows
 * (src/renderer/src/lib) e no celular (mobile/reader-web): mudou um, copie para o outro.
 *
 * Um trecho é reencontrado pelo próprio texto, sem contar espaços e quebras, que mudam entre
 * aparelhos e tamanhos de letra. O fim do ponto salvo ("12#345") diz em que caractere da página
 * ele começa e desempata quando a mesma frase aparece mais de uma vez.
 */

export interface TextMark {
  id: string
  text: string
  locator: string | null
  color: string
}

export interface Quote {
  text: string
  /** Caracteres (sem espaços) antes do trecho, contados desde o começo da raiz. */
  offset: number
}

/** Folga em relação ao teto de 5000 caracteres da conta. */
const MAX_QUOTE = 4000
const IGNORED = /[\s\u00ad]/
const ALL_IGNORED = /[\s\u00ad]+/g
const BREAKS = new Set(['BR', 'P', 'DIV', 'LI', 'TR', 'TD', 'BLOCKQUOTE', 'SECTION', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6'])
const LAYER = 'text-marks'

const compact = (s: string): string => s.replace(ALL_IGNORED, '')

/** Texto e posição do que está selecionado dentro de `root` (o que passar dele fica de fora). */
export function quoteOf(root: Element, range: Range): Quote | null {
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT)
  let text = ''
  let offset = 0
  let started = false
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n.nodeType !== Node.TEXT_NODE) {
      if (started && BREAKS.has(n.nodeName.toUpperCase())) text += ' '
      continue
    }
    const data = (n as Text).data
    if (!range.intersectsNode(n)) {
      if (started) break
      offset += compact(data).length
      continue
    }
    const from = n === range.startContainer ? range.startOffset : 0
    const to = n === range.endContainer ? range.endOffset : data.length
    if (!started) offset += compact(data.slice(0, from)).length
    started = true
    text += data.slice(from, to)
  }
  const clean = text.replace(/\u00ad/g, '').replace(/\s+/g, ' ').trim().slice(0, MAX_QUOTE).trim()
  return clean ? { text: clean, offset } : null
}

interface TextMap {
  nodes: Text[]
  starts: number[]
  all: string
}

function mapText(root: Element): TextMap {
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const map: TextMap = { nodes: [], starts: [], all: '' }
  const parts: string[] = []
  let length = 0
  for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
    const part = compact(n.data)
    if (!part) continue
    map.nodes.push(n)
    map.starts.push(length)
    parts.push(part)
    length += part.length
  }
  map.all = parts.join('')
  return map
}

/** Nó e posição do caractere de número `index` do texto sem espaços. */
function charAt(map: TextMap, index: number): { node: Text; at: number } {
  let low = 0
  let high = map.starts.length - 1
  while (low < high) {
    const middle = (low + high + 1) >> 1
    if (map.starts[middle] <= index) low = middle
    else high = middle - 1
  }
  const node = map.nodes[low]
  let left = index - map.starts[low]
  let at = 0
  for (; at < node.data.length; at++) {
    if (IGNORED.test(node.data[at])) continue
    if (left-- === 0) break
  }
  return { node, at }
}

function findQuote(map: TextMap, mark: TextMark): Range | null {
  const quote = compact(mark.text)
  if (!quote) return null
  const hint = Number(/#(\d+)$/.exec(mark.locator ?? '')?.[1] ?? 0)
  let best = -1
  for (let i = map.all.indexOf(quote); i >= 0; i = map.all.indexOf(quote, i + 1)) {
    if (best < 0 || Math.abs(i - hint) < Math.abs(best - hint)) best = i
    if (i > hint) break
  }
  if (best < 0) return null
  const start = charAt(map, best)
  const end = charAt(map, best + quote.length - 1)
  const range = start.node.ownerDocument.createRange()
  range.setStart(start.node, start.at)
  range.setEnd(end.node, end.at + 1)
  return range
}

interface Box {
  left: number
  top: number
  right: number
  bottom: number
}

/** Um retângulo por linha: os pedaços vizinhos se juntam, sem emendas mais escuras. */
function lineBoxes(range: Range): Box[] {
  const lines: Box[] = []
  for (const r of range.getClientRects()) {
    if (r.width < 0.5 || r.height < 0.5) continue
    const height = r.height
    const line = lines.find(
      (l) =>
        Math.min(l.bottom, r.bottom) - Math.max(l.top, r.top) > Math.min(height, l.bottom - l.top) * 0.5 &&
        r.left < l.right + height * 1.5 &&
        r.right > l.left - height * 1.5
    )
    if (!line) {
      lines.push({ left: r.left, top: r.top, right: r.right, bottom: r.bottom })
      continue
    }
    line.left = Math.min(line.left, r.left)
    line.top = Math.min(line.top, r.top)
    line.right = Math.max(line.right, r.right)
    line.bottom = Math.max(line.bottom, r.bottom)
  }
  return lines
}

/**
 * Pinta as marcas numa camada dentro de `host` (a página), antes de `before`. As medidas vão em
 * porcentagem: o zoom estica a camada junto com a página até a próxima pintura.
 */
export function paintMarks(host: HTMLElement, root: Element, marks: TextMark[], before: Element | null = null): void {
  host.querySelector(`:scope > .${LAYER}`)?.remove()
  if (!marks.length) return
  const area = host.getBoundingClientRect()
  if (!area.width || !area.height) return
  const map = mapText(root)
  const layer = host.ownerDocument.createElement('div')
  layer.className = LAYER
  layer.setAttribute('aria-hidden', 'true')
  for (const mark of marks) {
    const range = findQuote(map, mark)
    if (!range) continue
    for (const box of lineBoxes(range)) {
      const el = host.ownerDocument.createElement('div')
      el.dataset.mark = mark.id
      el.dataset.color = mark.color
      el.style.left = `${((box.left - area.left) / area.width) * 100}%`
      el.style.top = `${((box.top - area.top) / area.height) * 100}%`
      el.style.width = `${((box.right - box.left) / area.width) * 100}%`
      el.style.height = `${((box.bottom - box.top) / area.height) * 100}%`
      layer.append(el)
    }
  }
  if (layer.childElementCount) host.insertBefore(layer, before)
}

/** Marca sob o ponto da janela, a de cima primeiro. */
export function markAt(host: Element, x: number, y: number): { id: string; box: DOMRect } | null {
  const boxes = [...host.querySelectorAll<HTMLElement>(`:scope > .${LAYER} > div`)].reverse()
  for (const el of boxes) {
    const box = el.getBoundingClientRect()
    if (x >= box.left && x <= box.right && y >= box.top && y <= box.bottom) return { id: el.dataset.mark!, box }
  }
  return null
}
