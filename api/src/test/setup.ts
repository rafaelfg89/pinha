/*
  Carregado com `--import` antes de qualquer teste.

  - Marca o processo como de teste antes de o `env.ts` ser lido. Só com
    `NODE_ENV=test` as portas de teste (chaves locais de Google e Apple)
    abrem. `--env-file` não sobrescreve variável que já existe, então isto
    vence o `NODE_ENV=development` do `.env`.
  - Troca a raiz confiável da App Store pela raiz de teste de
    `src/stores/fixtures/` — em qualquer outro processo vale a da Apple.
  - Dá às audiências de Google e Apple valores de teste, para os testes não
    dependerem do `.env` de quem roda.
*/
import { generateKeyPairSync, X509Certificate } from 'node:crypto'
import { readFileSync } from 'node:fs'

const root = new X509Certificate(readFileSync(new URL('../stores/fixtures/root.pem', import.meta.url)))

// Uma chave .p8 de mentira, só para o `client_secret` da Apple ser assinável
// nos testes de revogação (a chamada à Apple é trocada por uma falsa).
const appleKey = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ type: 'pkcs8', format: 'pem' })
// Uma conta de serviço do Firebase de mentira: os avisos são assinados de verdade, e o Google é trocado por um falso.
const fcmKey = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' })

Object.assign(process.env, {
  APPLE_TEAM_ID: 'TESTTEAM01',
  APPLE_KEY_ID: 'TESTKEY001',
  APPLE_PRIVATE_KEY: String(appleKey),
  NODE_ENV: 'test',
  STORAGE_DIR: './storage-test',
  APPLE_ROOT_FINGERPRINTS: root.fingerprint256.replace(/:/g, ''),
  GOOGLE_CLIENT_IDS: 'test-ios.apps.googleusercontent.com,test-android.apps.googleusercontent.com',
  GOOGLE_BACKOFFICE_CLIENT_IDS: 'test-backoffice.apps.googleusercontent.com',
  APPLE_BUNDLE_ID: 'com.studioaraucaria.pinha.test',
  APPLE_SERVICES_ID: 'com.studioaraucaria.pinha.test.web',
  WEB_APP_URL: 'https://web.pinha.test',
  CORS_ORIGINS: 'https://backoffice.pinha.test,https://web.pinha.test',
  // Cota pequena para o teste de cota não precisar de gigabytes.
  CLOUD_QUOTA_BYTES: '200000',
  // Piso pequeno: o teste do disco cheio troca o leitor do espaço livre, e os
  // outros não dependem de quanto sobra no disco de quem roda.
  STORAGE_MIN_FREE_BYTES: '1048576',
  UPLOAD_CHUNK_MAX_BYTES: '65536',
  ADMIN_DEV_LOGIN: 'false',
  // Vazia: vale só a lista do banco. A trava da lista é testada com useTestAdminEmails.
  ADMIN_EMAILS: '',
  ASAAS_API_KEY: 'test-asaas-key',
  ASAAS_API_URL: '',
  ASAAS_ENVIRONMENT: 'sandbox',
  ASAAS_WEBHOOK_TOKEN: 'test-webhook-token-with-32-characters',
  RESEND_API_KEY: 'test-resend-key',
  ACCOUNT_URL: 'https://web.pinha.test/conta',
  FCM_PROJECT_ID: 'pinha-test',
  FCM_CLIENT_EMAIL: 'push@pinha-test.iam.gserviceaccount.com',
  FCM_PRIVATE_KEY: String(fcmKey),
})
