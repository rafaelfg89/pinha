// Regra do dono do produto (21/12/2026): a tela não conta o que está por baixo. Nada de nome de serviço,
// API, servidor ou banco nos textos; o crédito mora em Ajustes › Sobre, e os detalhes na política.
//   npm run test:copy
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const dir = 'src/shared/i18n/messages'
const FORBIDDEN = /open ?library|internet archive|mymemory|free dictionary|\bapi\b|\bservidor(es)?\b|\bservers?\b|banco de dados|database|\bcache\b|caché|\.db\b/i
const EMOJI = /\p{Extended_Pictographic}/u
let failed = 0
for (const file of readdirSync(dir)) {
  readFileSync(join(dir, file), 'utf8')
    .split('\n')
    .forEach((line, i) => {
      const text = line.trimStart().startsWith('//') ? '' : line.replace(/^\s*'[\w.\-]+':/, '')
      if (!FORBIDDEN.test(text) && !EMOJI.test(text)) return
      failed++
      console.log(`✗ ${file}:${i + 1} ${text.trim()}`)
    })
}
console.log(failed ? `${failed} texto(s) contam o que não é da pessoa` : 'textos: nenhum nome de serviço nem emoji')
process.exit(failed ? 1 : 0)
