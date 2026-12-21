/**
 * O endereço que o Neon entrega para copiar traz `channel_binding=require`. O
 * postgres.js repassa ao servidor todo parâmetro que não conhece, e o Postgres
 * recusa a conexão ("unrecognized configuration parameter"). O `sslmode` fica.
 */
export function cleanDatabaseUrl(value: string): string {
  const url = new URL(value)
  url.searchParams.delete('channel_binding')
  return url.href
}
