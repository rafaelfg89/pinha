// Leva os Termos de uso e a Política de privacidade (TERMOS.md e PRIVACIDADE.md, na
// raiz do repositório) para dentro do app: npm run build:legal
// Rode de novo sempre que mudar um dos dois. O teste test:account confere se estão iguais.
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const mobile = join(dirname(fileURLToPath(import.meta.url)), '..')
const LOCALES = ['pt-BR', 'en', 'es']

/** Cada arquivo tem os três idiomas, nesta ordem, separados por uma linha `---`. */
function byLocale(file) {
  const parts = readFileSync(join(mobile, '..', file), 'utf8').replace(/\r\n/g, '\n').split('\n---\n')
  if (parts.length !== LOCALES.length) throw new Error(`${file}: esperava ${LOCALES.length} idiomas, achei ${parts.length}`)
  return Object.fromEntries(LOCALES.map((l, i) => [l, parts[i].trim()]))
}

export function legalModule() {
  const documents = { terms: byLocale('TERMOS.md'), policy: byLocale('PRIVACIDADE.md') }
  return `// GERADO por scripts/build-legal.mjs a partir de TERMOS.md e PRIVACIDADE.md. Não edite aqui.
import type { Locale } from '@/i18n'

export type LegalDocument = 'terms' | 'policy'

export const LEGAL_DOCUMENTS: Record<LegalDocument, Record<Locale, string>> = ${JSON.stringify(documents, null, 2)}
`
}

if (process.argv[1] === fileURLToPath(import.meta.url)) writeFileSync(join(mobile, 'src/legal/documents.ts'), legalModule())
