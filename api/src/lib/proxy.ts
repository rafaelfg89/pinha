/**
 * Em quem confiar para dizer o IP de quem chamou.
 *
 * Confia só nos `hops` saltos mais próximos da API. Na Hostinger há um proxy
 * na frente, que acrescenta o IP real ao fim do X-Forwarded-For; o que vem
 * antes dele no cabeçalho foi escrito pelo cliente e não vale nada. Com zero,
 * vale o endereço do socket (desenvolvimento e testes).
 *
 * Não use `true` (confia em todos: o cliente escolhe o próprio IP) nem um
 * número (o Fastify 5.12 trata contagem de saltos como "não confia em
 * nenhum", e todo mundo cairia no IP do proxy).
 */
export function trustNearestProxies(hops: number) {
  return (_address: string, hop: number): boolean => hop < hops
}
