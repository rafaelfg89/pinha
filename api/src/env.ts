/**
 * Configuração do processo.
 *
 * Tudo que é segredo é exigido na partida, como no Bardofolk: um default
 * simpático aqui vira segredo real em produção quando ninguém sobrescreve.
 * Sem a variável, o processo não sobe.
 *
 * As integrações com terceiros (Apple, Google Play, Microsoft Store) são
 * opcionais em desenvolvimento: sem elas a rota correspondente responde
 * `STORE_NOT_CONFIGURED` em vez de fingir que validou alguma coisa.
 */

import { z } from 'zod'
import { cleanDatabaseUrl } from './db/url.ts'

const list = z
  .string()
  .default('')
  .transform((v) => v.split(',').map((s) => s.trim()).filter(Boolean))

/** Chave de 32 bytes em base64url: o que `npm run env:local` gera. */
const key32 = (name: string) =>
  z
    .string()
    .min(43, `${name} precisa de 32 bytes em base64url (43 caracteres)`)
    .refine((v) => Buffer.from(v, 'base64url').length >= 32, `${name} precisa de 32 bytes`)

/** PEM numa linha só, com `\n` escrito como dois caracteres. */
const pem = z
  .string()
  .min(1)
  .optional()
  .transform((v) => v?.split('\\n').join('\n'))

const envShape = z.object({
  /**
   * Sem default, de propósito. Todas as travas de produção (CORS, HTTPS,
   * chaves distintas, sem entrada de dev, trustProxy) dependem desta variável;
   * um default "development" as desligava em silêncio num deploy que esquecesse
   * dela. Agora o processo não sobe sem dizer onde está rodando.
   */
  NODE_ENV: z.enum(['development', 'test', 'production'], {
    errorMap: () => ({
      message: 'obrigatória: production no servidor, development na sua máquina (test é dos testes)',
    }),
  }),
  PORT: z.coerce.number().int().positive().default(3340),
  HOST: z.string().default('0.0.0.0'),
  /**
   * Quantos proxies ficam entre a internet e a API em produção (a Hostinger
   * tem um). Decide de onde sai o IP de cada pedido, que os tetos usam.
   */
  TRUST_PROXY_HOPS: z.coerce.number().int().min(1).max(5).default(1),

  DATABASE_URL: z.string().url().transform(cleanDatabaseUrl),

  /**
   * O endereço público da API, com esquema e sem barra no fim. Entra nas URLs
   * assinadas dos arquivos e no retorno do Sign in with Apple pela web — que a
   * Apple só aceita em HTTPS e num domínio registrado.
   */
  PUBLIC_API_URL: z
    .string()
    .url()
    .default('http://localhost:3340')
    .transform((v) => v.replace(/\/$/, '')),

  // ------------------------------------------------------------------ segredos

  /** Assina os access tokens do app e do backoffice (HS256). */
  JWT_SECRET: key32('JWT_SECRET'),
  JWT_ISSUER: z.string().default('pinha-api'),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().positive().max(3600).default(900),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().max(180).default(60),
  ADMIN_TOKEN_TTL_HOURS: z.coerce.number().int().positive().max(12).default(8),

  /**
   * Assina as URLs de download. Separada do JWT de propósito: uma URL de
   * arquivo vaza com mais facilidade que um token (histórico do navegador,
   * log de proxy), e trocar esta chave invalida só os links, não as sessões.
   */
  FILE_URL_SECRET: key32('FILE_URL_SECRET'),

  /**
   * Cifra (AES-256-GCM) o pouco de dado pessoal que guardamos: o e-mail da
   * conta e o refresh token da Apple. Vazar o banco sem esta chave não entrega
   * nenhum dos dois.
   */
  DATA_ENCRYPTION_KEY: key32('DATA_ENCRYPTION_KEY'),

  /**
   * Chave do HMAC que transforma e-mail em chave de busca e conta em
   * pseudônimo. Sem ela, um hash puro de e-mail se reverte com uma lista de
   * e-mails conhecidos.
   */
  LOOKUP_HMAC_KEY: key32('LOOKUP_HMAC_KEY'),

  // ---------------------------------------------------------------------- web

  /**
   * Quem pode chamar a API de dentro de um navegador: o backoffice e a versão
   * web. Pedido sem `Origin` (o app no celular, o Electron pelo processo
   * principal, curl) passa sempre — CORS é mecanismo de navegador. Vazia em
   * desenvolvimento libera localhost; em produção é obrigatória.
   */
  CORS_ORIGINS: list.transform((v) => v.map((s) => s.replace(/\/$/, ''))),

  /** Para onde o Sign in with Apple devolve quem entrou pela versão web. */
  WEB_APP_URL: z.string().url().optional(),

  // ------------------------------------------------------------------- Google

  /** Client IDs aceitos no id_token do Google: iOS, Android, web e desktop. */
  GOOGLE_CLIENT_IDS: list,
  /**
   * O cliente "Desktop app" do Google, usado na troca do código PKCE do
   * Electron. O "segredo" desse tipo de cliente não é segredo (o Google diz
   * isso na documentação), mas ainda assim mora aqui e não no instalador.
   */
  GOOGLE_DESKTOP_CLIENT_ID: z.string().optional(),
  GOOGLE_DESKTOP_CLIENT_SECRET: z.string().optional(),
  /** Client ID da web do backoffice. Outro aplicativo, para outra audience. */
  GOOGLE_BACKOFFICE_CLIENT_IDS: list,
  /**
   * Os únicos e-mails que entram no backoffice, além de estarem ativos em
   * `admin_account`. Duas chaves: a lista do banco sozinha não abre a porta.
   * Em produção é obrigatória; vazia em desenvolvimento, vale só a do banco.
   */
  ADMIN_EMAILS: list.transform((v) => v.map((s) => s.toLowerCase())),

  // -------------------------------------------------------------------- Apple

  /** Bundle ID do app iOS: audience do Sign in with Apple nativo. */
  APPLE_BUNDLE_ID: z.string().optional(),
  /** Services ID do fluxo web (desktop, Android e versão web). */
  APPLE_SERVICES_ID: z.string().optional(),
  /** Time, chave e PEM da chave "Sign in with Apple": trocam o código e revogam. */
  APPLE_TEAM_ID: z.string().optional(),
  APPLE_KEY_ID: z.string().optional(),
  APPLE_PRIVATE_KEY: pem,

  // ------------------------------------------------------------------- lojas

  /** Apple ID numérico do app na App Store (exigido em produção pela Apple). */
  APPLE_APP_ID: z.coerce.number().int().positive().optional(),
  /**
   * Impressões digitais SHA-256 das raízes aceitas nos JWS da App Store. O
   * padrão é a Apple Root CA - G3. Testes trocam pela raiz de teste; em
   * produção só a da Apple é aceita, senão as chaves de teste do repositório
   * (`stores/fixtures/`) assinariam compras.
   */
  APPLE_ROOT_FINGERPRINTS: list,

  GOOGLE_PLAY_PACKAGE_NAME: z.string().optional(),
  GOOGLE_PLAY_SERVICE_ACCOUNT_EMAIL: z.string().email().optional(),
  GOOGLE_PLAY_PRIVATE_KEY: pem,
  /** O push do Pub/Sub chega com um OIDC do Google: audience e conta esperadas. */
  GOOGLE_PUBSUB_AUDIENCE: z.string().optional(),
  GOOGLE_PUBSUB_SERVICE_ACCOUNT: z.string().email().optional(),

  MS_TENANT_ID: z.string().optional(),
  MS_CLIENT_ID: z.string().optional(),
  MS_CLIENT_SECRET: z.string().optional(),

  // ------------------------------------------------------------ venda no site

  /**
   * O Asaas, que cobra a assinatura do site. Sem a chave, os planos aparecem
   * fechados e a rota de pagamento responde `BILLING_NOT_CONFIGURED`.
   */
  ASAAS_API_KEY: z.string().min(10).optional(),
  ASAAS_ENVIRONMENT: z.enum(['sandbox', 'production']).default('sandbox'),
  /** O segredo que o Asaas devolve em todo aviso (`asaas-access-token`). */
  ASAAS_WEBHOOK_TOKEN: z.string().min(32).optional(),
  /** Só para o provedor de mentira de `scripts/fake-asaas.ts`, na própria máquina. */
  ASAAS_API_URL: z.string().url().optional(),
  /** Onde a área da conta está publicada, sem barra no fim. */
  ACCOUNT_URL: z
    .string()
    .url()
    .default('http://127.0.0.1:4321/conta')
    .transform((v) => v.replace(/\/$/, '')),

  /**
   * Avisos no Android, direto pelo Firebase Cloud Messaging (sem intermediário).
   * Uma conta de serviço do projeto Firebase com permissão de enviar mensagens.
   * Sem as três, os avisos ficam só na caixa de entrada do app.
   */
  FCM_PROJECT_ID: z.string().min(3).optional(),
  FCM_CLIENT_EMAIL: z.string().email().optional(),
  FCM_PRIVATE_KEY: pem,

  /** E-mails de serviço (recibo, renovação). Sem a chave, nada é enviado. */
  RESEND_API_KEY: z.string().min(10).optional(),
  MAIL_FROM: z.string().default('Pinha Book <pinhabook@mail.studioaraucaria.com>'),
  MAIL_REPLY_TO: z.string().email().default('contato@studioaraucaria.com'),

  // -------------------------------------------------------------- arquivos

  /** Onde ficam os livros e os envios em andamento. Fora de qualquer pasta pública. */
  STORAGE_DIR: z.string().default('./storage'),
  /** Teto de um livro. 300 MB cobre PDF escaneado grande; acima disso é outra coisa. */
  MAX_BOOK_BYTES: z.coerce.number().int().positive().default(300 * 1024 * 1024),
  /** Teto de uma parte do envio. Pequena o bastante para o 4G não perder tudo. */
  UPLOAD_CHUNK_MAX_BYTES: z.coerce.number().int().positive().default(8 * 1024 * 1024),
  /** Cota da Pinha Cloud por assinante: 2 GB, decisão do dono do produto (o disco da Hostinger tem uns 50 GB). */
  CLOUD_QUOTA_BYTES: z.coerce.number().int().positive().default(2 * 1024 * 1024 * 1024),
  /**
   * Espaço livre mínimo no disco de STORAGE_DIR. Um envio novo que deixaria
   * menos que isto é recusado com 507 antes de gravar um byte: com o disco
   * cheio, o Postgres local, os logs e os envios em andamento quebram juntos.
   */
  STORAGE_MIN_FREE_BYTES: z.coerce.number().int().min(0).default(5 * 1024 * 1024 * 1024),
  /** Quanto tempo a nuvem fica só leitura depois que a assinatura acaba. */
  CLOUD_GRACE_DAYS: z.coerce.number().int().positive().default(90),
  /** Vida de uma URL de download. */
  SIGNED_URL_TTL_SECONDS: z.coerce.number().int().positive().max(3600).default(300),

  // --------------------------------------------------------------- analytics

  /** Meses de evento bruto. Depois disso fica só `daily_metrics`. */
  EVENTS_RETENTION_MONTHS: z.coerce.number().int().positive().max(24).default(12),

  /**
   * Entrada do backoffice sem Google, só para desenvolvimento local. Em
   * produção ligar isto é erro de configuração, e o processo não sobe.
   */
  /** Entrada no site sem Google, com as mesmas travas da do backoffice logo abaixo. */
  WEB_DEV_LOGIN: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  ADMIN_DEV_LOGIN: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
})

/** Endereço da própria máquina: localhost, 127.x ou ::1. */
export function isLocalUrl(url: string): boolean {
  try {
    const host = new URL(url).hostname
    return host === 'localhost' || host === '[::1]' || /^127\.\d+\.\d+\.\d+$/.test(host)
  } catch {
    return false
  }
}

/** IP de quem chamou é a própria máquina (sem proxy no meio: trustProxy é só de produção). */
export function isLoopbackIp(ip: string): boolean {
  return ip === '::1' || /^(::ffff:)?127\.\d+\.\d+\.\d+$/.test(ip)
}

/** Apple Root CA - G3, a raiz que assina os JWS da App Store. */
export const APPLE_ROOT_CA_G3_SHA256 =
  '63343ABFB89A6A03EBB57E9B3F5FA7BE7C4F5C756F3017B3A8C488C3653E9179'

/** Senhas que nenhum banco de verdade deveria ter: a do docker-compose e as de fábrica. */
const WEAK_DATABASE_PASSWORDS = new Set(['pinha', 'postgres', 'password', 'senha', 'admin', 'root', 'secret', 'changeme', '123456'])

/**
 * O que impede o endereço do banco de servir em produção, ou `null`. O
 * docker-compose e o `.env.example` trazem `pinha:pinha` em localhost: um
 * deploy que herdasse esse endereço subiria sem reclamar.
 */
export function productionDatabaseProblem(value: string): string | null {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return 'endereço inválido'
  }
  const host = url.hostname.replace(/^\[|\]$/g, '')
  const user = decodeURIComponent(url.username)
  const password = decodeURIComponent(url.password)
  if (host === 'localhost' || host === '::1' || host === '0.0.0.0' || /^127\./.test(host) || host.endsWith('.localhost')) {
    return 'aponta para a própria máquina; em produção o banco é o do Neon'
  }
  if (!password) return 'sem senha'
  if (password === user || WEAK_DATABASE_PASSWORDS.has(password.toLowerCase())) {
    return 'usa a senha de exemplo ou de fábrica; gere uma no painel do banco'
  }
  const sslmode = url.searchParams.get('sslmode')
  if (sslmode !== 'require' && sslmode !== 'verify-ca' && sslmode !== 'verify-full') {
    return 'sem TLS: acrescente ?sslmode=require (o endereço do Neon já traz)'
  }
  return null
}

const parsed = envShape
  .superRefine((value, ctx) => {
    const fail = (path: string, message: string) =>
      ctx.addIssue({ code: 'custom', path: [path], message })

    /*
      A entrada sem Google emite token de administrador só com o e-mail. Vale
      só na máquina de quem desenvolve: fora de development/test, ou com a API
      num endereço público, ela não pode estar ligada — nem com NODE_ENV errado.
    */
    if (value.ADMIN_DEV_LOGIN) {
      if (value.NODE_ENV === 'production') {
        fail('ADMIN_DEV_LOGIN', 'a entrada sem Google do backoffice não existe em produção')
      } else if (!isLocalUrl(value.PUBLIC_API_URL)) {
        fail('ADMIN_DEV_LOGIN', 'só com PUBLIC_API_URL em localhost: esta API parece publicada')
      }
    }

    if (value.NODE_ENV === 'production' && value.ADMIN_EMAILS.length === 0) {
      fail('ADMIN_EMAILS', 'diga quais e-mails entram no backoffice (separados por vírgula)')
    }
    if (value.ADMIN_EMAILS.some((e) => !z.string().email().safeParse(e).success)) {
      fail('ADMIN_EMAILS', 'um dos e-mails da lista do backoffice não é um e-mail')
    }

    if (value.WEB_DEV_LOGIN && (value.NODE_ENV === 'production' || !isLocalUrl(value.PUBLIC_API_URL))) {
      fail('WEB_DEV_LOGIN', 'a entrada sem Google do site só existe na máquina de quem desenvolve')
    }
    if (value.ASAAS_API_URL && (value.NODE_ENV === 'production' || !isLocalUrl(value.ASAAS_API_URL))) {
      fail('ASAAS_API_URL', 'só para o provedor de mentira, na própria máquina; use ASAAS_ENVIRONMENT')
    }

    // Chave de um ambiente no endereço do outro: em teste, cobraria de verdade; no ar, não cobraria ninguém.
    const keyEnvironment = value.ASAAS_API_KEY?.startsWith('$aact_prod_') ? 'production' : value.ASAAS_API_KEY?.startsWith('$aact_hmlg_') ? 'sandbox' : null
    if (keyEnvironment && keyEnvironment !== value.ASAAS_ENVIRONMENT) {
      fail('ASAAS_API_KEY', `a chave é de ${keyEnvironment}, e ASAAS_ENVIRONMENT diz ${value.ASAAS_ENVIRONMENT}`)
    }

    // Pela metade não sobe: com o projeto e sem a chave, nenhum aviso sairia e ninguém saberia por quê.
    const fcm = [value.FCM_PROJECT_ID, value.FCM_CLIENT_EMAIL, value.FCM_PRIVATE_KEY]
    if (fcm.some(Boolean) && !fcm.every(Boolean)) {
      fail('FCM_PRIVATE_KEY', 'avisos do Android: informe as três, FCM_PROJECT_ID, FCM_CLIENT_EMAIL e FCM_PRIVATE_KEY, ou nenhuma')
    }

    /*
      NODE_ENV=test abre as portas dos testes: chaves locais de Google e Apple
      (`useTestProviderKeys`) e a raiz de teste da App Store. Um servidor
      publicado com test por engano aceitaria tudo isso; então test só sobe
      na máquina de quem roda os testes, com API e banco locais.
    */
    if (value.NODE_ENV === 'test') {
      if (!isLocalUrl(value.PUBLIC_API_URL)) fail('NODE_ENV', 'test só na máquina de quem desenvolve: PUBLIC_API_URL precisa ser local')
      if (!isLocalUrl(value.DATABASE_URL)) fail('NODE_ENV', 'test só com o banco local: os testes apagam dados')
    }

    if (value.NODE_ENV !== 'production') return

    const databaseProblem = productionDatabaseProblem(value.DATABASE_URL)
    if (databaseProblem) fail('DATABASE_URL', `não serve em produção: ${databaseProblem}`)

    // Com outra raiz, as chaves de teste de stores/fixtures/ assinariam compras da App Store.
    const roots = value.APPLE_ROOT_FINGERPRINTS.map((f) => f.replace(/:/g, '').toUpperCase())
    if (roots.some((f) => f !== APPLE_ROOT_CA_G3_SHA256)) {
      fail('APPLE_ROOT_FINGERPRINTS', 'em produção só vale a Apple Root CA - G3; deixe vazia')
    }

    // Pela metade não sobe: sem o segredo do aviso, um pagamento só entraria na conferência diária.
    if (value.ASAAS_API_KEY && !value.ASAAS_WEBHOOK_TOKEN) {
      fail('ASAAS_WEBHOOK_TOKEN', 'com o Asaas ligado, é obrigatório: 32 caracteres ou mais, o mesmo do painel deles')
    }
    // No ar, só o Asaas de verdade: com o Sandbox, um cartão de teste público liberaria a Pinha Cloud.
    if (value.ASAAS_API_KEY && (value.ASAAS_ENVIRONMENT !== 'production' || !value.ASAAS_API_KEY.startsWith('$aact_prod_'))) {
      fail('ASAAS_ENVIRONMENT', 'em produção, só o Asaas de produção: ASAAS_ENVIRONMENT=production e chave $aact_prod_. O Sandbox é testado na própria máquina')
    }
    if (value.ASAAS_API_KEY && !value.ACCOUNT_URL.startsWith('https://')) {
      fail('ACCOUNT_URL', 'com o Asaas ligado, diga o endereço HTTPS da área da conta')
    }

    if (value.CORS_ORIGINS.length === 0) {
      fail('CORS_ORIGINS', 'obrigatória em produção: diga quais origens de navegador podem chamar a API')
    }
    if (!value.PUBLIC_API_URL.startsWith('https://')) {
      fail('PUBLIC_API_URL', 'precisa ser HTTPS em produção (a Apple recusa retorno sem TLS)')
    }
    if (value.GOOGLE_CLIENT_IDS.length === 0) {
      fail('GOOGLE_CLIENT_IDS', 'obrigatória em produção: sem ela ninguém entra com Google')
    }
    // A entrada com a Apple é opcional: sem nenhuma variável dela, as rotas respondem
    // APPLE_NOT_CONFIGURED. Pela metade, não sobe: sem a chave, excluir a conta não
    // revoga o token — e a App Store exige.
    const apple = [value.APPLE_BUNDLE_ID, value.APPLE_SERVICES_ID, value.APPLE_TEAM_ID, value.APPLE_KEY_ID, value.APPLE_PRIVATE_KEY]
    if (apple.some(Boolean)) {
      if (!value.APPLE_BUNDLE_ID && !value.APPLE_SERVICES_ID) {
        fail('APPLE_BUNDLE_ID', 'com a Apple ligada, informe APPLE_BUNDLE_ID (iOS) ou APPLE_SERVICES_ID (navegador)')
      }
      if (!value.APPLE_TEAM_ID || !value.APPLE_KEY_ID || !value.APPLE_PRIVATE_KEY) {
        fail('APPLE_PRIVATE_KEY', 'com a Apple ligada, são obrigatórias: APPLE_TEAM_ID, APPLE_KEY_ID e APPLE_PRIVATE_KEY')
      }
    }
    const secrets = [
      value.JWT_SECRET,
      value.FILE_URL_SECRET,
      value.DATA_ENCRYPTION_KEY,
      value.LOOKUP_HMAC_KEY,
    ]
    if (new Set(secrets).size !== secrets.length) {
      fail('JWT_SECRET', 'as quatro chaves precisam ser diferentes entre si')
    }
  })
  // `CHAVE=` vazia no .env vale como ausente: é assim que o .env.example
  // deixa os campos opcionais, e "" falharia em `.email()` e `.url()`.
  .safeParse(Object.fromEntries(Object.entries(process.env).filter(([, v]) => v !== '')))

if (!parsed.success) {
  const issues = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n')
  console.error(`Configuração inválida. Corrija o .env:\n${issues}`)
  process.exit(1)
}

export const env = {
  ...parsed.data,
  APPLE_ROOT_FINGERPRINTS:
    parsed.data.APPLE_ROOT_FINGERPRINTS.length > 0
      ? parsed.data.APPLE_ROOT_FINGERPRINTS.map((f) => f.replace(/:/g, '').toUpperCase())
      : [APPLE_ROOT_CA_G3_SHA256],
}
export type Env = typeof env

/** O endereço que a Apple chama no fim do fluxo web. Registrado no Services ID. */
export const appleRedirectUri = `${env.PUBLIC_API_URL}/v1/auth/apple/callback`
