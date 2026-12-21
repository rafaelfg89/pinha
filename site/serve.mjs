// Mostra site/dist (e a área da conta, se já foi gerada) só nesta máquina: node site/serve.mjs
import { createReadStream, existsSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { dirname, extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const SITE = join(here, 'dist')
const ACCOUNT = join(here, '..', 'account', 'dist')
const PORT = Number(process.env.PORT ?? 4321)
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff': 'font/woff', '.xml': 'application/xml', '.txt': 'text/plain' }

function resolve(url) {
  const path = normalize(decodeURIComponent(new URL(url, 'http://local').pathname)).replaceAll('\\', '/')
  const [root, rest] = path.startsWith('/conta') ? [ACCOUNT, path.slice(6) || '/'] : [SITE, path]
  let file = join(root, rest)
  if (!file.startsWith(root)) return null
  if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html')
  if (existsSync(file)) return file
  // A área da conta é um app de página única: endereço sem extensão volta ao index.
  return root === ACCOUNT && !extname(rest) && existsSync(join(ACCOUNT, 'index.html')) ? join(ACCOUNT, 'index.html') : null
}

createServer((req, res) => {
  const file = resolve(req.url)
  if (!file) return res.writeHead(404, { 'content-type': 'text/plain' }).end('404')
  res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' })
  createReadStream(file).pipe(res)
}).listen(PORT, '127.0.0.1', () => console.log(`http://127.0.0.1:${PORT}`))
