// Gera as páginas públicas do Pinha Book em site/dist: node site/build.mjs
// O endereço final entra por SITE_URL (padrão abaixo). Política e termos saem de
// PRIVACIDADE.md e TERMOS.md, na raiz: mudou um deles, gere e publique de novo.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { CONTACT, SLUGS, TEXT } from './content.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const dist = join(here, 'dist')
const SITE_URL = (process.env.SITE_URL ?? 'https://pinha.studioaraucaria.com').replace(/\/$/, '')
const LOCALES = Object.keys(TEXT)
const PAGES = ['home', 'privacy', 'terms', 'deletion', 'support']

const escape = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const path = (locale, page) => ['', ...(locale === 'pt-BR' ? [] : [locale]), SLUGS[locale][page]].filter((p, i) => i === 0 || p).join('/') + '/'
const mailto = (subject, body) => `mailto:${CONTACT}?subject=${encodeURIComponent(subject)}${body ? `&body=${encodeURIComponent(body)}` : ''}`

// ---------- Markdown (só o que os dois documentos usam) ----------

const inline = s =>
  escape(s)
    .replace(/&lt;(https?:[^&]+)&gt;/g, '<a href="$1">$1</a>')
    .replace(/\[([^\]]+)\]\(((?:https?|mailto):[^)]+)\)/g, '<a href="$2">$1</a>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|\s)_([^_]+)_(?=\s|$)/g, '$1<em>$2</em>')

function markdown(source) {
  const html = []
  for (const block of source.trim().split(/\n{2,}/)) {
    const lines = block.split('\n')
    const heading = /^(#{1,3}) (.+)$/.exec(lines[0])
    if (heading) {
      html.push(`<h${heading[1].length}>${inline(heading[2])}</h${heading[1].length}>`)
      if (lines.length > 1) html.push(markdown(lines.slice(1).join('\n')))
    } else if (lines.every(l => l.startsWith('- '))) html.push(`<ul>${lines.map(l => `<li>${inline(l.slice(2))}</li>`).join('')}</ul>`)
    else if (/^(\||>|```|\d+\. |- )/.test(lines[0])) throw new Error(`Markdown sem suporte: ${lines[0]}`)
    else html.push(`<p>${inline(lines.join(' '))}</p>`)
  }
  return html.join('\n')
}

/** Cada arquivo tem os três idiomas, separados por `---`, na mesma ordem do app. */
function legal(file) {
  const parts = readFileSync(join(here, '..', file), 'utf8').replace(/\r\n/g, '\n').split('\n---\n')
  if (parts.length !== LOCALES.length) throw new Error(`${file}: esperava ${LOCALES.length} idiomas, achei ${parts.length}`)
  return Object.fromEntries(LOCALES.map((l, i) => [l, parts[i].trim()]))
}
const LEGAL = { privacy: legal('PRIVACIDADE.md'), terms: legal('TERMOS.md') }

// ---------- Páginas ----------

const list = (tag, items) => `<${tag}>${items.map(i => `<li>${escape(i)}</li>`).join('')}</${tag}>`

const BODY = {
  home: (locale, t) => `
<section class="hero"><div class="wrap">
  <h1>${escape(t.home.heading)}</h1>
  <p class="hand">${escape(t.home.hand)}</p>
  <p class="lead">${escape(t.home.lead)}</p>
  <p class="status">${escape(t.home.status)}</p>
</div></section>
<section class="wrap features">${t.home.sections.map(([h, p]) => `<div><h2>${escape(h)}</h2><p>${escape(p)}</p></div>`).join('')}</section>
<section class="closing"><div class="wrap">
  <img src="/assets/img/reader.jpg" width="900" height="900" alt="" loading="lazy">
  <div><h2>${escape(t.home.closing)}</h2><p>${escape(t.home.closingText)}</p>
  <p><a class="button" href="${path(locale, 'privacy')}">${escape(t.home.closingLink)}</a></p></div>
</div></section>`,
  privacy: locale => `<article class="wrap prose">${markdown(LEGAL.privacy[locale])}</article>`,
  terms: locale => `<article class="wrap prose">${markdown(LEGAL.terms[locale])}</article>`,
  deletion: (_locale, t) => {
    const d = t.deletion
    return `<article class="wrap prose">
<h1>${escape(d.title)}</h1>
<p class="lead">${escape(d.intro)}</p>
<h2>${escape(d.byEmail)}</h2>
<p>${escape(d.byEmailText)}</p>
<p><a class="button" href="${escape(mailto(d.subject, d.body))}">${escape(d.button)}</a></p>
<p>${escape(d.orWrite)} <a href="mailto:${CONTACT}">${CONTACT}</a>.</p>
<h2>${escape(d.byApp)}</h2>
${list('ol', d.steps)}
<h2>${escape(d.gone)}</h2>
${list('ul', d.goneItems)}
<h2>${escape(d.kept)}</h2>
${list('ul', d.keptItems)}
<h2>${escape(d.subscription)}</h2>
<p>${escape(d.subscriptionText)}</p>
<h2>${escape(d.dataOnly)}</h2>
<p>${escape(d.dataOnlyText)}</p>
</article>`
  },
  support: (_locale, t) => {
    const s = t.support
    return `<article class="wrap prose">
<h1>${escape(s.title)}</h1>
<p class="lead">${escape(s.intro)}</p>
<p><a class="button" href="${escape(mailto(s.subject))}">${escape(s.button)}</a></p>
<p>${escape(t.deletion.orWrite)} <a href="mailto:${CONTACT}">${CONTACT}</a>.</p>
${s.questions.map(([q, a]) => `<h2>${escape(q)}</h2>\n<p>${escape(a)}</p>`).join('\n')}
</article>`
  },
}

function head(locale, page, t) {
  if (page === 'privacy' || page === 'terms') {
    const title = /^# (.+)$/m.exec(LEGAL[page][locale])[1].replace(' — ', ' · ')
    return { title, description: title }
  }
  const { title, description } = t[page]
  return { title: title.includes('Pinha Book') ? title : `${title} · Pinha Book`, description }
}

function render(locale, page) {
  const t = TEXT[locale]
  const { title, description } = head(locale, page, t)
  const nav = PAGES.slice(1).map(p => `<a href="${path(locale, p)}"${p === page ? ' aria-current="page"' : ''}>${escape(t.nav[p])}</a>`).join('')
  const languages = LOCALES.map(l => `<a href="${path(l, page)}" hreflang="${l}" lang="${l}"${l === locale ? ' aria-current="true"' : ''}>${TEXT[l].language}</a>`).join('')
  return `<!doctype html>
<html lang="${locale}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escape(title)}</title>
<meta name="description" content="${escape(description)}">
<link rel="canonical" href="${SITE_URL}${path(locale, page)}">
${LOCALES.map(l => `<link rel="alternate" hreflang="${l}" href="${SITE_URL}${path(l, page)}">`).join('\n')}
<meta property="og:title" content="${escape(title)}">
<meta property="og:description" content="${escape(description)}">
<meta property="og:image" content="${SITE_URL}/assets/img/social.jpg">
<meta name="theme-color" content="#2C4F3B">
<link rel="icon" href="/assets/img/favicon.png">
<link rel="apple-touch-icon" href="/assets/img/icon-180.png">
<link rel="stylesheet" href="/assets/style.css">
</head>
<body class="${page}">
<a class="skip" href="#main">${escape(t.skip)}</a>
<header><div class="wrap">
  <a class="brand" href="${path(locale, 'home')}"><img src="/assets/img/symbol.png" width="40" height="40" alt="">Pinha Book</a>
  <nav aria-label="${escape(t.navLabel)}">${nav}</nav>
</div></header>
<main id="main">${BODY[page](locale, t)}</main>
<footer><div class="wrap">
  <p>${escape(t.madeBy)} <a href="mailto:${CONTACT}">${CONTACT}</a></p>
  <nav aria-label="${escape(t.languageLabel)}">${languages}</nav>
</div></footer>
</body>
</html>
`
}

rmSync(dist, { recursive: true, force: true })
cpSync(join(here, 'assets'), join(dist, 'assets'), { recursive: true })
for (const locale of LOCALES)
  for (const page of PAGES) {
    const dir = join(dist, path(locale, page))
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'index.html'), render(locale, page))
  }
const urls = LOCALES.flatMap(l => PAGES.map(p => `<url><loc>${SITE_URL}${path(l, p)}</loc></url>`)).join('')
writeFileSync(join(dist, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>\n`)
writeFileSync(join(dist, 'robots.txt'), `User-agent: *\nAllow: /\nSitemap: ${SITE_URL}/sitemap.xml\n`)
console.log(`${LOCALES.length * PAGES.length} páginas em site/dist, para ${SITE_URL}`)
