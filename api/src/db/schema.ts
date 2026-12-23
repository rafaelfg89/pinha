/**
 * O schema inteiro, num arquivo só (como no Bardofolk).
 *
 * Três famílias de tabela, com regras de dado diferentes:
 *
 * - **Conta e nuvem** (`account` e o que pende dela): dado pessoal. Some
 *   inteiro na exclusão de conta, por `ON DELETE CASCADE`.
 * - **Lojas** (`entitlement`, `store_event`): registro financeiro. Na exclusão
 *   perde o dono (`SET NULL`) e fica, sem nada que identifique a pessoa.
 * - **Analytics** (`events`, `identities`, `daily_metrics`): pseudônimo, com
 *   retenção própria de 12 meses. `events` é particionada por mês, e a
 *   partição não é coisa que o Drizzle saiba criar: ver a migração 0000.
 *
 * O que **não** existe aqui de propósito: nome da pessoa, e-mail em claro,
 * conteúdo de livro, palavra consultada em analytics. Título e autor existem em
 * `events`, só de quem tem conta e consentiu (`book_reading_updated`).
 */

import { sql } from 'drizzle-orm'
import {
  bigint,
  bigserial,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core'

const createdAt = () => timestamp({ withTimezone: true }).notNull().defaultNow()

// ===================================================================== conta

export const providerEnum = pgEnum('social_provider', ['google', 'apple'])

/**
 * A conta. Só existe para a nuvem: ler não exige conta.
 *
 * Nada de nome. O e-mail vem do provedor e é guardado de duas formas: o HMAC,
 * para ligar Google e Apple da mesma pessoa, e o cifrado, para mostrar à
 * própria pessoa em "Conta". O backoffice não vê nenhum dos dois.
 */
export const account = pgTable(
  'account',
  {
    id: uuid().primaryKey().defaultRandom(),
    /** O nome da conta no backoffice. Derivado do id com HMAC. */
    pseudonym: text().notNull(),
    emailHash: text(),
    emailEncrypted: text(),
    /**
     * O identificador que vai para as lojas no momento da compra:
     * `appAccountToken` (Apple), `obfuscatedAccountId` (Google) e
     * `publisherUserId` (Microsoft). Prende o recibo a esta conta sem mandar o
     * id interno nem o e-mail para ninguém.
     */
    storeAccountToken: uuid().notNull().defaultRandom(),
    /** Access token emitido antes disto não vale: "sair de todos os aparelhos". */
    sessionsValidAfter: timestamp({ withTimezone: true }),
    /** Pediu para não receber mais ofertas por e-mail. Os avisos de serviço continuam. */
    offersOptedOutAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
    lastSeenAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('account_pseudonym_unique').on(t.pseudonym),
    uniqueIndex('account_email_hash_unique').on(t.emailHash),
    uniqueIndex('account_store_token_unique').on(t.storeAccountToken),
  ],
)

export const socialIdentity = pgTable(
  'social_identity',
  {
    id: uuid().primaryKey().defaultRandom(),
    accountId: uuid()
      .notNull()
      .references(() => account.id, { onDelete: 'cascade' }),
    provider: providerEnum().notNull(),
    /** `sub` do provedor: a identidade estável. */
    subject: text().notNull(),
    /**
     * Refresh token da Apple, cifrado. Só serve para uma coisa: revogar o
     * acesso quando a pessoa exclui a conta, como a App Store exige.
     */
    appleRefreshTokenEncrypted: text(),
    /** Para qual client_id da Apple o token foi emitido (bundle ou Services ID). */
    appleClientId: text(),
    createdAt: createdAt(),
    lastUsedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('social_identity_provider_subject').on(t.provider, t.subject),
    index('social_identity_account').on(t.accountId),
  ],
)

export const platformEnum = pgEnum('platform', ['ios', 'android', 'windows', 'web'])

/** Refresh token rotativo por aparelho. Só o hash é guardado. */
export const deviceSession = pgTable(
  'device_session',
  {
    id: uuid().primaryKey().defaultRandom(),
    accountId: uuid()
      .notNull()
      .references(() => account.id, { onDelete: 'cascade' }),
    tokenHash: text().notNull(),
    deviceId: text().notNull(),
    platform: platformEnum(),
    appVersion: text(),
    createdAt: createdAt(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    revokedAt: timestamp({ withTimezone: true }),
    replacedBy: uuid(),
  },
  (t) => [
    uniqueIndex('device_session_token_hash').on(t.tokenHash),
    index('device_session_account_device').on(t.accountId, t.deviceId),
  ],
)

export const returnKindEnum = pgEnum('oauth_return_kind', ['loopback', 'deeplink', 'web'])

/**
 * Um fluxo de login pelo navegador (Apple pela web) em andamento.
 *
 * Duas metades: o `state` amarra a ida à volta da Apple; o `handoff` amarra a
 * volta da Apple ao app, e só é trocado por sessão com o `code_verifier` que
 * só o app que começou o fluxo conhece (PKCE). Um link `pinhabook://`
 * interceptado por outro app não vale nada sem ele.
 */
export const oauthFlow = pgTable(
  'oauth_flow',
  {
    id: uuid().primaryKey().defaultRandom(),
    stateHash: text().notNull(),
    nonce: text().notNull(),
    codeChallenge: text().notNull(),
    returnKind: returnKindEnum().notNull(),
    returnPort: integer(),
    /** O `state` do próprio app, devolvido como veio, para ele conferir. */
    appState: text(),
    createdAt: createdAt(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    callbackAt: timestamp({ withTimezone: true }),
    accountId: uuid().references(() => account.id, { onDelete: 'cascade' }),
    handoffHash: text(),
    handoffExpiresAt: timestamp({ withTimezone: true }),
    handoffConsumedAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    uniqueIndex('oauth_flow_state_hash').on(t.stateHash),
    uniqueIndex('oauth_flow_handoff_hash').on(t.handoffHash),
    check('oauth_flow_port', sql`${t.returnPort} is null or ${t.returnPort} between 1024 and 65535`),
  ],
)

/**
 * Revogações da Apple que falharam e esperam nova tentativa.
 *
 * A conta já foi apagada quando a linha nasce, então ela não aponta para
 * ninguém: guarda só o token cifrado e o client_id, que é o que a chamada
 * precisa.
 */
export const appleRevocation = pgTable('apple_revocation', {
  id: uuid().primaryKey().defaultRandom(),
  tokenEncrypted: text().notNull(),
  clientId: text().notNull(),
  attempts: integer().notNull().default(0),
  nextAttemptAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  createdAt: createdAt(),
})

/**
 * O `nonce` da entrada com Google no site. A API sorteia, a página entrega ao
 * Google, e o `id_token` volta com ele dentro. Vale uma vez e por 10 minutos:
 * um `id_token` vazado não abre sessão de novo. Só o hash fica aqui; o valor
 * vai também num cookie `HttpOnly`, que prende a entrada ao navegador que pediu.
 */
export const webSignInNonce = pgTable(
  'web_sign_in_nonce',
  {
    nonceHash: text().primaryKey(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('web_sign_in_nonce_expires').on(t.expiresAt)],
)

// ===================================================================== lojas

/** `web` é a venda no site, cobrada pelo provedor de pagamento. As lojas ficaram de fora em 21/12/2026. */
export const storeEnum = pgEnum('store', ['apple', 'google', 'microsoft', 'web'])

export const entitlementStatusEnum = pgEnum('entitlement_status', [
  'active',
  /** A loja ainda tenta cobrar e mantém o acesso (grace period). */
  'grace',
  /** A cobrança falhou e a loja suspendeu o acesso (Google: on hold). */
  'on_hold',
  'expired',
  'revoked',
  'refunded',
  'pending',
])

/** Os planos vendidos. É dado, não código: preço muda sem deploy. */
export const storeProduct = pgTable(
  'store_product',
  {
    store: storeEnum().notNull(),
    productId: text().notNull(),
    period: text({ enum: ['monthly', 'yearly'] }).notNull(),
    /** Preço de tabela em centavos, para a receita estimada do backoffice. */
    priceCents: integer().notNull(),
    currency: text().notNull().default('BRL'),
    active: boolean().notNull().default(true),
  },
  (t) => [
    primaryKey({ columns: [t.store, t.productId] }),
    check('store_product_price', sql`${t.priceCents} >= 0`),
  ],
)

/**
 * O direito à nuvem, como a loja o confirmou. É esta tabela que libera envio
 * e sincronização — nunca o que o app diz.
 *
 * `store_ref` é o identificador estável da assinatura na loja: o
 * `originalTransactionId` da Apple, o primeiro `purchaseToken` da cadeia no
 * Google, o `recurrenceId` (ou id do item) na Microsoft.
 */
export const entitlement = pgTable(
  'entitlement',
  {
    id: uuid().primaryKey().defaultRandom(),
    /** `SET NULL` na exclusão: o registro financeiro fica, sem dono. */
    accountId: uuid().references(() => account.id, { onDelete: 'set null' }),
    store: storeEnum().notNull(),
    storeRef: text().notNull(),
    productId: text().notNull(),
    status: entitlementStatusEnum().notNull(),
    expiresAt: timestamp({ withTimezone: true }),
    autoRenew: boolean().notNull().default(true),
    environment: text({ enum: ['production', 'sandbox'] }).notNull().default('production'),
    /** Motivo de cancelamento em chave estável (`price`, `billing_error`…). */
    cancelReason: text(),
    lastVerifiedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    createdAt: createdAt(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('entitlement_store_ref').on(t.store, t.storeRef),
    index('entitlement_account').on(t.accountId),
  ],
)

/** Notificações das lojas já processadas: a loja reenvia, e repetir não pode mudar nada. */
export const storeEvent = pgTable(
  'store_event',
  {
    id: uuid().primaryKey().defaultRandom(),
    store: storeEnum().notNull(),
    notificationId: text().notNull(),
    type: text().notNull(),
    receivedAt: createdAt(),
    result: text().notNull(),
  },
  (t) => [uniqueIndex('store_event_notification').on(t.store, t.notificationId)],
)

// ============================================================ venda no site

export const billingMethodEnum = pgEnum('billing_method', ['card', 'pix'])

/**
 * Uma contratação feita no site. O direito de uso continua em `entitlement`
 * (store `web`, `store_ref` = id daqui); aqui fica o que a pessoa vê em
 * "Assinatura": plano, forma de pagamento, próxima cobrança, cancelamento.
 *
 * Nome, CPF e cartão ficam só no provedor. No cartão, a pessoa preenche tudo na
 * página dele; no Pix, nome e CPF passam por aqui a caminho dele, sem ficar.
 */
export const webSubscription = pgTable(
  'web_subscription',
  {
    id: uuid().primaryKey().defaultRandom(),
    /** `SET NULL` na exclusão da conta: o registro da cobrança fica, sem dono. */
    accountId: uuid().references(() => account.id, { onDelete: 'set null' }),
    productId: text().notNull(),
    /** Troca de plano pedida, que passa a valer na próxima cobrança. */
    nextProductId: text(),
    method: billingMethodEnum().notNull(),
    /** A página de pagamento no provedor. */
    checkoutRef: text(),
    checkoutUrl: text(),
    /** A recorrência no provedor. Só existe no cartão, depois do primeiro pagamento. */
    providerRef: text(),
    /** A cobrança Pix criada daqui, paga na nossa própria tela. */
    paymentRef: text(),
    /** Quem assina de novo antes de acabar não perde dias: o período novo começa aqui. */
    startsAfter: timestamp({ withTimezone: true }),
    /** Até quando está pago. Null enquanto nada foi pago. */
    paidUntil: timestamp({ withTimezone: true }),
    cardLastDigits: text(),
    /** A pessoa cancelou. Vale na hora; `providerCancelledAt` diz quando o provedor confirmou. */
    cancelledAt: timestamp({ withTimezone: true }),
    providerCancelledAt: timestamp({ withTimezone: true }),
    refundedAt: timestamp({ withTimezone: true }),
    /**
     * Troca de cartão: a contratação que esta substitui. O cartão é digitado numa
     * página nova do Asaas, e a recorrência nova só cobra quando o período pago acabar.
     */
    replacesId: uuid().references((): AnyPgColumn => webSubscription.id, { onDelete: 'set null' }),
    /** Na antiga: quem a substituiu. Só uma vence; outra que chegue depois é desfeita. */
    replacedById: uuid().references((): AnyPgColumn => webSubscription.id, { onDelete: 'set null' }),
    lastSyncedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('web_subscription_replaces').on(t.replacesId),
    uniqueIndex('web_subscription_checkout').on(t.checkoutRef),
    uniqueIndex('web_subscription_provider').on(t.providerRef),
    uniqueIndex('web_subscription_payment').on(t.paymentRef),
    index('web_subscription_account').on(t.accountId),
  ],
)

/** Cada cobrança, como o provedor a descreve. Reescrita a cada conferência. */
export const webPayment = pgTable(
  'web_payment',
  {
    /** O id no provedor. */
    id: text().primaryKey(),
    subscriptionId: uuid()
      .notNull()
      .references(() => webSubscription.id, { onDelete: 'cascade' }),
    productId: text().notNull(),
    amountCents: integer().notNull(),
    status: text({ enum: ['pending', 'paid', 'overdue', 'refunding', 'refunded', 'disputed'] }).notNull(),
    dueOn: text().notNull(),
    paidAt: timestamp({ withTimezone: true }),
    /** Página do provedor para pagar esta cobrança ou ver o comprovante. */
    payUrl: text(),
    receiptUrl: text(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('web_payment_subscription').on(t.subscriptionId)],
)

/** E-mails de serviço já enviados: o laço roda toda hora e não pode repetir. */
export const billingNotice = pgTable(
  'billing_notice',
  {
    subscriptionId: uuid()
      .notNull()
      .references(() => webSubscription.id, { onDelete: 'cascade' }),
    /** `activated`, `renewal_30:2027-12-21`… */
    kind: text().notNull(),
    sentAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.subscriptionId, t.kind] })],
)

/** E-mails da conta já enviados (boas-vindas, livros saindo da nuvem): o laço roda toda hora e não pode repetir. */
export const accountNotice = pgTable(
  'account_notice',
  {
    accountId: uuid()
      .notNull()
      .references(() => account.id, { onDelete: 'cascade' }),
    /** `welcome`, `cloud_leaving:2028-03-21`… */
    kind: text().notNull(),
    sentAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.accountId, t.kind] })],
)

// ============================================================ sincronização

/**
 * O relógio de mudanças de cada conta.
 *
 * `rev` é por conta e não global, e é incrementado com a linha travada: duas
 * escritas da mesma conta ficam em fila, e um `pull` nunca pula uma mudança
 * que tenha sido gravada com número menor depois de ele ter lido um maior —
 * o defeito clássico de sequência global com transações concorrentes.
 */
export const syncState = pgTable('sync_state', {
  accountId: uuid()
    .primaryKey()
    .references(() => account.id, { onDelete: 'cascade' }),
  rev: bigint({ mode: 'number' }).notNull().default(0),
  /** Lápides abaixo disto já foram apagadas: quem está atrás precisa ressincronizar. */
  floorRev: bigint({ mode: 'number' }).notNull().default(0),
})

/**
 * Um registro sincronizado: livro, posição, marcador, destaque, palavra,
 * ocorrência, estatística do dia ou ajuste.
 *
 * Tabela única com `data` validado por coleção (ver `modules/sync.ts`), e não
 * uma tabela por tipo: as regras de conflito são de quatro tipos só, e o
 * `pull` vira uma consulta.
 *
 * `natural_key` existe para as coleções que têm identidade além do id: a
 * palavra é única por termo, a estatística por aparelho e dia, a posição por
 * livro. Dois aparelhos que criam a mesma palavra offline geram ids
 * diferentes; a chave natural é o que junta os dois.
 */
export const syncItem = pgTable(
  'sync_item',
  {
    accountId: uuid()
      .notNull()
      .references(() => account.id, { onDelete: 'cascade' }),
    collection: text().notNull(),
    id: uuid().notNull(),
    rev: bigint({ mode: 'number' }).notNull(),
    naturalKey: text(),
    data: jsonb().notNull().default({}),
    /** O relógio do aparelho que escreveu — é ele que decide o "último vence". */
    clientUpdatedAt: timestamp({ withTimezone: true }).notNull(),
    deletedAt: timestamp({ withTimezone: true }),
    deviceId: text(),
    serverUpdatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.accountId, t.collection, t.id] }),
    index('sync_item_account_rev').on(t.accountId, t.rev),
    uniqueIndex('sync_item_natural_key').on(t.accountId, t.collection, t.naturalKey),
  ],
)

// ================================================================= arquivos

/**
 * O conteúdo de um arquivo, guardado uma vez só pelo SHA-256 que o
 * **servidor** calculou depois de receber todos os bytes.
 *
 * Dois leitores com o mesmo PDF ocupam o disco uma vez — mas cada um enviou o
 * arquivo inteiro. Ver `modules/cloudFiles.ts` para o porquê de a
 * desduplicação entre contas nunca pular o envio.
 */
export const blob = pgTable('blob', {
  sha256: text().primaryKey(),
  sizeBytes: bigint({ mode: 'number' }).notNull(),
  storageKey: text().notNull(),
  createdAt: createdAt(),
})

export const bookFormatEnum = pgEnum('book_format', ['pdf', 'epub', 'mobi', 'azw3', 'fb2', 'cbz', 'txt'])

/** Um livro na nuvem de uma conta, identificado pelo MD5 que o app já calcula. */
export const cloudFile = pgTable(
  'cloud_file',
  {
    id: uuid().primaryKey().defaultRandom(),
    accountId: uuid()
      .notNull()
      .references(() => account.id, { onDelete: 'cascade' }),
    md5: text().notNull(),
    sha256: text()
      .notNull()
      .references(() => blob.sha256, { onDelete: 'restrict' }),
    sizeBytes: bigint({ mode: 'number' }).notNull(),
    format: bookFormatEnum().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('cloud_file_account_md5').on(t.accountId, t.md5),
    index('cloud_file_sha256').on(t.sha256),
  ],
)

/** Um envio em partes, retomável pelo `received_bytes`. */
export const uploadSession = pgTable(
  'upload_session',
  {
    id: uuid().primaryKey().defaultRandom(),
    accountId: uuid()
      .notNull()
      .references(() => account.id, { onDelete: 'cascade' }),
    md5: text().notNull(),
    sizeBytes: bigint({ mode: 'number' }).notNull(),
    format: bookFormatEnum().notNull(),
    receivedBytes: bigint({ mode: 'number' }).notNull().default(0),
    tempKey: text().notNull(),
    createdAt: createdAt(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    completedAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    index('upload_session_account').on(t.accountId),
    check('upload_session_progress', sql`${t.receivedBytes} between 0 and ${t.sizeBytes}`),
  ],
)

// ================================================================ analytics

/**
 * Eventos brutos. **Particionada por mês** na migração 0000 — o Drizzle só
 * conhece as colunas. A chave primária inclui `ts` porque o Postgres exige a
 * chave de partição em toda restrição única de tabela particionada; o
 * reenvio do mesmo evento repete o mesmo `ts`, então continua idempotente.
 *
 * Sem chave estrangeira para `account`: a exclusão apaga os eventos de forma
 * explícita (ver `modules/account.ts`), e FK em tabela particionada grande
 * custa caro em toda exclusão de conta.
 */
export const events = pgTable(
  'events',
  {
    eventId: uuid().notNull(),
    ts: timestamp({ withTimezone: true }).notNull(),
    receivedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    anonId: uuid().notNull(),
    userId: uuid(),
    platform: platformEnum().notNull(),
    appVersion: text().notNull(),
    name: text().notNull(),
    props: jsonb().notNull().default({}),
    schemaVersion: integer().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.eventId, t.ts] }),
    index('events_name_ts').on(t.name, t.ts),
    index('events_anon_ts').on(t.anonId, t.ts),
    index('events_user').on(t.userId),
  ],
)

/** Instalação anônima ligada a uma conta, quando a pessoa entra com consentimento. */
export const identities = pgTable(
  'identities',
  {
    anonId: uuid().primaryKey(),
    userId: uuid()
      .notNull()
      .references(() => account.id, { onDelete: 'cascade' }),
    linkedAt: createdAt(),
  },
  (t) => [index('identities_user').on(t.userId)],
)

/** O que sobra depois da retenção: números por dia, sem ninguém dentro. */
export const dailyMetrics = pgTable(
  'daily_metrics',
  {
    day: date().notNull(),
    platform: text().notNull(),
    metric: text().notNull(),
    value: numeric().notNull(),
  },
  (t) => [primaryKey({ columns: [t.day, t.platform, t.metric] })],
)

/**
 * Por que eventos foram recusados, contado por dia. **Sem o conteúdo**:
 * guardar o evento recusado seria guardar justamente o que a lista fechada
 * existe para não guardar.
 */
export const analyticsRejection = pgTable(
  'analytics_rejection',
  {
    day: date().notNull(),
    reason: text().notNull(),
    /** Nome do evento, só se estiver no catálogo; desconhecido vira `unknown`. */
    eventName: text().notNull(),
    count: integer().notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.day, t.reason, t.eventName] })],
)

/**
 * O consentimento de quem tem conta, como histórico. Serve aos eventos que o
 * próprio servidor gera (`sync_completed`): sem `granted` aqui, ele não emite.
 */
export const analyticsConsent = pgTable(
  'analytics_consent',
  {
    id: bigserial({ mode: 'number' }).primaryKey(),
    accountId: uuid()
      .notNull()
      .references(() => account.id, { onDelete: 'cascade' }),
    granted: boolean().notNull(),
    noticeVersion: text().notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('analytics_consent_account').on(t.accountId, t.createdAt)],
)

/**
 * O aceite dos termos, como histórico: qual versão, e quando. É a prova do
 * aceite, e o que evita perguntar de novo em outro aparelho.
 */
export const termsAcceptance = pgTable(
  'terms_acceptance',
  {
    id: bigserial({ mode: 'number' }).primaryKey(),
    accountId: uuid()
      .notNull()
      .references(() => account.id, { onDelete: 'cascade' }),
    /** A data do texto aceito (`TERMS_VERSION` nos apps). */
    version: text().notNull(),
    acceptedAt: createdAt(),
  },
  (t) => [uniqueIndex('terms_acceptance_account_version').on(t.accountId, t.version)],
)

// =============================================================== backoffice

export const adminRoleEnum = pgEnum('admin_role', ['admin', 'analyst'])

/**
 * Quem entra no backoffice. Lista fechada, como o `staff_account` do
 * Bardofolk: entrar com Google prova quem você é, não que trabalha aqui.
 *
 * `analyst` vê números agregados; só `admin` abre uma conta, exporta ou exclui.
 */
export const adminAccount = pgTable(
  'admin_account',
  {
    id: uuid().primaryKey().defaultRandom(),
    email: text().notNull(),
    name: text().notNull(),
    role: adminRoleEnum().notNull().default('analyst'),
    active: boolean().notNull().default(true),
    createdAt: createdAt(),
    lastLoginAt: timestamp({ withTimezone: true }),
  },
  (t) => [uniqueIndex('admin_account_email').on(sql`lower(${t.email})`)],
)

/**
 * O rastro do backoffice. Toda ação sensível passa por aqui, **inclusive
 * ler**: abrir o detalhe de uma conta é acesso a dado pessoal, e a pergunta
 * "quem olhou a conta de fulano" precisa de resposta.
 *
 * `detail` nunca leva dado pessoal: o alvo é sempre o pseudônimo ou o id.
 */
export const adminAudit = pgTable(
  'admin_audit',
  {
    id: uuid().primaryKey().defaultRandom(),
    at: createdAt(),
    adminId: uuid()
      .notNull()
      .references(() => adminAccount.id, { onDelete: 'restrict' }),
    action: text().notNull(),
    targetType: text(),
    target: text(),
    ip: text(),
    detail: jsonb(),
  },
  (t) => [index('admin_audit_at').on(t.at), index('admin_audit_admin').on(t.adminId)],
)

/**
 * Todo pedido ao backoffice, aceito ou não: quem entrou, quem tentou entrar e
 * foi recusado, quem chamou com token vencido ou inválido, quem sondou um
 * caminho que não existe. É o que responde "alguém tentou entrar?".
 *
 * `emailEncrypted` só existe na tentativa de entrada de quem não está na
 * lista (o e-mail que o Google confirmou, cifrado como o das contas): quem
 * entrou já é `adminId`. `path` é o caminho da rota, sem ids nem consulta.
 * Fica 12 meses (`jobs`), como os eventos.
 */
export const adminAccessLog = pgTable(
  'admin_access_log',
  {
    id: bigserial({ mode: 'number' }).primaryKey(),
    at: createdAt(),
    /** `ok`, `login`, `login_denied`, `denied` (sem token, token inválido, fora da lista, sem papel), `not_found`, `error`. */
    outcome: text().notNull(),
    method: text().notNull(),
    path: text().notNull(),
    status: integer().notNull(),
    /** O código do erro devolvido, quando houve (ADMIN_NOT_ALLOWED, ADMIN_TOKEN_INVALID…). */
    code: text(),
    // A equipe sai por desativação, não por exclusão; o set null só existe para a exclusão não travar.
    adminId: uuid().references(() => adminAccount.id, { onDelete: 'set null' }),
    emailEncrypted: text(),
    ip: text(),
    userAgent: text(),
    /**
     * Repetições da mesma recusa sem conta (mesmo IP, caminho, desfecho e código, em 10 minutos)
     * somam aqui em vez de virar linhas novas: quem martela a porta continua registrado, sem
     * conseguir encher o banco.
     */
    hits: integer().notNull().default(1),
    lastAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('admin_access_log_at').on(t.at), index('admin_access_log_outcome').on(t.outcome, t.at), index('admin_access_log_ip').on(t.ip, t.lastAt)],
)

export const privacyRequestKindEnum = pgEnum('privacy_request_kind', ['export', 'delete'])

/**
 * Pedidos LGPD/GDPR atendidos, para a tela B06. Guarda o pseudônimo e não a
 * conta: depois de uma exclusão, a conta não existe — e o pedido precisa
 * continuar provado.
 */
export const privacyRequest = pgTable(
  'privacy_request',
  {
    id: uuid().primaryKey().defaultRandom(),
    kind: privacyRequestKindEnum().notNull(),
    origin: text({ enum: ['app', 'backoffice', 'retention'] }).notNull(),
    subjectPseudonym: text().notNull(),
    adminId: uuid().references(() => adminAccount.id, { onDelete: 'restrict' }),
    createdAt: createdAt(),
    completedAt: timestamp({ withTimezone: true }),
    /** Contagens do que saiu (`{"syncItems": 120, "files": 3}`), nunca o conteúdo. */
    summary: jsonb(),
  },
  (t) => [index('privacy_request_created').on(t.createdAt)],
)

// ===================================================================== clubes

/*
  Clubes de leitura (docs/CLUBES-DE-LEITURA.md). Primeira versão: só clube
  fechado e gratuito, por convite ou com aprovação.

  Regra de dado: o que é da pessoa (perfil público, participação, mensagens,
  bloqueios, avisos) some com a conta, por `CASCADE`. O que é registro de
  moderação (denúncia) fica, sem dono (`SET NULL`).

  Fora do perfil público, nenhum outro participante vê o id da conta: o que
  circula entre pessoas é o `publicId` do perfil.
*/

/**
 * O nome e o avatar que os outros veem nos clubes. Criado só ao entrar no
 * primeiro clube; a conta continua sem nome. Avatar ilustrado (1 a 6), sem foto.
 */
export const publicProfile = pgTable(
  'public_profile',
  {
    accountId: uuid()
      .primaryKey()
      .references(() => account.id, { onDelete: 'cascade' }),
    publicId: uuid().notNull().defaultRandom(),
    displayName: text().notNull(),
    avatar: integer().notNull(),
    /** Clubes só para maiores de 18 no lançamento: a pessoa confirma, o app usa o sinal da loja. */
    adultConfirmedAt: timestamp({ withTimezone: true }).notNull(),
    /** Aceite das regras de convivência, exigido antes de entrar ou criar. */
    rulesAcceptedAt: timestamp({ withTimezone: true }).notNull(),
    createdAt: createdAt(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('public_profile_public_id').on(t.publicId), check('public_profile_avatar', sql`${t.avatar} between 1 and 6`)],
)

export const clubJoinPolicyEnum = pgEnum('club_join_policy', ['invite', 'approval', 'open'])
/**
 * Na busca de clubes ("Descobrir"): quem criou pede (`pending`), a revisão no
 * backoffice aprova (`listed`) ou recusa (`rejected`). `hidden` não aparece.
 */
export const clubListingEnum = pgEnum('club_listing', ['hidden', 'pending', 'listed', 'rejected'])
/** `read_only`: o dono ficou sem assinatura além do aviso. `suspended`: decisão da moderação. */
export const clubStatusEnum = pgEnum('club_status', ['active', 'read_only', 'suspended', 'closed'])

export const club = pgTable(
  'club',
  {
    id: uuid().primaryKey().defaultRandom(),
    name: text().notNull(),
    about: text(),
    joinPolicy: clubJoinPolicyEnum().notNull().default('invite'),
    status: clubStatusEnum().notNull().default('active'),
    listing: clubListingEnum().notNull().default('hidden'),
    /** Quando pediu para aparecer ou mudou nome e sobre: a fila da revisão anda por aqui. */
    listingRequestedAt: timestamp({ withTimezone: true }),
    listingReviewedAt: timestamp({ withTimezone: true }),
    /** Sem custo até 30 pessoas (decisão de 23/12); acima disso, lista de espera até o dono escolher a faixa. */
    memberLimit: integer().notNull().default(30),
    /** Quando o aviso de assinatura vencida começou (30 dias até ficar só leitura). */
    ownerLapsedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
    closedAt: timestamp({ withTimezone: true }),
  },
  (t) => [index('club_status').on(t.status), index('club_listing').on(t.listing)],
)

export const clubRoleEnum = pgEnum('club_role', ['owner', 'moderator', 'member'])
export const clubMemberStatusEnum = pgEnum('club_member_status', ['active', 'pending', 'waitlisted', 'removed'])

export const clubMember = pgTable(
  'club_member',
  {
    clubId: uuid()
      .notNull()
      .references(() => club.id, { onDelete: 'cascade' }),
    accountId: uuid()
      .notNull()
      .references(() => account.id, { onDelete: 'cascade' }),
    role: clubRoleEnum().notNull().default('member'),
    status: clubMemberStatusEnum().notNull().default('active'),
    /** Em que capítulo a pessoa está: abre as conversas sem spoiler. O app informa. */
    progressChapter: integer(),
    /** Se o clube vê o progresso dela. Desligado por padrão. */
    shareProgress: boolean().notNull().default(false),
    joinedAt: createdAt(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.clubId, t.accountId] }), index('club_member_account').on(t.accountId)],
)

/** Link de convite. Só o hash do código fica aqui; o código aparece uma vez, para quem criou. */
export const clubInvite = pgTable(
  'club_invite',
  {
    id: uuid().primaryKey().defaultRandom(),
    clubId: uuid()
      .notNull()
      .references(() => club.id, { onDelete: 'cascade' }),
    codeHash: text().notNull(),
    createdBy: uuid().references(() => account.id, { onDelete: 'set null' }),
    maxUses: integer().notNull().default(25),
    uses: integer().notNull().default(0),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    revokedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('club_invite_code').on(t.codeHash), index('club_invite_club').on(t.clubId)],
)

/**
 * O livro do clube. Um só é o atual; os anteriores ficam para a estante do clube.
 * Os próximos esperam na fila (`upcomingPosition`), sem cronograma: ele é feito
 * quando chega a vez. Na fila, `chapters` é 0 até lá.
 */
export const clubBook = pgTable(
  'club_book',
  {
    id: uuid().primaryKey().defaultRandom(),
    clubId: uuid()
      .notNull()
      .references(() => club.id, { onDelete: 'cascade' }),
    title: text().notNull(),
    author: text(),
    isbn: text(),
    coverUrl: text(),
    chapters: integer().notNull(),
    current: boolean().notNull().default(true),
    upcomingPosition: integer(),
    createdAt: createdAt(),
  },
  (t) => [index('club_book_club').on(t.clubId), uniqueIndex('club_book_one_current').on(t.clubId).where(sql`${t.current}`)],
)

/** Onde comprar o livro impresso: até três por livro, só `https`. A comissão é toda do criador. */
export const clubBookLink = pgTable(
  'club_book_link',
  {
    id: uuid().primaryKey().defaultRandom(),
    bookId: uuid()
      .notNull()
      .references(() => clubBook.id, { onDelete: 'cascade' }),
    label: text().notNull(),
    url: text().notNull(),
    partnership: boolean().notNull().default(false),
    clicks: integer().notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [index('club_book_link_book').on(t.bookId)],
)

/**
 * Quem já clicou hoje em cada link de compra: um clique por conta, link e dia
 * conta na parceria, para a métrica não inflar com cliques em laço. Só serve
 * para deduplicar, e sai depois de dois dias (jobs).
 */
export const clubLinkClick = pgTable(
  'club_link_click',
  {
    linkId: uuid()
      .notNull()
      .references(() => clubBookLink.id, { onDelete: 'cascade' }),
    accountId: uuid()
      .notNull()
      .references(() => account.id, { onDelete: 'cascade' }),
    day: date().notNull(),
  },
  (t) => [primaryKey({ columns: [t.linkId, t.accountId, t.day] }), index('club_link_click_day').on(t.day)],
)

/** O cronograma, por capítulo e não por página: a página muda de uma edição para outra. */
export const clubStage = pgTable(
  'club_stage',
  {
    id: uuid().primaryKey().defaultRandom(),
    bookId: uuid()
      .notNull()
      .references(() => clubBook.id, { onDelete: 'cascade' }),
    position: integer().notNull(),
    firstChapter: integer().notNull(),
    lastChapter: integer().notNull(),
    dueOn: date().notNull(),
  },
  (t) => [uniqueIndex('club_stage_position').on(t.bookId, t.position), check('club_stage_range', sql`${t.firstChapter} <= ${t.lastChapter}`)],
)

/** Mensagem da conversa de uma etapa. Só texto: sem anexo, imagem nem link de participante. */
export const clubPost = pgTable(
  'club_post',
  {
    id: uuid().primaryKey().defaultRandom(),
    clubId: uuid()
      .notNull()
      .references(() => club.id, { onDelete: 'cascade' }),
    stageId: uuid()
      .notNull()
      .references(() => clubStage.id, { onDelete: 'cascade' }),
    authorId: uuid()
      .notNull()
      .references(() => account.id, { onDelete: 'cascade' }),
    replyToId: uuid(),
    body: text().notNull(),
    createdAt: createdAt(),
    /** Ocultada pela moderação. Fica no banco para a denúncia ter contexto. */
    hiddenAt: timestamp({ withTimezone: true }),
  },
  (t) => [index('club_post_stage').on(t.stageId, t.createdAt), index('club_post_author').on(t.authorId)],
)

export const clubReactionEnum = pgEnum('club_reaction', ['agree', 'love', 'hmm'])

export const clubPostReaction = pgTable(
  'club_post_reaction',
  {
    postId: uuid()
      .notNull()
      .references(() => clubPost.id, { onDelete: 'cascade' }),
    accountId: uuid()
      .notNull()
      .references(() => account.id, { onDelete: 'cascade' }),
    kind: clubReactionEnum().notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.postId, t.accountId, t.kind] })],
)

/** Encontro por vídeo. O link da sala só é mostrado aos participantes, com a sala aberta. */
export const clubMeeting = pgTable(
  'club_meeting',
  {
    id: uuid().primaryKey().defaultRandom(),
    clubId: uuid()
      .notNull()
      .references(() => club.id, { onDelete: 'cascade' }),
    stageId: uuid().references(() => clubStage.id, { onDelete: 'set null' }),
    startsAt: timestamp({ withTimezone: true }).notNull(),
    endsAt: timestamp({ withTimezone: true }).notNull(),
    roomUrl: text(),
    note: text(),
    createdBy: uuid().references(() => account.id, { onDelete: 'set null' }),
    openedAt: timestamp({ withTimezone: true }),
    closedAt: timestamp({ withTimezone: true }),
    cancelledAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index('club_meeting_club').on(t.clubId, t.startsAt)],
)

export const clubMeetingRsvp = pgTable(
  'club_meeting_rsvp',
  {
    meetingId: uuid()
      .notNull()
      .references(() => clubMeeting.id, { onDelete: 'cascade' }),
    accountId: uuid()
      .notNull()
      .references(() => account.id, { onDelete: 'cascade' }),
    going: boolean().notNull(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.meetingId, t.accountId] })],
)

/** "Não ver mais as mensagens de…". De um lado só: quem foi bloqueado não fica sabendo. */
export const accountBlock = pgTable(
  'account_block',
  {
    blockerId: uuid()
      .notNull()
      .references(() => account.id, { onDelete: 'cascade' }),
    blockedId: uuid()
      .notNull()
      .references(() => account.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.blockerId, t.blockedId] })],
)

export const reportReasonEnum = pgEnum('report_reason', ['spoiler', 'offense', 'spam', 'inappropriate', 'other', 'scam'])
export const reportStatusEnum = pgEnum('report_status', ['open', 'resolved', 'dismissed'])
export const reportActionEnum = pgEnum('report_action', ['hide_post', 'warn', 'remove_member', 'suspend_club', 'dismiss', 'remove_link'])

/**
 * Denúncia de mensagem ou de link de compra. Registro de moderação: sobrevive
 * às contas envolvidas (`SET NULL`), sem guardar cópia da mensagem — se a
 * autora excluir a conta, a mensagem vai junto, como manda a exclusão.
 *
 * Do link fica o endereço (`linkUrl`): é público no clube, e o dono pode salvar
 * os links de novo a qualquer hora, o que troca o `linkId`. Pelo endereço a
 * moderação ainda acha o link e impede que ele volte.
 */
export const contentReport = pgTable(
  'content_report',
  {
    id: uuid().primaryKey().defaultRandom(),
    clubId: uuid().references(() => club.id, { onDelete: 'set null' }),
    postId: uuid().references(() => clubPost.id, { onDelete: 'set null' }),
    linkId: uuid().references(() => clubBookLink.id, { onDelete: 'set null' }),
    linkUrl: text(),
    reporterId: uuid().references(() => account.id, { onDelete: 'set null' }),
    reportedId: uuid().references(() => account.id, { onDelete: 'set null' }),
    reason: reportReasonEnum().notNull(),
    note: text(),
    status: reportStatusEnum().notNull().default('open'),
    /** Resposta em até 2 dias úteis. */
    dueAt: timestamp({ withTimezone: true }).notNull(),
    action: reportActionEnum(),
    resolvedBy: uuid().references(() => adminAccount.id, { onDelete: 'restrict' }),
    resolvedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    index('content_report_open').on(t.status, t.dueAt),
    uniqueIndex('content_report_once').on(t.postId, t.reporterId).where(sql`${t.status} = 'open'`),
    uniqueIndex('content_report_link_once').on(t.clubId, t.linkUrl, t.reporterId).where(sql`${t.status} = 'open' and ${t.linkUrl} is not null`),
  ],
)

// ===================================================================== avisos

export const pushPlatformEnum = pgEnum('push_platform', ['android', 'ios'])
export const localeEnum = pgEnum('app_locale', ['pt', 'en', 'es'])

/** Onde entregar avisos fora do app. No Android, o token do Firebase Cloud Messaging. */
export const pushToken = pgTable(
  'push_token',
  {
    id: uuid().primaryKey().defaultRandom(),
    accountId: uuid()
      .notNull()
      .references(() => account.id, { onDelete: 'cascade' }),
    token: text().notNull(),
    platform: pushPlatformEnum().notNull(),
    /** A língua do app: o aviso chega já escrito, com o app fechado. */
    locale: localeEnum().notNull().default('pt'),
    createdAt: createdAt(),
    lastSeenAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('push_token_token').on(t.token), index('push_token_account').on(t.accountId)],
)

/** O que a pessoa quer receber, por tipo. Sem linha, vale o padrão: tudo ligado. */
export const notificationPreference = pgTable('notification_preference', {
  accountId: uuid()
    .primaryKey()
    .references(() => account.id, { onDelete: 'cascade' }),
  meetings: boolean().notNull().default(true),
  roomOpen: boolean().notNull().default(true),
  messages: boolean().notNull().default(true),
  invites: boolean().notNull().default(true),
  updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
})

export const notificationKindEnum = pgEnum('notification_kind', ['room_open', 'reply', 'join_request', 'join_approved', 'report_answered', 'moderation_warning', 'removed_from_club', 'club_read_only', 'owner_lapsing', 'club_listed', 'club_listing_rejected'])

/**
 * Cada aviso: é a caixa de entrada do app (o Windows lê daqui com o app aberto)
 * e a fila de envio do push. Os dados (`payload`) são ids e números, nunca o
 * texto de uma mensagem.
 */
export const notification = pgTable(
  'notification',
  {
    id: bigserial({ mode: 'number' }).primaryKey(),
    accountId: uuid()
      .notNull()
      .references(() => account.id, { onDelete: 'cascade' }),
    kind: notificationKindEnum().notNull(),
    clubId: uuid().references(() => club.id, { onDelete: 'cascade' }),
    payload: jsonb().notNull().default({}),
    createdAt: createdAt(),
    readAt: timestamp({ withTimezone: true }),
    /** Push: `null` ainda não tentou; preenchido quando entregou, desistiu ou não havia para onde. */
    pushedAt: timestamp({ withTimezone: true }),
    pushAttempts: integer().notNull().default(0),
  },
  (t) => [index('notification_account').on(t.accountId, t.id), index('notification_push_pending').on(t.createdAt).where(sql`${t.pushedAt} is null`)],
)
