/**
 * Toda chamada para fora (Google, Apple, Microsoft) passa por aqui.
 *
 * Dois motivos. Os testes trocam a função e exercitam o caminho inteiro sem
 * rede. E o tempo-limite fica num lugar só: uma loja lenta não pode segurar a
 * requisição do app por um minuto.
 */

type Fetch = typeof fetch

let current: Fetch = (input, init) => fetch(input, { signal: AbortSignal.timeout(15_000), ...init })

export function outbound(input: string | URL, init?: RequestInit): Promise<Response> {
  return current(input, init)
}

/** Só para testes. Devolve a função anterior, para restaurar no `after`. */
export function replaceOutbound(fn: Fetch): Fetch {
  const previous = current
  current = fn
  return previous
}

/**
 * Lê o JSON de uma resposta de terceiro sem deixar o corpo inteiro ir para o
 * log quando falha: corpo de erro de provedor às vezes ecoa o token enviado.
 */
export async function readJson<T>(response: Response, what: string): Promise<T> {
  const text = await response.text()
  if (!response.ok) {
    throw new Error(`${what} respondeu ${response.status}`)
  }
  try {
    return JSON.parse(text) as T
  } catch {
    throw new Error(`${what} devolveu JSON inválido`)
  }
}
