/**
 * Ids que entram no caminho da API. O da contratação vem do endereço da página
 * (`/payment?subscription=…`, `/pix/:id`), que qualquer pessoa pode montar num
 * link: sem esta conferência, `../../me/export` viraria outro pedido com o token
 * de quem clicou.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const isUuid = (value: unknown): value is string => typeof value === 'string' && UUID.test(value)

/** O pedaço do caminho, já conferido e codificado. Id fora do formato nem sai daqui. */
export function pathId(value: string): string {
  if (!isUuid(value)) throw new Error('id fora do formato')
  return encodeURIComponent(value)
}
