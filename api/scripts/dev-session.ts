/**
 * Uma conta e uma sessão de app emitidas pelo próprio servidor, para testar
 * os apps contra a API de verdade sem passar pelo Google.
 *
 *   node --env-file=.env --experimental-strip-types scripts/dev-session.ts \
 *     [--cloud] [--invite "Clube das Quintas"] [--terms 2026-12-23]
 *
 * Imprime um JSON: { accountId, refreshToken, accessToken, inviteCode? }.
 *
 * **Só na máquina de quem desenvolve**: recusa fora de NODE_ENV=development
 * ou com a API num endereço público, como as entradas de desenvolvimento.
 */

import { randomUUID } from 'node:crypto'
import { and, eq } from 'drizzle-orm'
import { closeConnection, db } from '../src/db/client.ts'
import { account, club, clubMember, entitlement, termsAcceptance } from '../src/db/schema.ts'
import { env, isLocalUrl } from '../src/env.ts'
import { openSession } from '../src/auth/session.ts'
import { pseudonymFor } from '../src/lib/crypto.ts'
import { createInvite } from '../src/modules/clubs.ts'

// O banco também precisa ser o da máquina: um .env de desenvolvimento apontando para o de produção
// criaria conta e Pinha Cloud de mentira lá.
if (env.NODE_ENV !== 'development' || !isLocalUrl(env.PUBLIC_API_URL) || !isLocalUrl(env.DATABASE_URL.replace(/^postgres(ql)?:/, 'http:'))) {
  console.error('dev-session só roda em development, com a API e o banco em localhost')
  process.exit(1)
}

const arg = (name: string): string | undefined => {
  const i = process.argv.indexOf(`--${name}`)
  return i >= 0 ? process.argv[i + 1] : undefined
}

async function main() {
  const id = randomUUID()
  await db.insert(account).values({ id, pseudonym: pseudonymFor(id), lastSeenAt: new Date() })
  await db.insert(termsAcceptance).values({ accountId: id, version: arg('terms') ?? '2026-12-23' })
  if (process.argv.includes('--cloud')) {
    await db.insert(entitlement).values({
      accountId: id, store: 'google', storeRef: `dev-${randomUUID()}`, productId: 'pinha_cloud_monthly',
      status: 'active', expiresAt: new Date(Date.now() + 30 * 86_400_000),
    })
  }
  const session = await openSession(db, { accountId: id, deviceId: randomUUID(), platform: 'windows', appVersion: 'dev' })

  let inviteCode: string | undefined
  const clubName = arg('invite')
  if (clubName) {
    const [owner] = await db
      .select({ clubId: club.id, ownerId: clubMember.accountId })
      .from(club)
      .innerJoin(clubMember, and(eq(clubMember.clubId, club.id), eq(clubMember.role, 'owner')))
      .where(eq(club.name, clubName))
      .limit(1)
    if (!owner) throw new Error(`clube não encontrado: ${clubName}`)
    inviteCode = (await createInvite(db, owner.ownerId, owner.clubId)).code
  }
  console.log(JSON.stringify({ accountId: id, refreshToken: session.refreshToken, accessToken: session.accessToken, inviteCode }))
}

main()
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
  .finally(() => closeConnection())
