// Limpeza das seções de um e-book antes de virarem documento no leitor.
//
// A barreira principal é a CSP da página (só o script dela roda, pelo hash; os
// iframes blob: dos capítulos herdam a política). Isto é a segunda: o livro não
// é confiável, então <script>, handlers on* e links javascript: saem antes de o
// capítulo existir. Também sai o que abre outro documento por dentro (iframe,
// object, embed), que o leitor não usa.

const MARKUP_TYPES = new Set(['application/xhtml+xml', 'text/html', 'image/svg+xml'])
const REMOVED_ELEMENTS = 'script, iframe, frame, frameset, object, embed, base'
const URL_ATTRIBUTES = ['href', 'src', 'action', 'formaction', 'xlink:href', 'data']
const DANGEROUS_URL = /^\s*(javascript|vbscript|data:text\/html)\s*:?/i

export function sanitizeMarkup(source, type) {
  if (typeof source !== 'string' || !MARKUP_TYPES.has(type)) return source
  const doc = new DOMParser().parseFromString(source, type)
  if (doc.querySelector('parsererror')) return source
  for (const el of doc.querySelectorAll(REMOVED_ELEMENTS)) el.remove()
  for (const el of doc.querySelectorAll('*')) {
    for (const attr of [...el.attributes]) {
      const name = attr.name.toLowerCase()
      if (name.startsWith('on')) el.removeAttribute(attr.name)
      else if (URL_ATTRIBUTES.includes(name) && DANGEROUS_URL.test(attr.value)) el.removeAttribute(attr.name)
    }
  }
  if (type === 'text/html') return '<!DOCTYPE html>' + doc.documentElement.outerHTML
  return new XMLSerializer().serializeToString(doc)
}

/** Liga a limpeza ao carregador do foliate-js (evento `data` de cada recurso). */
export function sanitizeBook(book) {
  book.transformTarget?.addEventListener('data', ({ detail }) => {
    if (!MARKUP_TYPES.has(detail.type)) return
    const type = detail.type
    detail.data = Promise.resolve(detail.data).then(data => sanitizeMarkup(data, type))
  })
}
