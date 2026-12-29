// Capturas da Microsoft Store: o app de verdade, com livros em domínio público feitos aqui mesmo.
//   npx electron-vite build
//   node scripts/store-screenshots.mjs [pt-BR|en|es]     sem idioma, faz os três ao mesmo tempo
// Saída: docs/loja/microsoft/telas-do-app/<idioma>/*.png. Perfil temporário; não fala com a API do Pinha Book.
// As páginas mostradas têm o trecho real de cada livro; as outras só dão tamanho a ele.
import { _electron as electron } from 'playwright-core'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const FOLDERS = { 'pt-BR': 'pt-BR', en: 'en-US', es: 'es-ES' }
const language = process.argv[2]

if (!language) {
  const codes = await Promise.all(
    Object.keys(FOLDERS).map(
      (l) => new Promise((done) => spawn(process.execPath, [fileURLToPath(import.meta.url), l], { stdio: 'inherit' }).on('exit', done))
    )
  )
  process.exit(codes.every((c) => c === 0) ? 0 : 1)
}
if (!FOLDERS[language]) throw new Error(`Idioma desconhecido: ${language}`)

const out = join(root, 'docs', 'loja', 'microsoft', 'telas-do-app', FOLDERS[language])
mkdirSync(out, { recursive: true })
const temp = mkdtempSync(join(tmpdir(), 'pinha-store-'))
const profile = join(temp, 'profile')

// ---------- Livros ----------
const sun = '<circle cx="300" cy="430" r="120"/>'
const BOOKS = [
  {
    title: 'Pride and Prejudice', author: 'Jane Austen', pages: 312, at: 14, colors: ['#7A2E3A', '#F3E3D0', '#E0A458'],
    art: '<path d="M300 300c70-90 190-30 150 70-25 62-95 105-150 150-55-45-125-88-150-150-40-100 80-160 150-70z"/>',
    heading: 'Chapter III',
    passage: [
      'Mr. Bingley was good-looking and gentlemanlike; he had a pleasant countenance, and easy, unaffected manners. His sisters were fine women, with an air of decided fashion. His brother-in-law, Mr. Hurst, merely looked the gentleman; but his friend Mr. Darcy soon drew the attention of the room by his fine, tall person, handsome features, noble mien, and the report which was in general circulation within five minutes after his entrance, of his having ten thousand a year.',
      'The gentlemen pronounced him to be a fine figure of a man, the ladies declared he was much handsomer than Mr. Bingley, and he was looked at with great admiration for about half the evening, till his manners gave a disgust which turned the tide of his popularity; for he was discovered to be proud, to be above his company, and above being pleased.'
    ],
    filler: ['It is a truth universally acknowledged, that a single man in possession of a good fortune, must be in want of a wife.', 'However little known the feelings or views of such a man may be on his first entering a neighbourhood, this truth is so well fixed in the minds of the surrounding families, that he is considered as the rightful property of some one or other of their daughters.']
  },
  {
    title: "Alice's Adventures in Wonderland", author: 'Lewis Carroll', pages: 128, at: 46, colors: ['#2F6B66', '#F7EBD3', '#F0B65A'],
    art: '<path d="M170 330h260v110a130 130 0 0 1-260 0z"/><path d="M430 350c80-10 80 110-10 110v-34c44 0 44-48 10-42z"/><rect x="140" y="590" width="320" height="22" rx="11"/>',
    heading: 'Down the Rabbit-Hole',
    passage: [
      'Alice was beginning to get very tired of sitting by her sister on the bank, and of having nothing to do: once or twice she had peeped into the book her sister was reading, but it had no pictures or conversations in it, “and what is the use of a book,” thought Alice “without pictures or conversations?”',
      'So she was considering in her own mind (as well as she could, for the hot day made her feel very sleepy and stupid), whether the pleasure of making a daisy-chain would be worth the trouble of getting up and picking the daisies, when suddenly a White Rabbit with pink eyes ran close by her.',
      'There was nothing so very remarkable in that; nor did Alice think it so very much out of the way to hear the Rabbit say to itself, “Oh dear! Oh dear! I shall be late!”'
    ],
    filler: ['The rabbit-hole went straight on like a tunnel for some way, and then dipped suddenly down, so suddenly that Alice had not a moment to think about stopping herself before she found herself falling down a very deep well.', 'Either the well was very deep, or she fell very slowly, for she had plenty of time as she went down to look about her and to wonder what was going to happen next.']
  },
  {
    title: 'Moby-Dick', author: 'Herman Melville', pages: 420, at: 22, colors: ['#1F3A55', '#EEF0E8', '#8FB8C9'],
    art: '<path d="M90 470c60-150 300-190 410-40 20-50 50-60 80-60-10 60-30 120-90 140-120 70-300 70-400-40z"/>',
    heading: 'Loomings',
    passage: [
      'Call me Ishmael. Some years ago—never mind how long precisely—having little or no money in my purse, and nothing particular to interest me on shore, I thought I would sail about a little and see the watery part of the world. It is a way I have of driving off the spleen and regulating the circulation.',
      'Whenever I find myself growing grim about the mouth; whenever it is a damp, drizzly November in my soul; whenever I find myself involuntarily pausing before coffin warehouses, and bringing up the rear of every funeral I meet; then, I account it high time to get to sea as soon as I can.'
    ],
    filler: ['There now is your insular city of the Manhattoes, belted round by wharves as Indian isles by coral reefs—commerce surrounds it with her surf. Right and left, the streets take you waterward.', 'There is nothing surprising in this. If they but knew it, almost all men in their degree, some time or other, cherish very nearly the same feelings towards the ocean with me.']
  },
  {
    title: 'Dom Casmurro', author: 'Machado de Assis', pages: 256, at: 5, colors: ['#C8643C', '#FBF0DC', '#5A2A1C'],
    art: `${sun}<path d="M80 560q110-70 220 0t220 0v40H80z"/>`,
    heading: 'Do título',
    passage: ['Uma noite destas, vindo da cidade para o Engenho Novo, encontrei no trem da Central um rapaz aqui do bairro, que eu conheço de vista e de chapéu.'],
    filler: ['Uma noite destas, vindo da cidade para o Engenho Novo, encontrei no trem da Central um rapaz aqui do bairro, que eu conheço de vista e de chapéu.']
  },
  {
    title: 'Don Quijote de la Mancha', author: 'Miguel de Cervantes', pages: 480, at: 9, colors: ['#D9A441', '#3C2A1E', '#FFF4D6'],
    art: '<path d="M250 620l20-230h60l20 230z"/><g transform="rotate(20 300 380)"><path d="M290 380h20V190h-20zM290 380h20v190h-20zM110 370h190v20H110zM300 370h190v20H300z"/></g>',
    heading: 'Capítulo primero',
    passage: ['En un lugar de la Mancha, de cuyo nombre no quiero acordarme, no ha mucho tiempo que vivía un hidalgo de los de lanza en astillero, adarga antigua, rocín flaco y galgo corredor.'],
    filler: ['En un lugar de la Mancha, de cuyo nombre no quiero acordarme, no ha mucho tiempo que vivía un hidalgo de los de lanza en astillero, adarga antigua, rocín flaco y galgo corredor.']
  },
  {
    title: 'The Time Machine', author: 'H. G. Wells', pages: 118, at: 3, colors: ['#4B3F72', '#F4E9DA', '#E58F65'],
    art: '<path fill-rule="evenodd" d="M300 260a170 170 0 1 0 .1 0zm0 40a130 130 0 1 1-.1 0z"/><path d="M290 330h20v110h80v20H290z"/>',
    heading: 'Introduction',
    passage: ['The Time Traveller (for so it will be convenient to speak of him) was expounding a recondite matter to us. His pale grey eyes shone and twinkled, and his usually pale face was flushed and animated.'],
    filler: ['The fire burnt brightly, and the soft radiance of the incandescent lights in the lilies of silver caught the bubbles that flashed and passed in our glasses.']
  },
  {
    title: 'The Adventures of Sherlock Holmes', author: 'Arthur Conan Doyle', pages: 296, at: 4, colors: ['#33413A', '#F1E6CF', '#C9A25B'],
    art: '<path fill-rule="evenodd" d="M270 260a130 130 0 1 0 .1 0zm0 36a94 94 0 1 1-.1 0z"/><path d="M356 474l26-26 110 110-26 26z"/>',
    heading: 'A Scandal in Bohemia',
    passage: ['To Sherlock Holmes she is always the woman. I have seldom heard him mention her under any other name. In his eyes she eclipses and predominates the whole of her sex.'],
    filler: ['I had seen little of Holmes lately. My marriage had drifted us away from each other.']
  },
  {
    title: 'Frankenstein', author: 'Mary Shelley', pages: 230, at: 27, colors: ['#5E7F86', '#F7F1E3', '#22343A'],
    art: '<path d="M60 600l150-250 80 120 70-90 180 220z"/><circle cx="420" cy="290" r="46"/>',
    heading: 'Letter 4',
    passage: ['My affection for my guest increases every day. He excites at once my admiration and my pity to an astonishing degree.'],
    filler: ['You will rejoice to hear that no disaster has accompanied the commencement of an enterprise which you have regarded with such evil forebodings.', 'I arrived here yesterday, and my first task is to assure my dear sister of my welfare and increasing confidence in the success of my undertaking.']
  }
]

function bookHtml(b) {
  const [bg, ink, accent] = b.colors
  const cover = `<section class="cover" style="background:${bg};color:${ink}"><p>${b.author}</p>
    <svg viewBox="0 0 600 700" fill="${accent}">${b.art}</svg><h1>${b.title}</h1></section>`
  const page = (n) => {
    const own = n === b.at
    const text = own
      ? [...b.passage, ...b.filler]
      : Array.from({ length: 9 }, (_, i) => b.filler[(n + i) % b.filler.length])
    return `<section class="page">${own ? `<h2>${b.heading}</h2>` : ''}${text.map((p) => `<p>${p}</p>`).join('')}<footer>${n}</footer></section>`
  }
  return `<!doctype html><meta charset="utf-8"><title>${b.title}</title><style>
    @page{size:6in 9in;margin:0}*{box-sizing:border-box;margin:0}
    section{width:6in;height:9in;overflow:hidden;position:relative;break-after:page;font-family:Georgia,serif}
    section:last-child{break-after:auto}
    .cover{display:flex;flex-direction:column;justify-content:space-between;padding:.6in .55in;-webkit-print-color-adjust:exact}
    .cover p{font-size:19pt;letter-spacing:.5pt}.cover h1{font-size:42pt;line-height:1.04;font-weight:700}
    .cover svg{height:4.6in;align-self:center}
    .page{padding:.85in .8in;font-size:12.5pt;line-height:1.55;color:#1d1a17}
    .page h2{font-size:19pt;font-weight:400;font-style:italic;text-align:center;margin:.25in 0 .4in}
    .page p{text-align:justify;text-indent:1.4em;hyphens:none}.page h2+p{text-indent:0}
    footer{position:absolute;bottom:.45in;left:0;right:0;text-align:center;font-size:10pt;color:#6b635a}
  </style>${cover}${Array.from({ length: b.pages - 1 }, (_, i) => page(i + 2)).join('')}`
}

// ---------- App ----------
// A semana do app começa na segunda: as capturas usam o último sábado, com a semana já preenchida.
const shift = ((new Date().getDay() + 1) % 7) * 86_400_000
const patchClock = (ms) => {
  const Real = globalThis.Date
  globalThis.Date = class extends Real {
    constructor(...args) {
      if (args.length) super(...args)
      else super(Real.now() - ms)
    }
    static now() {
      return Real.now() - ms
    }
  }
}

let app, win
async function launch() {
  app = await electron.launch({
    args: [join(root, 'out', 'main', 'index.js')],
    cwd: root,
    env: { ...process.env, FOLIO_USER_DATA: profile, ELECTRON_RENDERER_URL: '', PINHA_API_URL: 'http://127.0.0.1:9' }
  })
  await app.context().addInitScript(patchClock, shift)
  win = await app.firstWindow()
  win.on('pageerror', (e) => console.log(`[${language}] erro na página:`, e.message))
  await app.evaluate((_e, ms) => {
    const Real = globalThis.Date
    globalThis.Date = class extends Real {
      constructor(...args) {
        if (args.length) super(...args)
        else super(Real.now() - ms)
      }
      static now() {
        return Real.now() - ms
      }
    }
  }, shift)
  await win.waitForSelector('.app-sidebar')
}
const reload = async () => {
  await win.reload()
  await win.waitForSelector('.app-sidebar')
}
const shot = async (name) => {
  await win.mouse.move(20, 700)
  await win.waitForTimeout(900)
  await win.screenshot({ path: join(out, `${name}.png`) })
  console.log(`[${language}] ${name}`)
}
const nav = (i) => win.click(`.app-sidebar .nav-item >> nth=${i}`)
const [HOME, LIBRARY, , SAVED] = [0, 1, 2, 3]
const open = async (title, page) => {
  await nav(LIBRARY)
  await win.waitForSelector('.lib-grid')
  await win.click(`.lib-item:has(.name:text-is("${title}")) .cover`)
  await win.waitForSelector('.textLayer span', { timeout: 30_000 })
  if (page) {
    await win.fill('.page-input input', String(page))
    await win.press('.page-input input', 'Enter')
  }
  await win.waitForTimeout(1200)
}
/** Aviso "Retomado na pág. X": fica na captura da retomada e sai das outras. */
const resumedToast = () => win.waitForSelector('.toast', { timeout: 5000 })

await launch()
const files = []
for (const b of BOOKS) {
  const htmlPath = join(temp, 'book.html')
  const pdfPath = join(temp, `${b.title}.pdf`)
  await app.evaluate(
    async ({ BrowserWindow }, [html, page, pdf]) => {
      const fs = process.getBuiltinModule('node:fs')
      fs.writeFileSync(page, html)
      const w = new BrowserWindow({ show: false })
      await w.loadFile(page)
      fs.writeFileSync(pdf, await w.webContents.printToPDF({ preferCSSPageSize: true, printBackground: true }))
      w.destroy()
    },
    [bookHtml(b), htmlPath, pdfPath]
  )
  files.push(pdfPath)
}
await win.evaluate((l) => window.folio.settings.set({ language: l, theme: 'light', dailyGoalMinutes: 30, yearlyGoal: 12 }), language)
await win.evaluate((p) => window.folio.library.importFiles(p), files)
await reload()
let docs = []
for (let i = 0; i < 90; i++) {
  docs = await win.evaluate(() => window.folio.library.list())
  if (docs.length === BOOKS.length && docs.every((d) => d.cover && d.indexedAt)) break
  await win.waitForTimeout(1000)
}
if (!docs.every((d) => d.cover && d.indexedAt)) throw new Error('Os livros não ficaram prontos')
const idOf = (title) => docs.find((d) => d.filePath?.includes(title) || d.title === title).id
for (const b of BOOKS) await win.evaluate(([id, m]) => window.folio.library.updateMeta(id, m), [idOf(b.title), { title: b.title, author: b.author }])

for (const [title, page] of [['Frankenstein', 230], ['The Time Machine', 118], ['The Adventures of Sherlock Holmes', 88], ['Dom Casmurro', 141], ['Moby-Dick', 22], ['Pride and Prejudice', 14], ["Alice's Adventures in Wonderland", 46]]) {
  await win.evaluate(([id, p]) => window.folio.progress.save(id, { page: p, top: null, left: null, scale: 'auto' }), [idOf(title), page])
  await win.evaluate((id) => window.folio.library.markOpened(id), idOf(title))
  await win.waitForTimeout(30)
}

const words = [
  ['recondite', 'The Time Machine', 'was expounding a recondite matter to us.'],
  ['seldom', 'The Adventures of Sherlock Holmes', 'I have seldom heard him mention her under any other name.'],
  ['remarkable', "Alice's Adventures in Wonderland", 'There was nothing so very remarkable in that.'],
  ['insular', 'Moby-Dick', 'There now is your insular city of the Manhattoes, belted round by wharves as Indian isles by coral reefs.']
]
for (const [term, title, sentence] of words) {
  const entry = await win.evaluate((w) => window.folio.dictionary.lookup(w), term)
  await win.evaluate((v) => window.folio.vocab.save(v), { term, entry, documentId: idOf(title), page: BOOKS.find((b) => b.title === title).at, sentence })
}
for (const [term, status] of [['seldom', 'known'], ['recondite', 'learning'], ['insular', 'learning']]) {
  const id = (await win.evaluate(() => window.folio.vocab.list())).find((v) => v.term === term).id
  await win.evaluate(([i, st]) => window.folio.vocab.setStatus(i, st), [id, status])
}
await app.close()

// Três semanas de leitura, direto no banco: o app só registra o dia de hoje.
const db = new DatabaseSync(join(profile, 'pinha.db'))
const now = Date.now() - shift
const minutes = [38, 26, 44, 31, 52, 24, 35, 41, 22, 30, 47, 28, 36]
const titles = ["Alice's Adventures in Wonderland", 'Pride and Prejudice', 'Moby-Dick']
minutes.forEach((m, i) => {
  const d = new Date(now - i * 86_400_000)
  const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  db.prepare('INSERT OR REPLACE INTO reading_days (document_id, day, seconds, pages, updated_at) VALUES (?, ?, ?, ?, ?)').run(idOf(titles[i % 3]), day, m * 60, Math.round(m * 0.7), now)
})
db.close()

// ---------- Capturas ----------
await launch()
await open('Pride and Prejudice', 14)
const findWord = () =>
  win.evaluate(() => {
    for (const s of document.querySelectorAll('.page .textLayer span')) {
      const n = s.firstChild
      const i = n?.nodeType === 3 ? n.textContent.indexOf('admiration') : -1
      if (i < 0) continue
      s.scrollIntoView({ block: 'center' })
      const r = document.createRange()
      r.setStart(n, i)
      r.setEnd(n, i + 10)
      const b = r.getBoundingClientRect()
      return { x: b.left + b.width / 2, y: b.top + b.height / 2 }
    }
    return null
  })
await findWord()
await win.waitForTimeout(800)
const pos = await findWord()
await win.mouse.dblclick(pos.x, pos.y)
await win.waitForSelector('.popover')
await win.waitForFunction(() => !document.querySelector('.popover .skeleton'), null, { timeout: 20_000 }).catch(() => {})
await shot('02-dictionary')
await win.click('.popover .btn-primary >> nth=0')
await win.waitForTimeout(500)
await win.keyboard.press('Escape')

await open("Alice's Adventures in Wonderland")
await resumedToast()
await shot('01-resume')
await nav(HOME)
await win.waitForSelector('.hero')
await shot('03-home')
await nav(LIBRARY)
await win.waitForSelector('.lib-grid')
await shot('04-library')
await nav(SAVED)
await win.waitForSelector('.saved-panes')
await win.click('.word-card:has(.term:text-is("admiration"))')
await shot('05-saved-words')
await win.click('.sidebar-note')
await win.waitForSelector('.kpis')
await shot('06-stats')
await win.evaluate(() => window.folio.settings.set({ theme: 'dark' }))
await win.emulateMedia({ colorScheme: 'dark' })
await reload()
await open('Moby-Dick')
await resumedToast()
await win.click('.toast .close')
await win.waitForSelector('.toast', { state: 'detached' })
await shot('07-dark-theme')
await app.close()
rmSync(temp, { recursive: true, force: true })
