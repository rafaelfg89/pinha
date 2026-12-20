// Gera as imagens de tile exigidas pelo pacote MSIX/AppX da Microsoft Store.
// Uso: npx electron scripts/gen-store-assets.mjs
// Saída: build/appx/*.png (lidas pelo electron-builder no target "appx").
import { app, BrowserWindow } from 'electron'
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = join(root, 'build', 'appx')
// Imagens enviadas à mão no Partner Center (Store logos), fora do pacote.
const listingDir = join(root, 'docs', 'loja', 'imagens')

// Cor do fundo do ícone (creme). Também vai para appx.backgroundColor no package.json.
export const BACKGROUND = '#FBF8F2'

const tile = 'data:image/png;base64,' + readFileSync(join(root, 'build', 'icon.png')).toString('base64')
const art = 'data:image/svg+xml;base64,' + readFileSync(join(root, 'brand', 'pinha-book-logo.svg')).toString('base64')

// kind "tile": o ícone completo (bloco creme arredondado), como no instalador.
// kind "art": só a pinha, transparente, sobre a cor de fundo do tile do Windows.
const jobs = []
const scales = [100, 200, 400]
for (const s of scales) {
  jobs.push({ name: `StoreLogo.scale-${s}.png`, w: 50, h: 50, s, kind: 'tile', pad: 0 })
  jobs.push({ name: `Square44x44Logo.scale-${s}.png`, w: 44, h: 44, s, kind: 'tile', pad: 0 })
  jobs.push({ name: `SmallTile.scale-${s}.png`, w: 71, h: 71, s, kind: 'art', pad: 0.16 })
  jobs.push({ name: `Square150x150Logo.scale-${s}.png`, w: 150, h: 150, s, kind: 'art', pad: 0.2 })
  jobs.push({ name: `Wide310x150Logo.scale-${s}.png`, w: 310, h: 150, s, kind: 'art', pad: 0.18 })
  jobs.push({ name: `LargeTile.scale-${s}.png`, w: 310, h: 310, s, kind: 'art', pad: 0.24 })
}
for (const s of [100, 200]) {
  jobs.push({ name: `SplashScreen.scale-${s}.png`, w: 620, h: 300, s, kind: 'art', pad: 0.22 })
}
// Ícones da barra de tarefas / Iniciar em tamanhos exatos (com e sem "placa").
for (const t of [16, 24, 32, 48, 256]) {
  jobs.push({ name: `Square44x44Logo.targetsize-${t}.png`, w: t, h: t, s: 100, kind: 'tile', pad: 0 })
  jobs.push({ name: `Square44x44Logo.targetsize-${t}_altform-unplated.png`, w: t, h: t, s: 100, kind: 'tile', pad: 0 })
}

// Logos da página da loja: fundo creme preenchido (bg), sem transparência.
const listing = [
  { name: 'box-art-2160.png', w: 2160, h: 2160, s: 100, kind: 'art', pad: 0.16, bg: true },
  { name: 'poster-art-1440x2160.png', w: 1440, h: 2160, s: 100, kind: 'art', pad: 0.12, bg: true },
  { name: 'app-tile-300.png', w: 300, h: 300, s: 100, kind: 'tile', pad: 0 },
]

const renderer = `
async function load(src) {
  const img = new Image(); img.src = src; await img.decode(); return img
}
// Reduz em etapas de no máximo 2x para manter a nitidez em tamanhos pequenos.
function stepDown(img, sw, sh, tw, th) {
  let c = document.createElement('canvas'); c.width = sw; c.height = sh
  c.getContext('2d').drawImage(img, 0, 0, sw, sh)
  while (c.width / 2 > tw && c.height / 2 > th) {
    const n = document.createElement('canvas'); n.width = Math.round(c.width / 2); n.height = Math.round(c.height / 2)
    const x = n.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(c, 0, 0, n.width, n.height); c = n
  }
  return c
}
window.render = async (job, tile, art) => {
  const W = Math.round(job.w * job.s / 100), H = Math.round(job.h * job.s / 100)
  const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H
  const ctx = canvas.getContext('2d'); ctx.imageSmoothingQuality = 'high'
  if (job.bg) { ctx.fillStyle = '${BACKGROUND}'; ctx.fillRect(0, 0, W, H) }
  if (job.kind === 'tile') {
    const img = await load(tile)
    ctx.drawImage(stepDown(img, 1024, 1024, W, H), 0, 0, W, H)
  } else {
    const img = await load(art)
    const ratio = 1580 / 1060
    const boxW = W * (1 - job.pad * 2), boxH = H * (1 - job.pad * 2)
    let w = boxW, h = boxW / ratio
    if (h > boxH) { h = boxH; w = boxH * ratio }
    const src = stepDown(img, Math.round(w * 4), Math.round(h * 4), w, h)
    ctx.drawImage(src, (W - w) / 2, (H - h) / 2, w, h)
  }
  return canvas.toDataURL('image/png')
}
0
`

app.whenReady().then(async () => {
  try {
  const win = new BrowserWindow({ show: false, webPreferences: { offscreen: true } })
  await win.loadURL('data:text/html,<meta charset="utf-8"><body></body>')
  await win.webContents.executeJavaScript(renderer)
  mkdirSync(outDir, { recursive: true })
  for (const f of readdirSync(outDir)) if (f.endsWith('.png')) rmSync(join(outDir, f))
  for (const job of jobs) {
    const url = await win.webContents.executeJavaScript(
      `render(${JSON.stringify(job)}, ${JSON.stringify(tile)}, ${JSON.stringify(art)})`
    )
    writeFileSync(join(outDir, job.name), Buffer.from(url.split(',')[1], 'base64'))
  }
  mkdirSync(listingDir, { recursive: true })
  for (const job of listing) {
    const url = await win.webContents.executeJavaScript(
      `render(${JSON.stringify(job)}, ${JSON.stringify(tile)}, ${JSON.stringify(art)})`
    )
    writeFileSync(join(listingDir, job.name), Buffer.from(url.split(',')[1], 'base64'))
  }
  console.log(`${jobs.length} imagens em ${outDir}, ${listing.length} em ${listingDir}`)
  } catch (err) {
    console.error(err)
    process.exitCode = 1
  }
  app.quit()
})
