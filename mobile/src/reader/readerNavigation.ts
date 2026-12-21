// Por onde a WebView do leitor pode andar. Fica fora do ReaderWeb.tsx para ser
// testado sem React Native (scripts/test-reader.mjs).

/*
  Origem fixa e sem rede: dá à página um endereço "de verdade" (workers e blobs
  funcionam). O domínio .invalid é reservado e nunca resolve: ninguém pode
  registrá-lo e servir uma página nossa por um link dentro de um livro.
*/
export const BASE_URL = 'https://reader.invalid/'

/**
 * O que a WebView pode carregar. No quadro principal, só a própria página do
 * leitor: um link do livro, mesmo para data: (que não herda a CSP), não tira o
 * leitor do lugar — os links chegam ao app como evento e a pessoa decide.
 */
export function allowReaderNavigation(url: string, isTopFrame: boolean | undefined): boolean {
  if (url.startsWith('blob:') || url.startsWith('about:')) return true
  if (isTopFrame === false) return url.startsWith('data:') || url.startsWith(BASE_URL)
  return url === BASE_URL || url.startsWith(`${BASE_URL}#`)
}
