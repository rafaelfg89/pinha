import cors from '@fastify/cors'
import helmet from '@fastify/helmet'
import rateLimit from '@fastify/rate-limit'
import Fastify, { type FastifyRequest } from 'fastify'
import { adminAuthRoutes } from './auth/admin.ts'
import { authRoutes } from './auth/routes.ts'
import { env } from './env.ts'
import { trustNearestProxies } from './lib/proxy.ts'
import { registerErrorHandling } from './lib/http.ts'
import { serializeError } from './lib/dbErrors.ts'
import { adminRoutes } from './routes/admin.ts'
import { trackAdminAccess } from './modules/adminAccess.ts'
import { db } from './db/client.ts'
import { billingRoutes } from './routes/billing.ts'
import { clubRoutes } from './routes/clubs.ts'
import { eventRoutes } from './routes/events.ts'
import { fileRoutes } from './routes/files.ts'
import { meRoutes } from './routes/me.ts'
import { storeRoutes } from './routes/store.ts'
import { syncRoutes } from './routes/sync.ts'
import { mailRoutes } from './routes/mail.ts'
import { webAuthRoutes } from './auth/web.ts'
import { ensureStorage } from './storage/blobStore.ts'

/**
 * O que pode aparecer no log. **Nada de token, recibo ou conteúdo de livro.**
 *
 * O Fastify não registra corpo de requisição, e é bom que não registre: o
 * corpo do sync tem títulos e destaques, o das lojas tem recibos. O que ele
 * registra é a URL — e a URL do download carrega o token assinado na query.
 * Por isso a query some de toda linha de log, e não só da do download.
 */
const LOG_REDACT = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.body',
  'res.headers["set-cookie"]',
]

function safeRequest(req: FastifyRequest) {
  return {
    method: req.method,
    url: req.url.split('?')[0],
    // Sem IP: dado pessoal que não serve para nada que o log precise.
    requestId: req.id,
  }
}

export async function createServer() {
  const app = Fastify({
    logger: {
      level: env.NODE_ENV === 'production' ? 'info' : env.NODE_ENV === 'test' ? 'silent' : 'debug',
      redact: { paths: LOG_REDACT, censor: '[removido]' },
      serializers: { req: safeRequest as never, err: serializeError as never },
      ...(env.NODE_ENV === 'development'
        ? { transport: { target: 'pino-pretty', options: { translateTime: 'HH:MM:ss' } } }
        : {}),
    },
    // O IP de cada pedido, que os tetos usam: ver lib/proxy.ts.
    trustProxy: trustNearestProxies(env.NODE_ENV === 'production' ? env.TRUST_PROXY_HOPS : 0),
    requestIdHeader: 'x-request-id',
    // Teto do JSON comum. As rotas que precisam de mais (sync, partes do
    // envio) dizem o próprio teto.
    bodyLimit: 256 * 1024,
  })

  await ensureStorage()

  await app.register(helmet, { contentSecurityPolicy: false })

  /*
    CORS como no Bardofolk: pedido sem `Origin` passa (o app no celular, o
    processo principal do Electron), porque CORS é coisa de navegador e
    barrar quem não manda Origin não protege ninguém. Com `Origin`, só as da
    lista. Em desenvolvimento, sem lista, só localhost — não "qualquer uma".
  */
  await app.register(cors, {
    origin(origin, cb) {
      if (!origin) return cb(null, true)
      const clean = origin.replace(/\/$/, '')
      if (env.CORS_ORIGINS.length === 0) {
        return cb(null, env.NODE_ENV !== 'production' && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(clean))
      }
      cb(null, env.CORS_ORIGINS.includes(clean))
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    // O cookie da sessão do site. Só vale para as origens da lista acima.
    credentials: true,
    exposedHeaders: ['content-range', 'content-disposition', 'retry-after'],
    maxAge: 600,
  })

  // O retorno da Apple chega como formulário. Teto pequeno: são quatro campos.
  app.addContentTypeParser(
    'application/x-www-form-urlencoded',
    { parseAs: 'string', bodyLimit: 32 * 1024 },
    (_req, body, done) => done(null, Object.fromEntries(new URLSearchParams(body as string))),
  )

  /*
    Teto global por IP. Nunca por cabeçalho que o cliente escolhe (como o
    x-device-id): trocar o valor a cada pedido zeraria o teto. Quem precisa de
    teto por conta tem o próprio, depois de saber quem é (cobrança).
  */
  await app.register(rateLimit, {
    max: 300,
    timeWindow: '1 minute',
    keyGenerator: (req) => `ip:${req.ip}`,
  })

  registerErrorHandling(app)
  // Todo pedido ao backoffice fica registrado, inclusive o recusado.
  trackAdminAccess(app, db)

  app.get('/health', async () => ({ status: 'ok' }))

  // Entrada aperta mais: é a porta que interessa a quem tenta força bruta.
  // Por IP, de propósito — o cabeçalho de aparelho quem escolhe é o cliente.
  await app.register(async (instance) => {
    await instance.register(rateLimit, { max: 20, timeWindow: '1 minute', keyGenerator: (req) => req.ip })
    await authRoutes(instance)
    await adminAuthRoutes(instance)
    await webAuthRoutes(instance)
  })

  // As partes do envio são muitas e grandes: teto próprio, mais folgado.
  await app.register(async (instance) => {
    await instance.register(rateLimit, { max: 600, timeWindow: '1 minute' })
    await fileRoutes(instance)
  })

  await app.register(meRoutes)
  await app.register(syncRoutes)
  await app.register(storeRoutes)
  await app.register(billingRoutes)
  await app.register(clubRoutes)
  await app.register(mailRoutes)
  await app.register(adminRoutes)

  // Ingestão aceita sem sessão: teto próprio por IP.
  await app.register(async (instance) => {
    await instance.register(rateLimit, { max: 60, timeWindow: '1 minute', keyGenerator: (req) => req.ip })
    await eventRoutes(instance)
  })

  return app
}
