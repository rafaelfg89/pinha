/**
 * A entrada do backoffice. Copiada do `staff.ts` do Bardofolk, com as mesmas
 * três regras:
 *
 * 1. **Lista fechada.** O e-mail precisa estar em `admin_account`, ativo. Não
 *    existe autocadastro.
 * 2. **Audience própria.** O token carrega `aud: backoffice`; o do app é
 *    recusado se trouxer qualquer `aud`, e este é recusado no app.
 * 3. **Vida curta e sem renovação.** Oito horas, e acabou. Entrar de novo é um
 *    clique, porque o Google lembra.
 *
 * E a lista é conferida **a cada requisição**: quem perde o acesso no meio do
 * dia perde agora, e não quando o token vencer.
 *
 * 4. **Duas chaves.** Além da linha ativa em `admin_account`, o e-mail precisa
 *    estar em `ADMIN_EMAILS` (variável do servidor). Uma linha a mais no banco
 *    não abre a porta; tirar o e-mail da variável fecha na hora. Quem está na
 *    variável e ainda não tem linha entra como administrador na primeira vez.
 * 5. **E-mail verificado pelo Google.** Sem isso, o e-mail do token não prova nada.
 *
 * Toda tentativa, aceita ou não, vai para `admin_access_log` (ver
 * `modules/adminAccess.ts`): a recusa guarda o e-mail que tentou, cifrado.
 *
 * O documento de dados falava em passkey. Ficou Google, como no Bardofolk:
 * a mesma ferramenta, sem uma biblioteca de WebAuthn a mais para manter. A
 * troca para passkey cabe aqui sem mexer em rota nenhuma além desta.
 */

import type { FastifyInstance, FastifyRequest } from 'fastify'
import { eq, sql } from 'drizzle-orm'
import { SignJWT, jwtVerify } from 'jose'
import { z } from 'zod'
import { db } from '../db/client.ts'
import { adminAccount } from '../db/schema.ts'
import { env, isLoopbackIp } from '../env.ts'
import { errors, ok } from '../lib/http.ts'
import { recordAdminAudit } from '../modules/audit.ts'
import { bearer } from './guard.ts'
import { verifyGoogle } from './providers.ts'

const key = new TextEncoder().encode(env.JWT_SECRET)
export const BACKOFFICE_AUDIENCE = 'backoffice'

export type AdminRole = 'admin' | 'analyst'
export type AdminActor = { id: string; role: AdminRole; email: string; name: string; ip: string }

declare module 'fastify' {
  interface FastifyRequest {
    admin?: AdminActor
  }
}

const notAllowed = () =>
  errors.forbidden('ADMIN_NOT_ALLOWED', 'Conta fora da lista do backoffice', {
    userMessage: 'Esta conta não tem acesso ao backoffice.',
  })

async function issue(row: typeof adminAccount.$inferSelect, ip: string) {
  const token = await new SignJWT({ role: row.role })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(row.id)
    .setIssuer(env.JWT_ISSUER)
    .setAudience(BACKOFFICE_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${env.ADMIN_TOKEN_TTL_HOURS}h`)
    .sign(key)

  await db.transaction(async (tx) => {
    await tx.update(adminAccount).set({ lastLoginAt: new Date() }).where(eq(adminAccount.id, row.id))
    await recordAdminAudit(tx, { id: row.id, ip }, { action: 'login' })
  })

  return {
    token,
    expiresIn: env.ADMIN_TOKEN_TTL_HOURS * 3600,
    admin: { id: row.id, name: row.name, email: row.email, role: row.role },
  }
}

let testEmails: string[] | null = null

/** Troca a lista do servidor nos testes. Fora de NODE_ENV=test, recusa. */
export function useTestAdminEmails(list: string[] | null): void {
  if (env.NODE_ENV !== 'test') throw new Error('useTestAdminEmails só existe nos testes')
  testEmails = list?.map((e) => e.toLowerCase()) ?? null
}

/** O e-mail está na lista do servidor? Sem lista (só em desenvolvimento), vale a do banco. */
export function emailAllowed(email: string): boolean {
  const list = testEmails ?? env.ADMIN_EMAILS
  return list.length === 0 || list.includes(email.toLowerCase())
}

async function byEmail(email: string) {
  const [row] = await db
    .select()
    .from(adminAccount)
    .where(sql`lower(${adminAccount.email}) = lower(${email})`)
    .limit(1)
  return row
}

/** O guarda. `role: 'admin'` para o que abre dado de uma conta; o resto aceita analista. */
export function requireAdmin(role: AdminRole = 'analyst') {
  return async (req: FastifyRequest) => {
    const token = bearer(req)
    if (!token) throw errors.unauthenticated('ADMIN_AUTH_REQUIRED', 'Autenticação do backoffice necessária')

    let sub: string
    try {
      const { payload } = await jwtVerify(token, key, {
        issuer: env.JWT_ISSUER,
        audience: BACKOFFICE_AUDIENCE,
        algorithms: ['HS256'],
      })
      sub = payload.sub as string
    } catch {
      throw errors.unauthenticated('ADMIN_TOKEN_INVALID', 'Token do backoffice inválido ou expirado')
    }

    const [row] = await db.select().from(adminAccount).where(eq(adminAccount.id, sub)).limit(1)
    if (!row || !row.active || !emailAllowed(row.email)) throw notAllowed()
    // Já se sabe quem é: o registro de acesso mostra o nome mesmo se o papel não bastar.
    req.admin = { id: row.id, role: row.role, email: row.email, name: row.name, ip: req.ip }
    if (role === 'admin' && row.role !== 'admin') {
      throw errors.forbidden('ADMIN_ROLE_REQUIRED', 'Ação só para administradores', {
        userMessage: 'Só administradores podem fazer isso.',
      })
    }
  }
}

/** Emite o token e marca o pedido com quem entrou, para o registro de acesso. */
async function enter(req: FastifyRequest, row: typeof adminAccount.$inferSelect) {
  const session = await issue(row, req.ip)
  req.admin = { id: row.id, role: row.role, email: row.email, name: row.name, ip: req.ip }
  return session
}

async function bootstrap(email: string) {
  const [row] = await db
    .insert(adminAccount)
    .values({ email: email.toLowerCase(), name: (email.split('@')[0] ?? email).slice(0, 80), role: 'admin' })
    .onConflictDoNothing()
    .returning()
  return row ?? (await byEmail(email))
}

export function currentAdmin(req: FastifyRequest): AdminActor {
  if (!req.admin) throw errors.unauthenticated()
  return req.admin
}

export async function adminAuthRoutes(app: FastifyInstance) {
  app.post('/v1/admin/auth/google', async (req) => {
    const { idToken } = z.object({ idToken: z.string().min(20).max(4096) }).parse(req.body)
    if (env.GOOGLE_BACKOFFICE_CLIENT_IDS.length === 0) throw notAllowed()

    const profile = await verifyGoogle(idToken, { audiences: env.GOOGLE_BACKOFFICE_CLIENT_IDS })
    if (profile.email) req.adminAttemptEmail = profile.email
    if (!profile.email || !profile.emailVerified || !emailAllowed(profile.email)) {
      // A recusa é sempre a mesma: não conta a quem tenta se o e-mail existe na lista.
      req.log.warn('entrada no backoffice recusada')
      throw notAllowed()
    }
    let row = await byEmail(profile.email)
    // Na variável e sem linha: a primeira entrada cria a conta de administrador.
    if (!row && (testEmails ?? env.ADMIN_EMAILS).length > 0) row = await bootstrap(profile.email)
    if (!row || !row.active) {
      req.log.warn('entrada no backoffice recusada')
      throw notAllowed()
    }
    return ok(await enter(req, row))
  })

  /**
   * Entrada sem Google, **só na máquina de quem desenvolve**: com
   * `ADMIN_DEV_LOGIN=true`, com NODE_ENV development ou test (nunca "qualquer
   * coisa que não seja production") e só para quem chama do próprio
   * computador. O `env.ts` recusa subir com ela ligada em produção ou com a API
   * num endereço público. Ela emite token de administrador só com o e-mail.
   */
  if (env.ADMIN_DEV_LOGIN && (env.NODE_ENV === 'development' || env.NODE_ENV === 'test')) {
    app.post('/v1/admin/auth/dev', async (req) => {
      // Com HOST=0.0.0.0 a API fica visível na rede local (para o celular):
      // a entrada sem senha, não.
      if (!fromThisMachine(req.ip, req.headers)) throw notAllowed()
      const { email } = z.object({ email: z.string().email() }).parse(req.body)
      req.adminAttemptEmail = email
      const row = await byEmail(email)
      if (!row || !row.active || !emailAllowed(email)) throw notAllowed()
      return ok(await enter(req, row))
    })
  }

  app.get('/v1/admin/auth/me', { preHandler: requireAdmin() }, async (req) => {
    const a = currentAdmin(req)
    return ok({ id: a.id, name: a.name, email: a.email, role: a.role })
  })
}

/**
 * Pedido feito do próprio computador, e não por um túnel nele. Um túnel de
 * HTTP (ngrok, cloudflared) chega de 127.0.0.1, mas traz o nome público no Host
 * ou um cabeçalho de repasse. Um túnel de TCP puro (ssh -R) não deixa rastro:
 * contra ele vale o resto, ADMIN_DEV_LOGIN só em development e o e-mail na lista.
 */
export function fromThisMachine(ip: string, headers: Record<string, string | string[] | undefined>): boolean {
  if (!isLoopbackIp(ip)) return false
  const relayed = ['x-forwarded-for', 'x-forwarded-host', 'forwarded', 'via', 'x-real-ip', 'cf-connecting-ip', 'true-client-ip', 'x-client-ip']
  if (relayed.some((h) => headers[h])) return false
  const host = String(headers.host ?? '').toLowerCase().replace(/:\d+$/, '').replace(/^\[(.*)\]$/, '$1')
  return host === 'localhost' || host === '127.0.0.1' || host === '::1'
}
