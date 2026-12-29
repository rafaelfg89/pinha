/**
 * Erros do banco, prontos para o log.
 *
 * Desde a 0.44 o Drizzle embrulha toda falha num `DrizzleQueryError`, cuja
 * mensagem traz a consulta **e os valores**: trecho destacado de um livro,
 * hash de token, e-mail cifrado. Nada disso pode ir para o log. O erro do
 * Postgres, que diz o que houve sem os valores da consulta, fica em `cause`.
 */

import { DrizzleQueryError } from 'drizzle-orm'

/** O erro original do banco no lugar do embrulho do Drizzle; os outros voltam como vieram. */
export function unwrapDbError(err: unknown): Error {
  if (err instanceof DrizzleQueryError) return err.cause ?? new Error('consulta ao banco falhou')
  return err instanceof Error ? err : new Error(String(err))
}

/** O serializador de `err` de todo o log da API. */
export function serializeError(err: unknown) {
  const error = unwrapDbError(err)
  const messages = [error.message]
  const stacks = [error.stack ?? '']
  const seen = new Set<unknown>([err, error])
  let cause = error.cause
  while (cause instanceof Error && !seen.has(cause)) {
    seen.add(cause)
    const inner = unwrapDbError(cause)
    messages.push(inner.message)
    stacks.push(inner.stack ?? '')
    cause = inner.cause
  }
  // As propriedades soltas (`code`, `severity`, `constraint_name`) ajudam a diagnosticar;
  // `cause` sai daqui porque já entrou, limpa, na mensagem.
  const { cause: _cause, ...details } = { ...error } as Record<string, unknown>
  return { ...details, type: error.name, message: messages.join(': '), stack: stacks.join('\ncaused by: ') }
}
