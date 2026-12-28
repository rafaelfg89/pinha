// Manda uma atualização pelo ar (EAS Update) para um canal.
//   node scripts/publish-update.mjs preview "o que mudou"
//   node scripts/publish-update.mjs preview --check      gera e confere, sem enviar
// Os endereços públicos (API e login) ficam no "env" do eas.json, que só vale
// para builds: o "eas update" sozinho geraria um app sem conta. Aqui o pacote é
// gerado com eles e conferido antes de sair.
// Sem atalho no package.json de propósito: os "scripts" de lá entram no
// fingerprint, e mudá-los faz as builds já instaladas recusarem a atualização.
import { execSync } from 'node:child_process'
import { readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'

const EAS_CLI = 'eas-cli@28.5.0'
const OUTPUT = 'dist'

const [channel, message] = process.argv.slice(2)
const checkOnly = message === '--check'
const { build } = JSON.parse(readFileSync('eas.json', 'utf8'))
const channels = Object.values(build).map(profile => profile.channel).filter(Boolean)
if (!channels.includes(channel) || !message) {
  console.error(`Uso: node scripts/publish-update.mjs <${channels.join('|')}> "o que mudou"`)
  process.exit(1)
}
if (/["%`$\\\r\n]/.test(message)) {
  console.error('A mensagem não pode ter aspas duplas, %, crase, cifrão, barra invertida ou quebra de linha.')
  process.exit(1)
}

const profile = Object.values(build).find(p => p.channel === channel)
const publicEnv = { ...build.base.env, ...profile.env }
const run = command => execSync(command, { stdio: 'inherit', env: { ...process.env, ...publicEnv } })

rmSync(OUTPUT, { recursive: true, force: true })
run(`npx --no-install expo export --platform android --output-dir ${OUTPUT}`)

const bundleDir = join(OUTPUT, '_expo', 'static', 'js', 'android')
const bundle = readFileSync(join(bundleDir, readdirSync(bundleDir).find(f => f.endsWith('.hbc'))))
const missing = Object.entries(publicEnv).filter(([, value]) => !bundle.includes(value)).map(([key]) => key)
if (missing.length) {
  console.error(`Não enviado: o pacote saiu sem ${missing.join(', ')}.`)
  process.exit(1)
}
console.log('Pacote conferido: endereços da API e do login presentes.')
if (checkOnly) process.exit(0)

run(`npx --prefer-offline ${EAS_CLI} update --channel ${channel} --environment ${profile.environment} --platform android --input-dir ${OUTPUT} --skip-bundler --message "${message}" --non-interactive`)
