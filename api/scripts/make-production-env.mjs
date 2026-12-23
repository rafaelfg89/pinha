/*
  Gera o .env.production.local, para importar no painel da Hostinger, com as
  quatro chaves aleatorias. Falta so a DATABASE_URL, que o dono do produto copia
  do Neon. O arquivo fica fora do Git (.env*.local) e nunca e sobrescrito: trocar
  a DATA_ENCRYPTION_KEY ou a LOOKUP_HMAC_KEY perde os e-mails ja guardados.
*/
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'

const FILE = '.env.production.local'
if (existsSync(FILE)) {
  console.log(`${FILE} ja existe; nada feito.`)
  process.exit(0)
}

// Dominio e usuario da hospedagem: ver .hostinger/site.example.json.
const { domain, username } = JSON.parse(readFileSync('.hostinger/site.json', 'utf8'))

const key = () => randomBytes(32).toString('base64url')
writeFileSync(
  FILE,
  `# Cole na linha abaixo o endereco do banco (Neon > Pinha Book > Connect).
DATABASE_URL=
NODE_ENV=production
PUBLIC_API_URL=https://${domain}
CORS_ORIGINS=https://pinha.studioaraucaria.com
JWT_SECRET=${key()}
FILE_URL_SECRET=${key()}
DATA_ENCRYPTION_KEY=${key()}
LOOKUP_HMAC_KEY=${key()}
GOOGLE_CLIENT_IDS=172176408721-vvttqcm3iroc5h10dvmrr75a9fj7lfm6.apps.googleusercontent.com
STORAGE_DIR=/home/${username}/domains/${domain}/storage
# Cobranca: no ar, so o Asaas de producao (chave $aact_prod_, entre aspas simples).
ASAAS_ENVIRONMENT=production
# Quem entra no backoffice: o seu e-mail (outros, separados por virgula). Sem isto a API nao sobe.
ADMIN_EMAILS=
`,
)
console.log(`${FILE} criado. Falta preencher a DATABASE_URL e o ADMIN_EMAILS.`)
