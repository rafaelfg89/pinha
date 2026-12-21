// Gera as imagens da página do Google Play que não são capturas de tela:
//   docs/loja/google-play/icon-512.png                      512×512
//   docs/loja/google-play/feature-graphic-<idioma>.png      1024×500, sem transparência
// Uso: node scripts/gen-play-assets.mjs   (precisa do Chrome ou do Edge instalado)
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = join(root, 'docs', 'loja', 'google-play')
const browser = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
].find(p => p && existsSync(p))
if (!browser) throw new Error('Chrome ou Edge não encontrado. Informe o caminho em CHROME_PATH.')

const dataUrl = (path, mime) => `data:${mime};base64,${readFileSync(join(root, path)).toString('base64')}`
const books = dataUrl('mobile/assets/art/forest-panel-books.jpg', 'image/jpeg')
const symbol = dataUrl('mobile/assets/brand/logo-paper-symbol.png', 'image/png')
const icon = dataUrl('mobile/assets/icon.png', 'image/png')
const display = dataUrl('site/assets/fonts/Fraunces-Black.woff', 'font/woff')
const hand = dataUrl('mobile/assets/fonts/PinhaHand-Bold.ttf', 'font/ttf')

// As mesmas frases da tela de boas-vindas do app (welcome.hand).
const TAGLINES = { 'pt-BR': 'uma página de cada vez.', en: 'one page at a time.', es: 'una página a la vez.' }

// A arte tem 740 px de lado, encostada à direita; o resto do fundo é o lado vazio dela espelhado.
const featureGraphic = tagline => `<!doctype html><meta charset="utf-8"><style>
@font-face{font-family:Display;src:url(${display})}
@font-face{font-family:Hand;src:url(${hand})}
*{margin:0;box-sizing:border-box}
body{width:1024px;height:500px;overflow:hidden;position:relative;background:#2C4F3B}
.art,.fill{position:absolute;top:-50px;height:740px;background:url(${books}) 0 0/740px 740px no-repeat}
.art{left:284px;width:740px}
.fill{left:0;width:285px;transform:scaleX(-1)}
.text{position:absolute;left:64px;top:0;height:500px;display:flex;flex-direction:column;justify-content:center;color:#F6EEE3}
img{height:92px;align-self:flex-start;margin-bottom:22px}
h1{font:400 78px/1 Display;letter-spacing:-1.5px;white-space:nowrap}
p{font:400 36px/1.2 Hand;color:#F3C969;margin-top:14px;white-space:nowrap}
</style><div class="fill"></div><div class="art"></div>
<div class="text"><img src="${symbol}" alt=""><h1>Pinha Book</h1><p>${tagline}</p></div>`

// O Play pede o ícone em PNG de 32 bits: o canvas exporta com canal alfa, a captura não.
const iconPage = `<!doctype html><body><script>
const img = new Image()
img.onload = () => {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 512
  const ctx = canvas.getContext('2d')
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(img, 0, 0, 512, 512)
  document.body.textContent = '[' + canvas.toDataURL('image/png') + ']'
}
img.src = '${icon}'
</script>`

const tmp = mkdtempSync(join(tmpdir(), 'pinha-play-'))
function openPage(html, args) {
  const page = join(tmp, 'page.html')
  writeFileSync(page, html)
  const run = spawnSync(
    browser,
    ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1', `--user-data-dir=${join(tmp, 'profile')}`, '--virtual-time-budget=3000', ...args, pathToFileURL(page).href],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }
  )
  if (run.status !== 0) throw new Error(run.stderr)
  return run.stdout
}

mkdirSync(outDir, { recursive: true })
const png = openPage(iconPage, ['--dump-dom']).match(/\[data:image\/png;base64,([^\]]+)\]/)?.[1]
if (!png) throw new Error('O navegador não devolveu o ícone.')
writeFileSync(join(outDir, 'icon-512.png'), Buffer.from(png, 'base64'))
for (const [locale, tagline] of Object.entries(TAGLINES))
  openPage(featureGraphic(tagline), ['--window-size=1024,500', `--screenshot=${join(outDir, `feature-graphic-${locale}.png`)}`])
rmSync(tmp, { recursive: true, force: true, maxRetries: 5 })
console.log(`Imagens em ${outDir}`)
