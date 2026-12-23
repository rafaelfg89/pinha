/**
 * As travas de configuração da partida (achado A2 da auditoria de segurança).
 *
 * O `env.ts` é lido uma vez por processo, então cada caso sobe um processo
 * próprio, com o ambiente montado à mão — sem herdar o NODE_ENV=test daqui.
 */

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { describe, it } from 'node:test'
import { cleanDatabaseUrl } from './db/url.ts'
import { APPLE_ROOT_CA_G3_SHA256, isLocalUrl, isLoopbackIp, productionDatabaseProblem } from './env.ts'

const ENV_MODULE = new URL('./env.ts', import.meta.url).href
const KEY = (n: number) => Buffer.alloc(32, n).toString('base64url')

/** O mínimo para o env.ts aceitar em desenvolvimento. */
const BASE = {
  DATABASE_URL: 'postgres://user:secret@localhost:5434/db',
  JWT_SECRET: KEY(1),
  FILE_URL_SECRET: KEY(2),
  DATA_ENCRYPTION_KEY: KEY(3),
  LOOKUP_HMAC_KEY: KEY(4),
}

/** O mínimo para subir em produção, só com o Google. */
const PRODUCTION = {
  NODE_ENV: 'production',
  DATABASE_URL: 'postgresql://pinha_owner:Xk29-wq81-Lm4z@ep-example.sa-east-1.aws.neon.tech/pinha?sslmode=require',
  PUBLIC_API_URL: 'https://api.example.com',
  CORS_ORIGINS: 'https://backoffice.example.com',
  GOOGLE_CLIENT_IDS: 'web.apps.googleusercontent.com',
  ADMIN_EMAILS: 'dono@example.com',
}

function boot(vars: Record<string, string>) {
  const result = spawnSync(
    process.execPath,
    ['--experimental-strip-types', '--no-warnings', '--input-type=module', '-e', `await import(${JSON.stringify(ENV_MODULE)})`],
    {
      // Só o que o sistema precisa para rodar o node; nada do ambiente de teste.
      env: { PATH: process.env.PATH ?? '', SystemRoot: process.env.SystemRoot ?? '', ...BASE, ...vars },
      encoding: 'utf8',
    },
  )
  return { code: result.status, stderr: result.stderr }
}

describe('env: travas da partida', () => {
  it('sobe em development com a configuração mínima', () => {
    const r = boot({ NODE_ENV: 'development' })
    assert.equal(r.code, 0, r.stderr)
  })

  it('em produção, o backoffice precisa da lista de e-mails (sem ela, ninguém sabe quem entra)', () => {
    const { ADMIN_EMAILS: _, ...withoutList } = PRODUCTION
    const r = boot(withoutList)
    assert.equal(r.code, 1)
    assert.match(r.stderr, /ADMIN_EMAILS/)
    const bad = boot({ ...PRODUCTION, ADMIN_EMAILS: 'dono@example.com,não-é-email' })
    assert.equal(bad.code, 1)
    assert.match(bad.stderr, /ADMIN_EMAILS/)
  })

  it('não sobe sem NODE_ENV (antes o padrão era development e desligava as travas)', () => {
    const r = boot({})
    assert.equal(r.code, 1)
    assert.match(r.stderr, /NODE_ENV/)
  })

  it('não sobe com a entrada de dev ligada em produção', () => {
    const r = boot({ NODE_ENV: 'production', ADMIN_DEV_LOGIN: 'true', PUBLIC_API_URL: 'https://api.example.com' })
    assert.equal(r.code, 1)
    assert.match(r.stderr, /ADMIN_DEV_LOGIN/)
  })

  it('não sobe com a entrada de dev ligada numa API publicada, mesmo fora de production', () => {
    const r = boot({ NODE_ENV: 'development', ADMIN_DEV_LOGIN: 'true', PUBLIC_API_URL: 'https://api.example.com' })
    assert.equal(r.code, 1)
    assert.match(r.stderr, /ADMIN_DEV_LOGIN/)
  })

  it('sobe em produção só com o Google, sem nenhuma variável da Apple', () => {
    const r = boot(PRODUCTION)
    assert.equal(r.code, 0, r.stderr)
  })

  it('não sobe em produção sem o Google', () => {
    const r = boot({ ...PRODUCTION, GOOGLE_CLIENT_IDS: '' })
    assert.equal(r.code, 1)
    assert.match(r.stderr, /GOOGLE_CLIENT_IDS/)
  })

  it('não sobe em produção com a Apple pela metade (a exclusão não revogaria o token)', () => {
    for (const name of ['APPLE_BUNDLE_ID', 'APPLE_SERVICES_ID']) {
      const r = boot({ ...PRODUCTION, [name]: 'com.example.app' })
      assert.equal(r.code, 1)
      assert.match(r.stderr, /APPLE_PRIVATE_KEY/)
    }
    const keyOnly = boot({ ...PRODUCTION, APPLE_TEAM_ID: 'TEAM123456' })
    assert.equal(keyOnly.code, 1)
    assert.match(keyOnly.stderr, /APPLE_BUNDLE_ID/)
  })

  it('não sobe com a chave do Asaas de um ambiente no endereço do outro', () => {
    for (const [key, environment] of [['$aact_prod_exemplo', 'sandbox'], ['$aact_hmlg_exemplo', 'production']] as const) {
      const r = boot({ NODE_ENV: 'development', ASAAS_API_KEY: key, ASAAS_ENVIRONMENT: environment })
      assert.notEqual(r.code, 0)
      assert.match(r.stderr, /ASAAS_API_KEY/)
    }
    assert.equal(boot({ NODE_ENV: 'development', ASAAS_API_KEY: '$aact_hmlg_exemplo', ASAAS_ENVIRONMENT: 'sandbox' }).code, 0)
  })

  it('em produção, só o Asaas de produção (com o Sandbox, cartão de teste liberaria a Pinha Cloud)', () => {
    const live = { ...PRODUCTION, ASAAS_WEBHOOK_TOKEN: 'w'.repeat(32), ACCOUNT_URL: 'https://site.example.com/conta' }
    const cases: Record<string, string>[] = [
      { ASAAS_API_KEY: '$aact_hmlg_exemplo', ASAAS_ENVIRONMENT: 'sandbox' },
      { ASAAS_API_KEY: '$aact_hmlg_exemplo' },
      { ASAAS_API_KEY: 'chave-sem-prefixo-123', ASAAS_ENVIRONMENT: 'production' },
    ]
    for (const vars of cases) {
      const r = boot({ ...live, ...vars })
      assert.notEqual(r.code, 0, JSON.stringify(vars))
      assert.match(r.stderr, /ASAAS_ENVIRONMENT/)
    }
    const ok = boot({ ...live, ASAAS_API_KEY: '$aact_prod_exemplo', ASAAS_ENVIRONMENT: 'production' })
    assert.equal(ok.code, 0, ok.stderr)
  })

  it('não sobe com a entrada de dev do site nem com o Asaas de mentira numa API publicada', () => {
    const publicApi = { NODE_ENV: 'development', PUBLIC_API_URL: 'https://api.example.com' }
    assert.match(boot({ ...publicApi, WEB_DEV_LOGIN: 'true' }).stderr, /WEB_DEV_LOGIN/)
    assert.match(boot({ NODE_ENV: 'development', ASAAS_API_URL: 'https://exemplo.test' }).stderr, /ASAAS_API_URL/)
  })

  it('não sobe com os avisos do Android pela metade (nenhum sairia, e ninguém saberia por quê)', () => {
    const half = boot({ NODE_ENV: 'development', FCM_PROJECT_ID: 'pinha-book', FCM_CLIENT_EMAIL: 'push@pinha-book.iam.gserviceaccount.com' })
    assert.notEqual(half.code, 0)
    assert.match(half.stderr, /FCM_PRIVATE_KEY/)
    assert.equal(boot({ NODE_ENV: 'development' }).code, 0)
  })

  it('não sobe em produção com o banco de exemplo (pinha:pinha) ou outro endereço local', () => {
    for (const url of [
      'postgres://pinha:pinha@localhost:5434/pinha',
      'postgres://pinha:pinha@db.example.com:5432/pinha?sslmode=require',
      'postgres://app:Xk29-wq81-Lm4z@127.0.0.1:5432/pinha?sslmode=require',
      'postgres://app:Xk29-wq81-Lm4z@[::1]:5432/pinha?sslmode=require',
      'postgres://admin:admin@db.example.com/pinha?sslmode=require',
      'postgres://app@db.example.com/pinha?sslmode=require',
      'postgres://app:postgres@db.example.com/pinha?sslmode=require',
      'postgres://app:Xk29-wq81-Lm4z@db.example.com/pinha',
    ]) {
      const r = boot({ ...PRODUCTION, DATABASE_URL: url })
      assert.equal(r.code, 1, url)
      assert.match(r.stderr, /DATABASE_URL/, url)
    }
    // Em desenvolvimento, o banco do docker-compose continua valendo.
    assert.equal(boot({ NODE_ENV: 'development', DATABASE_URL: 'postgres://pinha:pinha@localhost:5434/pinha' }).code, 0)
  })

  it('o endereço do Neon passa na trava do banco', () => {
    assert.equal(productionDatabaseProblem(PRODUCTION.DATABASE_URL), null)
    assert.equal(productionDatabaseProblem('postgresql://u:p%40ss-9Lq@ep-x-pooler.sa-east-1.aws.neon.tech/pinha?sslmode=verify-full'), null)
  })

  it('em produção, só a raiz da Apple: a de teste do repositório não sobe', () => {
    const testRoot = 'AB'.repeat(32)
    const r = boot({ ...PRODUCTION, APPLE_ROOT_FINGERPRINTS: testRoot })
    assert.equal(r.code, 1)
    assert.match(r.stderr, /APPLE_ROOT_FINGERPRINTS/)
    const mixed = boot({ ...PRODUCTION, APPLE_ROOT_FINGERPRINTS: `${APPLE_ROOT_CA_G3_SHA256},${testRoot}` })
    assert.equal(mixed.code, 1)
    const apple = boot({ ...PRODUCTION, APPLE_ROOT_FINGERPRINTS: APPLE_ROOT_CA_G3_SHA256.match(/../g)!.join(':').toLowerCase() })
    assert.equal(apple.code, 0, apple.stderr)
  })

  it('NODE_ENV=test (chaves e raiz de teste) só sobe com API e banco locais', () => {
    assert.equal(boot({ NODE_ENV: 'test' }).code, 0)
    const published = boot({ NODE_ENV: 'test', PUBLIC_API_URL: 'https://api.example.com' })
    assert.equal(published.code, 1)
    assert.match(published.stderr, /NODE_ENV/)
    const remoteDb = boot({ NODE_ENV: 'test', DATABASE_URL: PRODUCTION.DATABASE_URL })
    assert.equal(remoteDb.code, 1)
    assert.match(remoteDb.stderr, /NODE_ENV/)
  })

  it('aceita a entrada de dev na máquina local', () => {
    const r = boot({ NODE_ENV: 'development', ADMIN_DEV_LOGIN: 'true', PUBLIC_API_URL: 'http://localhost:3340' })
    assert.equal(r.code, 0, r.stderr)
  })
})

describe('env: endereço do banco', () => {
  it('tira só o channel_binding, que o Postgres recusaria', () => {
    assert.equal(
      cleanDatabaseUrl('postgresql://u:p%40ss@ep-x-pooler.sa-east-1.aws.neon.tech/pinha?sslmode=require&channel_binding=require'),
      'postgresql://u:p%40ss@ep-x-pooler.sa-east-1.aws.neon.tech/pinha?sslmode=require',
    )
  })
})

describe('env: endereço local', () => {
  it('reconhece só a própria máquina como loopback', () => {
    for (const ip of ['127.0.0.1', '127.1.2.3', '::1', '::ffff:127.0.0.1']) assert.ok(isLoopbackIp(ip), ip)
    for (const ip of ['192.168.0.10', '10.0.0.1', '::ffff:192.168.0.10', '0.0.0.0', '']) assert.ok(!isLoopbackIp(ip), ip)
  })

  it('reconhece URL local', () => {
    for (const url of ['http://localhost:3340', 'http://127.0.0.1:3340', 'http://[::1]:3340']) assert.ok(isLocalUrl(url), url)
    for (const url of ['https://api.pinhabook.app', 'http://192.168.0.10:3340', 'nada']) assert.ok(!isLocalUrl(url), url)
  })
})
