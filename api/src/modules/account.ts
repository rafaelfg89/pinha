/**
 * A conta: entrar, ver, exportar e excluir.
 *
 * **Login social é o cadastro.** Não existe cadastro por e-mail nem senha: a
 * primeira entrada com Google ou Apple cria a conta. Quem entra com Google e
 * depois com Apple usando o mesmo e-mail **verificado** cai na mesma conta —
 * senão a biblioteca "sumiria" aos olhos da pessoa. Sem e-mail verificado não
 * há ligação: seria tomada de conta.
 *
 * A Apple pode esconder o e-mail (relay `privaterelay.appleid.com`). Aí as
 * duas entradas viram duas contas, e é o comportamento honesto: não temos
 * como provar que são a mesma pessoa.
 */

import { randomUUID } from 'node:crypto'
import { and, desc, eq, gte, inArray, or, sql } from 'drizzle-orm'
import type { Database } from '../db/client.ts'
import {
  account,
  accountNotice,
  analyticsConsent,
  appleRevocation,
  cloudFile,
  deviceSession,
  events,
  identities,
  privacyRequest,
  socialIdentity,
  syncItem,
  termsAcceptance,
} from '../db/schema.ts'
import { decrypt, encrypt, lookupHash, pseudonymFor } from '../lib/crypto.ts'
import { DomainError, errors } from '../lib/http.ts'
import { revokeAppleToken, type SocialProfile } from '../auth/providers.ts'
import { openSession, type DeviceInfo, type TokenPair } from '../auth/session.ts'
import { cloudAccess, listEntitlements, type CloudAccess } from './entitlements.ts'
import { cloudUsage } from './cloudFiles.ts'
import { billingSummary, cancelAllForAccount } from './billing.ts'
import { closeClubsOwnedBy, exportClubMemberships } from './clubs.ts'
import { exportPosts } from './conversation.ts'

export type SignInExtras = {
  device: DeviceInfo
  /** A instalação anônima do analytics, só quando a pessoa consentiu. */
  anonId?: string
  /** Refresh token da Apple já trocado, para a revogação futura. */
  apple?: { refreshToken: string; clientId: string } | null
}

export type PublicAccount = {
  id: string
  email: string | null
  providers: Array<'google' | 'apple'>
  storeAccountToken: string
  cloud: CloudAccess
  /** A versão mais nova dos termos que a conta aceitou. Null: o app mostra os termos. */
  termsVersion: string | null
  createdAt: string
}

export type SignInResult = TokenPair & { account: PublicAccount; newAccount: boolean }

export async function signIn(db: Database, profile: SocialProfile, extras: SignInExtras): Promise<SignInResult> {
  const { accountId, newAccount } = await resolveAccount(db, profile, extras.apple ?? null)

  if (extras.anonId) await linkInstallation(db, extras.anonId, accountId)

  const tokens = await openSession(db, { accountId, ...extras.device })
  return { ...tokens, account: await publicAccount(db, accountId), newAccount }
}

/**
 * Acha ou cria a conta de um perfil social, sem abrir sessão. O fluxo web da
 * Apple usa isto sozinho: a sessão só abre quando o app troca o código de
 * passagem (ver `auth/webFlow.ts`).
 */
export async function resolveAccount(
  db: Database,
  profile: SocialProfile,
  apple: { refreshToken: string; clientId: string } | null,
): Promise<{ accountId: string; newAccount: boolean }> {
  return db.transaction(async (tx) => {
    const appleColumns = apple
      ? {
          appleRefreshTokenEncrypted: encrypt(apple.refreshToken),
          appleClientId: apple.clientId,
        }
      : {}

    const [linked] = await tx
      .select({ id: socialIdentity.id, accountId: socialIdentity.accountId })
      .from(socialIdentity)
      .where(and(eq(socialIdentity.provider, profile.provider), eq(socialIdentity.subject, profile.subject)))
      .limit(1)

    if (linked) {
      await tx
        .update(socialIdentity)
        .set({ lastUsedAt: new Date(), ...appleColumns })
        .where(eq(socialIdentity.id, linked.id))
      await tx.update(account).set({ lastSeenAt: new Date() }).where(eq(account.id, linked.accountId))
      // A conta nasceu sem e-mail (Apple escondido) e agora o provedor mandou um.
      // Só se nenhuma outra conta usa esse e-mail: o índice único recusaria,
      // e um erro dentro da transação a derrubaria inteira.
      if (profile.email) {
        const hash = lookupHash(profile.email)
        const [taken] = await tx.select({ id: account.id }).from(account).where(eq(account.emailHash, hash)).limit(1)
        if (!taken) {
          await tx
            .update(account)
            .set({ emailHash: hash, emailEncrypted: encrypt(profile.email) })
            .where(and(eq(account.id, linked.accountId), sql`${account.emailHash} is null`))
        }
      }
      return { accountId: linked.accountId, newAccount: false }
    }

    let targetId: string | null = null
    if (profile.email && profile.emailVerified) {
      const [byEmail] = await tx
        .select({ id: account.id })
        .from(account)
        .where(eq(account.emailHash, lookupHash(profile.email)))
        .limit(1)
      targetId = byEmail?.id ?? null
    }

    const isNew = targetId === null
    if (!targetId) {
      targetId = randomUUID()
      await tx.insert(account).values({
        id: targetId,
        pseudonym: pseudonymFor(targetId),
        emailHash: profile.email ? lookupHash(profile.email) : null,
        emailEncrypted: profile.email ? encrypt(profile.email) : null,
      })
    }

    await tx.insert(socialIdentity).values({
      accountId: targetId,
      provider: profile.provider,
      subject: profile.subject,
      ...appleColumns,
    })

    return { accountId: targetId, newAccount: isNew }
  })
}

/**
 * Liga a instalação anônima à conta. Só é chamado quando o app manda o
 * `anonId`, e o app só manda com consentimento do analytics.
 *
 * Um aparelho compartilhado troca de dono: a ligação acompanha a última conta
 * que entrou, e o histórico antigo continua com o anônimo que tinha.
 */
export async function linkInstallation(db: Database, anonId: string, accountId: string) {
  await db
    .insert(identities)
    .values({ anonId, userId: accountId })
    .onConflictDoUpdate({ target: identities.anonId, set: { userId: accountId, linkedAt: new Date() } })
}

export async function publicAccount(db: Database, accountId: string): Promise<PublicAccount> {
  const [row] = await db.select().from(account).where(eq(account.id, accountId)).limit(1)
  if (!row) throw errors.notFound('Conta', 'ACCOUNT_NOT_FOUND')

  const providers = await db
    .select({ provider: socialIdentity.provider })
    .from(socialIdentity)
    .where(eq(socialIdentity.accountId, accountId))

  const [terms] = await db
    .select({ version: termsAcceptance.version })
    .from(termsAcceptance)
    .where(eq(termsAcceptance.accountId, accountId))
    .orderBy(desc(termsAcceptance.version))
    .limit(1)

  return {
    id: row.id,
    email: row.emailEncrypted ? safeDecrypt(row.emailEncrypted) : null,
    providers: [...new Set(providers.map((p) => p.provider))],
    storeAccountToken: row.storeAccountToken,
    cloud: await cloudAccess(db, accountId),
    termsVersion: terms?.version ?? null,
    createdAt: row.createdAt.toISOString(),
  }
}

/** Registra o aceite. Repetir a mesma versão não muda a data do primeiro aceite. */
export async function acceptTerms(db: Database, accountId: string, version: string): Promise<void> {
  await db.insert(termsAcceptance).values({ accountId, version }).onConflictDoNothing()
}

/** Recusa a conta que ainda não aceitou esta versão dos termos (ou uma mais nova). */
export async function requireTerms(db: Database, accountId: string, version: string) {
  const [accepted] = await db
    .select({ version: termsAcceptance.version })
    .from(termsAcceptance)
    .where(and(eq(termsAcceptance.accountId, accountId), gte(termsAcceptance.version, version)))
    .limit(1)
  if (!accepted) throw new DomainError(403, 'TERMS_REQUIRED', `A conta não aceitou os termos de ${version}`)
}

function safeDecrypt(sealed: string): string | null {
  try {
    return decrypt(sealed)
  } catch {
    return null
  }
}

/**
 * Tudo que o servidor tem sobre a pessoa, em JSON (LGPD art. 18, II e V).
 *
 * Os arquivos dos livros não vão dentro — vão como lista com URL assinada,
 * que o app baixa. Um JSON de 10 GB não serve a ninguém.
 */
export async function exportAccount(db: Database, accountId: string) {
  const me = await publicAccount(db, accountId)
  const [items, files, sessions, consent, terms, installs, purchases, billing] = await Promise.all([
    db
      .select({
        collection: syncItem.collection,
        id: syncItem.id,
        data: syncItem.data,
        updatedAt: syncItem.clientUpdatedAt,
        deletedAt: syncItem.deletedAt,
      })
      .from(syncItem)
      .where(eq(syncItem.accountId, accountId)),
    db
      .select({ md5: cloudFile.md5, sizeBytes: cloudFile.sizeBytes, format: cloudFile.format, createdAt: cloudFile.createdAt })
      .from(cloudFile)
      .where(eq(cloudFile.accountId, accountId)),
    db
      .select({
        platform: deviceSession.platform,
        appVersion: deviceSession.appVersion,
        createdAt: deviceSession.createdAt,
        revokedAt: deviceSession.revokedAt,
      })
      .from(deviceSession)
      .where(eq(deviceSession.accountId, accountId)),
    db
      .select({ granted: analyticsConsent.granted, at: analyticsConsent.createdAt })
      .from(analyticsConsent)
      .where(eq(analyticsConsent.accountId, accountId)),
    db
      .select({ version: termsAcceptance.version, acceptedAt: termsAcceptance.acceptedAt })
      .from(termsAcceptance)
      .where(eq(termsAcceptance.accountId, accountId)),
    db.select({ anonId: identities.anonId }).from(identities).where(eq(identities.userId, accountId)),
    listEntitlements(db, accountId),
    billingSummary(db, accountId),
  ])

  const [clubs, posts] = await Promise.all([exportClubMemberships(db, accountId), exportPosts(db, accountId)])
  const anonIds = installs.map((i) => i.anonId)
  const [mailRow] = await db.select({ offersOptedOutAt: account.offersOptedOutAt }).from(account).where(eq(account.id, accountId)).limit(1)
  const notices = await db.select({ kind: accountNotice.kind, sentAt: accountNotice.sentAt }).from(accountNotice).where(eq(accountNotice.accountId, accountId))
  const usage = await db
    .select({ name: events.name, ts: events.ts, platform: events.platform, appVersion: events.appVersion, props: events.props })
    .from(events)
    .where(anonIds.length ? or(eq(events.userId, accountId), inArray(events.anonId, anonIds)) : eq(events.userId, accountId))

  return {
    exportedAt: new Date().toISOString(),
    account: me,
    subscriptions: purchases,
    payments: billing.payments,
    library: items,
    cloudFiles: files,
    sessions,
    analyticsConsent: consent,
    termsAccepted: terms,
    email: { offersOptedOutAt: mailRow?.offersOptedOutAt ?? null, sent: notices },
    usageEvents: usage,
    clubs: { ...clubs, posts },
  }
}

export type DeletionReport = {
  pseudonym: string
  syncItems: number
  cloudFiles: number
  events: number
  appleRevoked: 'done' | 'queued' | 'none'
}

/**
 * Exclui a conta (App Store 5.1.1(v), LGPD art. 18, VI).
 *
 * Aqui é **apagar**, não anonimizar como no Bardofolk: lá o pedido de resgate
 * é registro financeiro do balcão; aqui o único registro financeiro é a
 * assinatura. O que sai:
 *
 * - a conta, as identidades sociais, as sessões, a biblioteca sincronizada, os
 *   livros da nuvem e os envios em andamento (tudo por `CASCADE`);
 * - os eventos da conta e das instalações ligadas a ela, com os livros e os
 *   hábitos de leitura;
 * - o acesso do Pinha à Apple ID, revogado na Apple.
 *
 * O que fica: a linha de `entitlement`, **sem dono** (`SET NULL`) — prova de
 * que a loja cobrou, que a contabilidade e um eventual estorno precisam. E a
 * linha de `privacy_request`, com o pseudônimo, que prova que o pedido foi
 * atendido. Os arquivos saem do disco no laço seguinte (`collectBlobs`),
 * quando nenhuma outra conta os usa.
 *
 * A assinatura do site é cancelada junto, antes de a conta sumir. Se o provedor
 * de pagamento não responder, o laço de hora em hora insiste (`modules/billing.ts`).
 */
export async function deleteAccount(
  db: Database,
  accountId: string,
  origin: 'app' | 'backoffice',
  adminId?: string,
): Promise<DeletionReport> {
  const [row] = await db.select().from(account).where(eq(account.id, accountId)).limit(1)
  if (!row) throw errors.notFound('Conta', 'ACCOUNT_NOT_FOUND')

  await cancelAllForAccount(db, accountId)
  // Clube sem dono não fica aberto: encerra antes de a conta (e a participação de dono) sumir.
  await closeClubsOwnedBy(db, accountId)

  const appleTokens = await db
    .select({ token: socialIdentity.appleRefreshTokenEncrypted, clientId: socialIdentity.appleClientId })
    .from(socialIdentity)
    .where(and(eq(socialIdentity.accountId, accountId), eq(socialIdentity.provider, 'apple')))

  const report = await db.transaction(async (tx) => {
    const installs = await tx
      .select({ anonId: identities.anonId })
      .from(identities)
      .where(eq(identities.userId, accountId))
    const anonIds = installs.map((i) => i.anonId)

    const removedEvents = await tx
      .delete(events)
      .where(anonIds.length ? or(eq(events.userId, accountId), inArray(events.anonId, anonIds)) : eq(events.userId, accountId))
      .returning({ id: events.eventId })

    const [{ items }] = (await tx
      .select({ items: sql<number>`count(*)::int` })
      .from(syncItem)
      .where(eq(syncItem.accountId, accountId))) as [{ items: number }]
    const [{ files }] = (await tx
      .select({ files: sql<number>`count(*)::int` })
      .from(cloudFile)
      .where(eq(cloudFile.accountId, accountId))) as [{ files: number }]

    // A revogação na Apple pode falhar (rede, Apple fora do ar). O token vai
    // para a fila cifrado, **antes** de a conta sumir, e sai dela no sucesso.
    for (const t of appleTokens) {
      if (t.token && t.clientId) {
        await tx.insert(appleRevocation).values({ tokenEncrypted: t.token, clientId: t.clientId })
      }
    }

    await tx.delete(account).where(eq(account.id, accountId))

    await tx.insert(privacyRequest).values({
      kind: 'delete',
      origin,
      subjectPseudonym: row.pseudonym,
      adminId: adminId ?? null,
      completedAt: new Date(),
      summary: { syncItems: items, cloudFiles: files, events: removedEvents.length },
    })

    return { pseudonym: row.pseudonym, syncItems: items, cloudFiles: files, events: removedEvents.length }
  })

  const queued = appleTokens.filter((t) => t.token && t.clientId).length
  const appleRevoked = queued === 0 ? 'none' : (await processAppleRevocations(db)) >= queued ? 'done' : 'queued'

  return { ...report, appleRevoked }
}

/**
 * Esvazia a fila de revogações da Apple. Chamado na exclusão e pelo laço de
 * hora em hora. Devolve quantas deram certo nesta volta.
 *
 * Desiste depois de dez tentativas (com espera crescente, de uma hora a mais
 * de um dia): um token que a Apple recusa dez vezes já foi revogado ou expirou.
 */
export async function processAppleRevocations(db: Database): Promise<number> {
  const due = await db
    .select()
    .from(appleRevocation)
    .where(sql`${appleRevocation.nextAttemptAt} <= now()`)
    .limit(50)

  let done = 0
  for (const item of due) {
    try {
      await revokeAppleToken(decrypt(item.tokenEncrypted), item.clientId)
      await db.delete(appleRevocation).where(eq(appleRevocation.id, item.id))
      done++
    } catch {
      if (item.attempts + 1 >= 10) {
        await db.delete(appleRevocation).where(eq(appleRevocation.id, item.id))
      } else {
        await db
          .update(appleRevocation)
          .set({
            attempts: item.attempts + 1,
            nextAttemptAt: new Date(Date.now() + 2 ** item.attempts * 3_600_000),
          })
          .where(eq(appleRevocation.id, item.id))
      }
    }
  }
  return done
}

/** Resumo para "Conta" no app: plano e quanto da cota foi usado. */
export async function accountSummary(db: Database, accountId: string) {
  return { ...(await publicAccount(db, accountId)), usage: await cloudUsage(db, accountId) }
}
