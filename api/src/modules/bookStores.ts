/**
 * Livrarias conhecidas, para dar nome ao botão de compra.
 *
 * O link de compra pode ir para qualquer página (a parceria é de quem criou o
 * clube). Quando o endereço é de uma livraria desta lista, o botão diz
 * "Comprar na Amazon"; quando não é, diz "Comprar com" e o nome de quem criou
 * o clube. O nome que o criador digita nunca vai para o botão: senão bastava
 * chamar de "Amazon" uma página qualquer.
 *
 * Só domínio exato ou subdomínio dele: `amazon.com.br.loja.example` não é
 * Amazon. Todos os nomes pedem "na" em português ("Comprar na Wook").
 */

const AMAZON_TLDS = [
  'com', 'com.br', 'ca', 'com.mx', 'co.uk', 'de', 'fr', 'it', 'es', 'nl', 'se', 'pl', 'com.be', 'ie', 'in', 'co.jp', 'com.au', 'sg', 'ae', 'sa', 'eg', 'com.tr',
]
const BUSCALIBRE_TLDS = ['com', 'com.br', 'com.mx', 'com.co', 'com.ar', 'cl', 'pe', 'us', 'es']

const STORES: Array<{ name: string; domains: string[] }> = [
  { name: 'Amazon', domains: AMAZON_TLDS.map((t) => `amazon.${t}`) },
  { name: 'Bookshop.org', domains: ['bookshop.org'] },
  { name: 'Hotmart', domains: ['hotmart.com'] },
  // Brasil
  { name: 'Estante Virtual', domains: ['estantevirtual.com.br'] },
  { name: 'Travessa', domains: ['travessa.com.br'] },
  { name: 'Leitura', domains: ['leitura.com.br'] },
  // Portugal e Espanha
  { name: 'Bertrand', domains: ['bertrand.pt'] },
  { name: 'Wook', domains: ['wook.pt'] },
  { name: 'Fnac', domains: ['fnac.pt', 'fnac.es', 'fnac.com'] },
  { name: 'Casa del Libro', domains: ['casadellibro.com'] },
  // Estados Unidos, Canadá e Reino Unido
  { name: 'Barnes & Noble', domains: ['barnesandnoble.com'] },
  { name: 'Books-A-Million', domains: ['booksamillion.com'] },
  { name: "Powell's", domains: ['powells.com'] },
  { name: 'Indigo', domains: ['indigo.ca'] },
  { name: 'Waterstones', domains: ['waterstones.com'] },
  { name: "Blackwell's", domains: ['blackwells.co.uk'] },
  { name: 'Foyles', domains: ['foyles.co.uk'] },
  // América Latina e Austrália
  { name: 'Buscalibre', domains: BUSCALIBRE_TLDS.map((t) => `buscalibre.${t}`) },
  { name: 'Gandhi', domains: ['gandhi.com.mx'] },
  { name: 'Cúspide', domains: ['cuspide.com'] },
  { name: 'Booktopia', domains: ['booktopia.com.au'] },
  { name: 'Dymocks', domains: ['dymocks.com.au'] },
]

const owns = (host: string, domain: string) => host === domain || host.endsWith('.' + domain)

/** O nome da livraria do endereço, ou `null` quando é outra página. */
export function storeOf(url: string): string | null {
  try {
    const host = new URL(url).hostname.toLowerCase().replace(/\.$/, '')
    return STORES.find((s) => s.domains.some((d) => owns(host, d)))?.name ?? null
  } catch {
    return null
  }
}

/** O endereço que o botão mostra: o domínio, sem "www.". */
export function displayHost(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '').replace(/\.$/, '')
  } catch {
    return ''
  }
}
