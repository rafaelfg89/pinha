/*
  Gera o .env de desenvolvimento a partir do .env.example, com as quatro
  chaves aleatorias e a entrada local do backoffice ligada.

  Nao sobrescreve um .env que ja exista: ele pode ter credenciais que so o
  dono do produto tem.
*/
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'

if (existsSync('.env')) {
  console.log('.env ja existe; nada feito.')
  process.exit(0)
}

const key = () => randomBytes(32).toString('base64url')
let text = readFileSync('.env.example', 'utf8')
for (const name of ['JWT_SECRET', 'FILE_URL_SECRET', 'DATA_ENCRYPTION_KEY', 'LOOKUP_HMAC_KEY']) {
  text = text.replace(new RegExp(`^${name}=$`, 'm'), `${name}=${key()}`)
}
text = text.replace(/^ADMIN_DEV_LOGIN=false$/m, 'ADMIN_DEV_LOGIN=true')
writeFileSync('.env', text)
console.log('.env criado com chaves novas.')
