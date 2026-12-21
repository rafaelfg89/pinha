// Confere o tamanho dos textos de docs/loja/GOOGLE-PLAY.md: node scripts/check-store-text.mjs
import { readFileSync } from 'node:fs'

const LIMITS = { title: 30, short: 80, full: 4000, notes: 500 }
const source = readFileSync(new URL('../docs/loja/GOOGLE-PLAY.md', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
let count = 0
for (const [, locale, field, text] of source.matchAll(/```text ([\w-]+):(\w+)\n([\s\S]*?)\n```/g)) {
  count++
  const length = [...text].length
  const ok = length <= LIMITS[field]
  if (!ok) process.exitCode = 1
  console.log(`${ok ? 'ok ' : 'NÃO'} ${locale} ${field}: ${length}/${LIMITS[field]}`)
}
if (count !== 12) throw new Error(`Esperava 12 textos, achei ${count}`)
