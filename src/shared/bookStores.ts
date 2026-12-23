// Livrarias conhecidas, para a prévia do botão de compra enquanto quem cria o
// clube digita o endereço. CÓPIA de api/src/modules/bookStores.ts: quem decide o
// nome que o clube mostra é o servidor (o detalhe do clube traz `store`). Ao
// mudar a lista lá, copie para cá.

const AMAZON_TLDS = [
  'com', 'com.br', 'ca', 'com.mx', 'co.uk', 'de', 'fr', 'it', 'es', 'nl', 'se', 'pl', 'com.be', 'ie', 'in', 'co.jp', 'com.au', 'sg', 'ae', 'sa', 'eg', 'com.tr',
]
const BUSCALIBRE_TLDS = ['com', 'com.br', 'com.mx', 'com.co', 'com.ar', 'cl', 'pe', 'us', 'es']

const STORES: Array<{ name: string; domains: string[] }> = [
  { name: 'Amazon', domains: AMAZON_TLDS.map((t): string => `amazon.${t}`) },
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
  { name: 'Buscalibre', domains: BUSCALIBRE_TLDS.map((t): string => `buscalibre.${t}`) },
  { name: 'Gandhi', domains: ['gandhi.com.mx'] },
  { name: 'Cúspide', domains: ['cuspide.com'] },
  { name: 'Booktopia', domains: ['booktopia.com.au'] },
  { name: 'Dymocks', domains: ['dymocks.com.au'] },
]

const owns = (host: string, domain: string): boolean => host === domain || host.endsWith('.' + domain)

/** O nome da livraria do endereço, ou `null` quando é outra página. */
export function storeOf(url: string): string | null {
  try {
    const host = new URL(url).hostname.toLowerCase().replace(/\.$/, '')
    return STORES.find((s) => s.domains.some((d) => owns(host, d)))?.name ?? null
  } catch {
    return null
  }
}
