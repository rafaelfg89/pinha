/**
 * Envelope de resposta e erros de domínio.
 *
 * O formato é o mesmo da API do Bardofolk, para que os apps do estúdio
 * compartilhem a camada de rede:
 *
 *   sucesso  →  { "data": ... }
 *   erro     →  { "error": { "code", "message", "userMessage", ... }, "meta"? }
 *
 * `code` é estável e o app liga a mensagem a ele — nunca ao texto, que muda.
 * `userMessage` é o que pode ir para a tela sem tradução.
 */

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { ZodError } from 'zod'

export type SuccessResponse<T> = { data: T }

export function ok<T>(data: T): SuccessResponse<T> {
  return { data }
}

type Options = {
  /** Texto pronto para a tela. Sem ele, o app cai numa mensagem genérica. */
  userMessage?: string
  /** Vai para `meta` na resposta: `retryAfterSeconds`, `usedBytes`, etc. */
  meta?: Record<string, unknown>
  /** Preenche o header Retry-After além de `meta.retryAfterSeconds`. */
  retryAfterSeconds?: number
  cause?: unknown
}

export class DomainError extends Error {
  readonly status: number
  readonly code: string
  readonly userMessage?: string
  readonly meta?: Record<string, unknown>
  readonly retryAfterSeconds?: number

  constructor(status: number, code: string, message: string, options: Options = {}) {
    super(message, { cause: options.cause })
    this.name = 'DomainError'
    this.status = status
    this.code = code
    this.userMessage = options.userMessage
    this.retryAfterSeconds = options.retryAfterSeconds
    this.meta =
      options.retryAfterSeconds === undefined
        ? options.meta
        : { ...options.meta, retryAfterSeconds: options.retryAfterSeconds }
  }
}

export const errors = {
  /*
    Aceita `options` pelo mesmo motivo que `forbidden` passou a aceitar: a
    frase padrão fala em sessão que expirou, e nem todo 401 é isso. Quem
    nunca entrou não teve sessão para expirar.
  */
  unauthenticated: (
    code = 'AUTH_REQUIRED',
    message = 'Autenticação necessária',
    options: Options = {},
  ) =>
    new DomainError(401, code, message, {
      userMessage: 'Sua sessão expirou. Entre de novo para continuar.',
      ...options,
    }),

  /*
    Aceita `options` como `conflict` e `invalid` já aceitavam. Sem isso, todo
    403 do app dizia a mesma frase genérica — e "você não tem acesso a isso"
    não ajuda quem tentou falar na conversa de uma guilda em que não está.
  */
  forbidden: (
    code = 'FORBIDDEN',
    message = 'Sem permissão para esta operação',
    options: Options = {},
  ) =>
    new DomainError(403, code, message, {
      userMessage: 'Você não tem acesso a isso.',
      ...options,
    }),

  /*
    `options` é opcional e vem por último para não mexer em nenhuma chamada
    existente. Existe porque a frase genérica serve para quase tudo e é
    péssima no balcão: "não encontramos o que você procura" não diz se o
    código foi digitado errado ou se o cupom nunca existiu.
  */
  notFound: (resource: string, code = 'NOT_FOUND', options: Options = {}) =>
    new DomainError(404, code, `${resource} não encontrado`, {
      userMessage: 'Não encontramos o que você procura.',
      ...options,
    }),

  conflict: (code: string, message: string, options: Options = {}) =>
    new DomainError(409, code, message, options),

  invalid: (code: string, message: string, options: Options = {}) =>
    new DomainError(422, code, message, options),

  tooManyAttempts: (code: string, message: string, retryAfterSeconds: number) =>
    new DomainError(429, code, message, {
      retryAfterSeconds,
      userMessage: 'Muitas tentativas. Aguarde um instante e tente de novo.',
    }),
}

/**
 * Handler único de erro. Nunca deixa detalhe interno vazar para o cliente:
 * o que não for `DomainError` vira 500 genérico, com o original no log.
 */
export function registerErrorHandling(app: FastifyInstance) {
  app.setErrorHandler((err, req: FastifyRequest, reply: FastifyReply) => {
    if (err instanceof DomainError) {
      // Falha de um serviço de fora: sem o motivo no log, só se descobre reproduzindo.
      if (err.status >= 500) req.log.warn({ code: err.code, reason: err.message, cause: (err.cause as Error | undefined)?.message }, 'serviço externo falhou')
      if (err.retryAfterSeconds !== undefined) {
        reply.header('Retry-After', String(err.retryAfterSeconds))
      }
      return reply.status(err.status).send({
        error: {
          code: err.code,
          message: err.message,
          ...(err.userMessage ? { userMessage: err.userMessage } : {}),
        },
        ...(err.meta ? { meta: err.meta } : {}),
      })
    }

    if (err instanceof ZodError) {
      return reply.status(422).send({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Dados inválidos',
          userMessage: 'Confira os campos e tente de novo.',
          fields: err.issues.map((i) => ({
            path: i.path.join('.'),
            message: i.message,
          })),
        },
      })
    }

    // Erro de validação do próprio Fastify (schema de rota).
    if (typeof err === 'object' && err !== null && 'validation' in err && err.validation) {
      return reply.status(422).send({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Dados inválidos',
          userMessage: 'Confira os campos e tente de novo.',
        },
      })
    }

    /*
      Os 4xx do próprio Fastify e dos plugins: corpo grande demais (413), tipo
      de conteúdo desconhecido (415), JSON quebrado (400), limite de taxa
      (429). Viravam 500 no handler copiado do Bardofolk, e um 500 diz "a culpa
      é nossa" a quem só mandou um arquivo grande demais.
    */
    const status =
      typeof err === 'object' && err !== null && 'statusCode' in err
        ? Number((err as { statusCode: unknown }).statusCode)
        : 0
    if (status >= 400 && status < 500) {
      const byStatus: Record<number, [string, string]> = {
        400: ['BAD_REQUEST', 'Pedido malformado.'],
        413: ['PAYLOAD_TOO_LARGE', 'O envio é grande demais.'],
        415: ['UNSUPPORTED_MEDIA_TYPE', 'Tipo de conteúdo não aceito.'],
        429: ['RATE_LIMITED', 'Muitas tentativas. Aguarde um instante e tente de novo.'],
      }
      const [code, userMessage] = byStatus[status] ?? ['REQUEST_REJECTED', 'Pedido recusado.']
      return reply.status(status).send({ error: { code, message: code, userMessage } })
    }

    req.log.error({ err }, 'erro não tratado')
    return reply.status(500).send({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Erro interno',
        userMessage: 'Algo falhou do nosso lado. Tente de novo em instantes.',
      },
    })
  })

  app.setNotFoundHandler((_req, reply) =>
    reply.status(404).send({
      error: { code: 'NOT_FOUND', message: 'Rota não encontrada' },
    }),
  )
}
