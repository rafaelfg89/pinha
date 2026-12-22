// Limpeza das seções de um e-book antes de virarem documento no leitor.
//
// A barreira principal é a CSP da página (só o script dela roda, pelo hash; os
// iframes blob: dos capítulos herdam a política). Isto é a segunda: o livro não
// é confiável, então <script>, handlers on* e links javascript: saem antes de o
// capítulo existir. Também sai o que abre outro documento por dentro (iframe,
// object, embed), que o leitor não usa.
//
// EPUB passa pelo gancho do foliate-js (`transformTarget`). MOBI, AZW3, FB2 e
// CBZ não têm esse gancho: cada seção é limpa quando carrega (`sanitizeSections`).

const MARKUP_TYPES = new Set(['application/xhtml+xml', 'text/html', 'image/svg+xml'])
const REMOVED_ELEMENTS = ['script', 'iframe', 'frame', 'frameset', 'object', 'embed', 'base']
const URL_ATTRIBUTES = ['href', 'src', 'action', 'formaction', 'xlink:href', 'data']
// O navegador ignora espaços e controles no meio do esquema ("java\nscript:"):
// a comparação é feita sem eles.
const INVISIBLE = /[\u0000- \u007f-\u009f]/g
const DANGEROUS_URL = /^(javascript:|vbscript:|data:text\/html|data:application\/xhtml\+xml)/i

/** O que sobra quando o markup não faz sentido: um documento vazio, nunca o original. */
const EMPTY = {
  'application/xhtml+xml': '<html xmlns="http://www.w3.org/1999/xhtml"><head></head><body></body></html>',
  'text/html': '<!DOCTYPE html><html><head></head><body></body></html>',
  'image/svg+xml': '<svg xmlns="http://www.w3.org/2000/svg"/>',
}

export const isDangerousUrl = value => DANGEROUS_URL.test(String(value).replace(INVISIBLE, ''))

function parse(source, type) {
  try {
    const doc = new DOMParser().parseFromString(source, type)
    return doc?.documentElement && !doc.getElementsByTagName('parsererror').length ? doc : null
  } catch {
    return null
  }
}

export function sanitizeMarkup(source, type) {
  if (typeof source !== 'string' || !MARKUP_TYPES.has(type)) return source
  let doc = parse(source, type)
  // XHTML com erro: lido como HTML, que tolera (o foliate faz o mesmo no AZW3). Se nem assim,
  // um documento vazio: o original nunca volta sem passar pela limpeza.
  if (!doc && type === 'application/xhtml+xml') doc = parse(source, 'text/html')
  if (!doc) return EMPTY[type]
  for (const name of REMOVED_ELEMENTS) {
    for (const el of Array.from(doc.getElementsByTagName(name))) el.parentNode?.removeChild(el)
  }
  for (const el of Array.from(doc.getElementsByTagName('*'))) {
    for (let i = el.attributes.length - 1; i >= 0; i--) {
      const attr = el.attributes.item(i)
      const name = attr.name.toLowerCase()
      if (name.startsWith('on')) el.removeAttribute(attr.name)
      else if (URL_ATTRIBUTES.includes(name) && isDangerousUrl(attr.value)) el.removeAttribute(attr.name)
    }
  }
  if (type === 'text/html' && typeof doc.documentElement.outerHTML === 'string') return '<!DOCTYPE html>' + doc.documentElement.outerHTML
  return new XMLSerializer().serializeToString(doc)
}

/** Liga a limpeza ao carregador do foliate-js: o gancho do EPUB ou, nos outros formatos, cada seção. */
export function sanitizeBook(book) {
  if (book.transformTarget) {
    book.transformTarget.addEventListener('data', ({ detail }) => {
      if (!MARKUP_TYPES.has(detail.type)) return
      const type = detail.type
      detail.data = Promise.resolve(detail.data).then(data => sanitizeMarkup(data, type))
    })
    return
  }
  sanitizeSections(book)
}

/**
 * MOBI, AZW3, FB2 e CBZ entregam cada seção como um endereço blob: já pronto. Aqui
 * o endereço é trocado por outro, com o mesmo conteúdo limpo, antes de o leitor abrir.
 */
export function sanitizeSections(book) {
  for (const section of book.sections ?? []) {
    if (typeof section?.load !== 'function') continue
    const load = section.load.bind(section)
    const unload = typeof section.unload === 'function' ? section.unload.bind(section) : null
    let clean = null
    section.load = () => {
      clean ??= Promise.resolve(load())
        .then(cleanSectionUrl)
        .catch(error => {
          clean = null
          throw error
        })
      return clean
    }
    if (unload) {
      section.unload = () => {
        const pending = clean
        clean = null
        pending?.then(url => URL.revokeObjectURL(url)).catch(() => {})
        return unload()
      }
    }
  }
}

async function cleanSectionUrl(url) {
  if (typeof url !== 'string' || !url.startsWith('blob:')) return 'about:blank'
  const blob = await (await fetch(url)).blob()
  // Sem tipo, o quadro trata como HTML: é assim que é limpo.
  const type = MARKUP_TYPES.has(blob.type) ? blob.type : blob.type ? null : 'text/html'
  if (!type) return url
  const markup = sanitizeMarkup(await blob.text(), type)
  return URL.createObjectURL(new Blob([markup], { type }))
}
