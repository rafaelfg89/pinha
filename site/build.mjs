// Gera as páginas públicas do Pinha Book em site/dist: node site/build.mjs
// O endereço final entra por SITE_URL (padrão abaixo). Política e termos saem de
// PRIVACIDADE.md e TERMOS.md, na raiz: mudou um deles, gere e publique de novo.
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ACCOUNT_OPEN, ACCOUNT_PATH, CLUBS_OPEN, PRICES, SALES_OPEN, STORE_LINKS } from './config.mjs'
import { CONTACT, SLUGS, TEXT } from './content.mjs'
import { closingScene, heroScene, hills, SYMBOLS } from './scenery.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const dist = join(here, 'dist')
const SITE_URL = (process.env.SITE_URL ?? 'https://pinha.studioaraucaria.com').replace(/\/$/, '')
const LOCALES = Object.keys(TEXT)
const PAGES = ['home', 'plans', 'download', 'privacy', 'terms', 'deletion', 'support']
/** Estas têm a paisagem, os cartões e o rodapé grande. As outras são só texto. */
const SHOWCASE = ['home', 'plans', 'download']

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

const money = cents => `R$ ${(cents / 100).toFixed(2).replace('.', ',')}`
const button = (href, label, kind = 'ink') => `<a class="button button--${kind}" href="${escape(href)}">${escape(label)}</a>`
/** O trecho entre *asteriscos* ganha a cor e o traço da marca. */
const emphasis = s => escape(s).replace(/\*([^*]+)\*/, '<em>$1</em>')
const picture = (name, width, height, className = '') => `<img${className ? ` class="${className}"` : ''} src="/assets/img/${name}.webp" width="${width}" height="${height}" alt="" loading="lazy">`

const ICONS = {
  check: '<path d="M20 6 9 17l-5-5"/>',
  menu: '<path d="M4 5h16M4 12h16M4 19h16"/>',
  card: '<rect width="20" height="14" x="2" y="5" rx="2"/><path d="M2 10h20M6 14h2"/>',
  shield: '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/>',
  android: '<rect x="6" y="2" width="12" height="20" rx="2"/><path d="M12 18h.01"/>',
  windows: '<rect width="20" height="14" x="2" y="3" rx="2"/><path d="M8 21h8M12 17v4"/>',
}
const icon = name => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${ICONS[name]}</svg>`

const faq = items => `<div class="faq">${items.map(([q, a], i) => `<details${i === 0 ? ' open' : ''}><summary>${escape(q)}</summary><p>${escape(a)}</p></details>`).join('')}</div>`

function planCards(locale, t) {
  const { free, cloud } = t.plans
  const month = money(Math.round(PRICES.yearly / 12))
  const items = plan => [...plan.items, ...(CLUBS_OPEN ? [plan.clubItem] : [])].map(i => `<li>${icon('check')}${escape(i)}</li>`).join('')
  return `<div class="plans">
<div class="paper paper--blush"><article class="plan"><h3>${escape(free.name)}</h3><p class="plan__hand">${escape(free.hand)}</p><p class="plan__price"><strong>${free.price}</strong></p><p>${escape(free.note)}</p><ul>${items(free)}</ul>${button(path(locale, 'download'), free.button, 'line')}</article></div>
<div class="paper paper--butter paper--left"><article class="plan plan--cloud"><h3>${escape(cloud.name)}</h3><p class="plan__hand">${escape(cloud.hand)}</p><p class="plan__price"><strong>${money(PRICES.yearly)}</strong> ${escape(cloud.per)}</p><p>${escape(cloud.note.replace('{month}', month).replace('{monthly}', money(PRICES.monthly)))}</p><ul>${items(cloud)}</ul>${SALES_OPEN && ACCOUNT_OPEN ? button(`${ACCOUNT_PATH}subscribe`, cloud.button, 'ember') : `<p class="soon">${escape(cloud.soon)}</p>`}</article></div>
</div>`
}

const BODY = {
  home: (locale, t) => {
    const h = t.home
    const feature = ([title, text], image, height, paper) => `<li class="paper paper--${paper}"><article class="feature"><div class="feature__screen">${picture(image, 750, height)}</div><h3>${escape(title)}</h3><p>${escape(text)}</p></article></li>`
    return `
<section class="hero wrap">
  <div>
    <h1>${emphasis(h.heading)}</h1>
    <p class="hand">${escape(h.hand)}</p>
    <p class="lead">${escape(h.lead)}</p>
    <p class="actions">${button(path(locale, 'download'), h.cta)}${button(path(locale, 'plans'), h.seePlans, 'line')}</p>
    <p class="note">${escape(h.note)}</p>
  </div>
  ${heroScene(escape(h.sceneAlt))}
</section>
<div class="ribbon" aria-hidden="true"><div><ul>${[...h.ribbon, ...h.ribbon].map(r => `<li>${escape(r)}</li>`).join('')}</ul></div></div>
<section class="resume wrap">
  <div class="photo"><div class="photo__sheet">${picture('app-desktop-home', 1504, 956)}</div></div>
  <div><h2>${escape(h.resume[0])}</h2><p class="lead">${escape(h.resume[1])}</p></div>
</section>
<section class="wrap block">
  <h2 class="wide">${escape(h.featuresTitle)}</h2>
  <ul class="features">${feature(h.features[0], 'app-mobile-dictionary', 700, 'ember')}${feature(h.features[1], 'app-mobile-paper', 775, 'blush')}${feature(h.features[2], 'app-mobile-session', 775, 'butter')}</ul>
</section>
${hills('to-forest')}
<section class="forest"><div class="wrap devices">
  <div><h2>${escape(h.devices[0])}</h2><p class="lead">${escape(h.devices[1])}</p><p class="actions">${button(path(locale, 'plans'), h.seePlans, 'ember')}</p></div>
  <div class="devices__set"><div class="devices__desktop">${picture('app-desktop-reader', 1340, 838)}</div><div class="devices__phone">${picture('app-mobile-reader', 585, 1266)}</div><p class="sticky"><span>${escape(h.devices[2])}</span>${escape(h.devices[3])}</p></div>
</div></section>
${hills('to-paper')}
<section class="wrap block block--center"><h2>${escape(h.plansTitle)}</h2>${planCards(locale, t)}</section>
<section class="wrap block split"><div><h2>${escape(h.faqTitle)}</h2><p>${escape(h.faqContact)} <a href="mailto:${CONTACT}">${CONTACT}</a>.</p></div>${faq(h.faq)}</section>
<section class="wrap block"><div class="closing">${closingScene()}<div><h2>${escape(h.closing[0])}</h2><p class="hand">${escape(h.closing[1])}</p><p class="actions">${button(path(locale, 'download'), h.cta, 'ember')}</p></div></div></section>`
  },
  plans: (locale, t) => {
    const p = t.plans
    return `
<section class="wrap block block--center block--first"><h1>${escape(p.title)}</h1><p class="hand">${escape(p.hand)}</p>${planCards(locale, t)}
<ul class="perks">${p.perks.map(([title, text], i) => `<li><span>${icon(['card', 'shield', 'check'][i])}</span><div><strong>${escape(title)}</strong>${escape(text)}</div></li>`).join('')}</ul></section>
<section class="wrap block narrow"><h2>${escape(p.faqTitle)}</h2>${faq([...p.faq, ...(CLUBS_OPEN ? [p.clubFaq] : [])])}</section>`
  },
  download: (_locale, t) => {
    const d = t.download
    const open = Object.values(STORE_LINKS).some(Boolean)
    return `
<section class="wrap block split block--first"><div><h1>${escape(d.title)}</h1><p class="hand">${escape(d.hand)}</p><p class="lead">${escape(open ? d.lead : d.soonLead)}</p></div>
<ul class="stores">${Object.entries(d.stores).map(([id, [name, devices, label]]) => `<li>${icon(id)}<div><h2>${escape(name)}</h2><p>${escape(devices)}</p></div>${STORE_LINKS[id] ? button(STORE_LINKS[id], label) : `<p class="soon">${escape(d.soon)}</p>`}</li>`).join('')}</ul></section>`
  },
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
  const showcase = SHOWCASE.includes(page)
  const link = p => `<a href="${path(locale, p)}"${p === page ? ' aria-current="page"' : ''}>${escape(t.nav[p])}</a>`
  const signIn = ACCOUNT_OPEN ? `<a href="${ACCOUNT_PATH}"><strong>${escape(t.nav.signIn)}</strong></a>` : ''
  // As páginas de texto são as que as lojas e o app citam. Elas não levam aos planos:
  // o Google Play não aceita que o app chegue a uma página de compra, nem passando por outra.
  const nav = showcase
    ? `${link('download')}${link('plans')}${link('support')}${signIn}${button(path(locale, 'download'), t.home.cta)}`
    : ['support', 'privacy', 'terms', 'deletion'].map(link).join('')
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
<meta name="theme-color" content="#F6EEE3" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#14221B" media="(prefers-color-scheme: dark)">
<link rel="icon" href="/assets/img/favicon.png">
<link rel="apple-touch-icon" href="/assets/img/icon-180.png">
<link rel="preload" href="/assets/fonts/Fraunces-Black.woff" as="font" type="font/woff" crossorigin>
<link rel="stylesheet" href="/assets/style.css">${showcase ? '\n<link rel="stylesheet" href="/assets/showcase.css">' : ''}
</head>
<body class="${showcase ? 'showcase' : 'text'}">
${showcase ? SYMBOLS : ''}
<a class="skip" href="#main">${escape(t.skip)}</a>
<header><div class="wrap">
  <a class="brand" href="${path(locale, 'home')}"><img src="/assets/img/symbol.png" width="40" height="40" alt="">Pinha Book</a>
  <nav aria-label="${escape(t.navLabel)}">${nav}</nav>${showcase ? `
  <details class="menu"><summary aria-label="${escape(t.nav.menu)}">${icon('menu')}</summary><nav aria-label="${escape(t.nav.menu)}">${link('download')}${link('plans')}${link('support')}${signIn}</nav></details>` : ''}
</div></header>
<main id="main">${BODY[page](locale, t)}</main>
${showcase ? hills('to-forest', true) : ''}
<footer><div class="wrap">
${showcase ? `  <div class="footer__top"><div><a class="brand" href="${path(locale, 'home')}"><img src="/assets/img/symbol.png" width="44" height="44" alt="">Pinha Book</a><p class="hand">${escape(t.home.hand)}</p></div>
  <nav aria-label="${escape(t.navLabel)}"><div><h2>${escape(t.nav.product)}</h2>${link('download')}${link('plans')}${link('support')}</div><div><h2>${escape(t.nav.account)}</h2>${signIn}${link('deletion')}</div><div><h2>${escape(t.nav.rules)}</h2>${link('privacy')}${link('terms')}</div></nav></div>` : ''}
  <div class="footer__base"><p>${escape(t.madeBy)} <a href="mailto:${CONTACT}">${CONTACT}</a></p>
  <nav aria-label="${escape(t.languageLabel)}">${languages}</nav></div>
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
// A área da conta é gerada à parte (`npm run build` em account/) e publicada junto.
if (ACCOUNT_OPEN) {
  const account = join(here, '..', 'account', 'dist')
  if (!existsSync(account)) throw new Error('account/dist não existe: rode `npm run build` em account/ antes')
  cpSync(account, join(dist, ACCOUNT_PATH), { recursive: true })
}
const urls = LOCALES.flatMap(l => PAGES.map(p => `<url><loc>${SITE_URL}${path(l, p)}</loc></url>`)).join('')
writeFileSync(join(dist, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>\n`)
// Cabeçalhos de segurança das páginas públicas, para o LiteSpeed da Hostinger. As
// páginas não têm script, formulário nem nada de fora: só arquivos daqui. A área
// da conta traz o próprio `.htaccess` (account/vite.config.ts), que vale em /conta/.
const CSP = ["default-src 'none'", "img-src 'self'", "style-src 'self'", "font-src 'self'", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'"].join('; ')
writeFileSync(
  join(dist, '.htaccess'),
  `# Gerado por site/build.mjs. Não edite aqui.
<IfModule mod_headers.c>
  Header always set Content-Security-Policy "${CSP}"
  Header always set X-Content-Type-Options "nosniff"
  Header always set X-Frame-Options "DENY"
  Header always set Referrer-Policy "strict-origin-when-cross-origin"
  Header always set Permissions-Policy "camera=(), microphone=(), geolocation=(), payment=(), usb=()"
  Header always set Cross-Origin-Opener-Policy "same-origin"
${SITE_URL.startsWith('https://') ? '  Header always set Strict-Transport-Security "max-age=31536000"\n' : ''}</IfModule>
`,
)
writeFileSync(join(dist, 'robots.txt'), `User-agent: *\nAllow: /\nSitemap: ${SITE_URL}/sitemap.xml\n`)
console.log(`${LOCALES.length * PAGES.length} páginas em site/dist, para ${SITE_URL}`)
