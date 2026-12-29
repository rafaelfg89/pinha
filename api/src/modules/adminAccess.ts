/**
 * O registro de acesso ao backoffice (`admin_access_log`).
 *
 * Todo pedido a `/v1/admin/...` vira uma linha, do jeito que terminou: entrada
 * aceita, entrada recusada (com o e-mail que o Google confirmou, para saber
 * quem tentou), token vencido ou inválido, conta fora da lista, papel errado,
 * caminho que não existe, teto de pedidos estourado. O `admin_audit` continua
 * sendo o rastro do que foi feito com os dados; este é o de quem bateu na porta.
 *
 * A escrita acontece depois da resposta: o registro não atrasa nem derruba o
 * pedido, e uma falha ao gravar vai para o log do servidor.
 */

import { and, desc, eq, gte, lt, sql } from "drizzle-orm";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Database } from "../db/client.ts";
import { adminAccessLog, adminAccount } from "../db/schema.ts";
import { decrypt, encrypt } from "../lib/crypto.ts";
import { unwrapDbError } from "../lib/dbErrors.ts";

declare module "fastify" {
  interface FastifyRequest {
    /** O e-mail de quem tentou entrar no backoffice (o que o Google confirmou). */
    adminAttemptEmail?: string;
    /** O código do erro devolvido, para o registro. */
    errorCode?: string;
  }
}

export type AccessOutcome =
  "ok" | "login" | "login_denied" | "denied" | "not_found" | "error";

const LOGIN_PATHS = new Set(["/v1/admin/auth/google", "/v1/admin/auth/dev"]);

export function outcomeOf(path: string, status: number): AccessOutcome {
  if (LOGIN_PATHS.has(path)) return status < 300 ? "login" : "login_denied";
  if (status === 401 || status === 403 || status === 429) return "denied";
  if (status === 404) return "not_found";
  if (status >= 500) return "error";
  return "ok";
}

function safeDecrypt(sealed: string): string | null {
  try {
    return decrypt(sealed);
  } catch {
    return null;
  }
}

const clip = (v: string | undefined | null, n: number): string | null =>
  v ? v.slice(0, n) : null;

/**
 * Gravações da mesma chave em fila: sem isso, pedidos quase juntos não achavam a linha um do
 * outro e cada um criava a sua. Basta por processo; entre processos, sobra no máximo uma linha
 * por instância.
 */
const queues = new Map<string, Promise<unknown>>();
function inQueue(key: string, work: () => Promise<unknown>): Promise<unknown> {
  const next = (queues.get(key) ?? Promise.resolve()).then(work, work);
  queues.set(key, next);
  void next.finally(() => queues.get(key) === next && queues.delete(key));
  return next;
}

/** Liga o registro: um gancho no fim de todo pedido ao backoffice. */
export function trackAdminAccess(app: FastifyInstance, db: Database): void {
  app.addHook("onError", async (req, _reply, err) => {
    const code = (unwrapDbError(err) as { code?: unknown }).code;
    if (typeof code === "string") req.errorCode = code;
  });
  app.addHook("onResponse", async (req: FastifyRequest, reply) => {
    const url = req.url.split("?")[0] ?? "";
    if (!url.startsWith("/v1/admin")) return;
    // O caminho da rota (com :id), e não o endereço com ids: menos ruído e nada de dado na linha.
    const path = clip(req.routeOptions?.url ?? url, 200)!;
    const status = reply.statusCode;
    const outcome = outcomeOf(path, status);
    const code = clip(
      req.errorCode ?? (status === 429 ? "RATE_LIMITED" : null),
      60,
    );
    const ip = clip(req.ip, 64);
    const mergeable =
      !req.admin &&
      (outcome === "denied" ||
        outcome === "not_found" ||
        code === "RATE_LIMITED");
    await inQueue(`${ip}|${path}|${outcome}|${code}`, () => record(mergeable));
    async function record(mergeable: boolean): Promise<void> {
      try {
        // Sem conta e repetida (sondagem, token velho, teto estourado): soma na linha recente.
        if (mergeable) {
          const merged = await db
            .update(adminAccessLog)
            .set({ hits: sql`${adminAccessLog.hits} + 1`, lastAt: new Date() })
            .where(
              sql`${adminAccessLog.id} = (select id from admin_access_log where ip is not distinct from ${ip} and path = ${path}
              and outcome = ${outcome} and code is not distinct from ${code} and admin_id is null
              and last_at > now() - interval '10 minutes' order by id desc limit 1)`,
            )
            .returning({ id: adminAccessLog.id });
          if (merged.length) return;
        }
        await db.insert(adminAccessLog).values({
          outcome,
          method: req.method,
          path,
          status,
          code,
          adminId: req.admin?.id ?? null,
          // Quem entrou é `adminId`; o e-mail só fica de quem tentou e não está na lista.
          emailEncrypted:
            !req.admin && req.adminAttemptEmail
              ? encrypt(req.adminAttemptEmail.slice(0, 200))
              : null,
          ip,
          userAgent: clip(req.headers["user-agent"], 200),
        });
      } catch (err) {
        req.log.error(
          { err: unwrapDbError(err).message },
          "registro de acesso do backoffice falhou",
        );
      }
    }
  });
}

/** O registro para a tela, mais recente primeiro. `outcome` filtra; sem ele, tudo. */
export async function readAccessLog(
  db: Database,
  filter: { outcome?: AccessOutcome | "attempts"; limit?: number } = {},
) {
  const where =
    filter.outcome === "attempts"
      ? sql`${adminAccessLog.outcome} in ('login_denied', 'denied', 'not_found')`
      : filter.outcome
        ? eq(adminAccessLog.outcome, filter.outcome)
        : undefined;
  const rows = await db
    .select({ log: adminAccessLog, name: adminAccount.name })
    .from(adminAccessLog)
    .leftJoin(adminAccount, eq(adminAccount.id, adminAccessLog.adminId))
    .where(where)
    .orderBy(desc(adminAccessLog.lastAt))
    .limit(Math.min(filter.limit ?? 200, 500));
  return rows.map(({ log: l, name }) => ({
    id: l.id,
    at: l.at.toISOString(),
    outcome: l.outcome as AccessOutcome,
    method: l.method,
    path: l.path,
    status: l.status,
    code: l.code,
    admin: name,
    email: l.emailEncrypted ? safeDecrypt(l.emailEncrypted) : null,
    ip: l.ip,
    userAgent: l.userAgent,
    hits: l.hits,
    lastAt: l.lastAt.toISOString(),
  }));
}

/** Tentativas recusadas nas últimas 24 horas, para o aviso no topo da tela. */
export async function recentDenied(db: Database): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`coalesce(sum(${adminAccessLog.hits}), 0)::int` })
    .from(adminAccessLog)
    .where(
      and(
        sql`${adminAccessLog.outcome} in ('login_denied', 'denied')`,
        gte(adminAccessLog.lastAt, new Date(Date.now() - 86_400_000)),
      ),
    );
  return row?.n ?? 0;
}

/** Guarda 12 meses, como os eventos. */
export async function purgeOldAccessLog(db: Database): Promise<number> {
  const cutoff = new Date();
  cutoff.setMonth(cutoff.getMonth() - 12);
  const gone = await db
    .delete(adminAccessLog)
    .where(lt(adminAccessLog.lastAt, cutoff))
    .returning({ id: adminAccessLog.id });
  return gone.length;
}
