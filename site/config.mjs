// O que já está aberto ao público. A página só anuncia o que funciona:
// mude aqui, gere (`node site/build.mjs`) e publique.
// `SITE_PREVIEW=1 node site/build.mjs` mostra tudo aberto, para conferir antes.
const preview = process.env.SITE_PREVIEW === '1'

/** Página do app em cada loja. Vazio: o botão vira "em breve". */
export const STORE_LINKS = {
  android: '',
  windows: '',
}

/** A área da conta (pasta `account/`) está no ar em `ACCOUNT_PATH`. */
export const ACCOUNT_OPEN = preview
export const ACCOUNT_PATH = '/conta/'

/** Dá para assinar a Pinha Cloud. Só depois de o provedor de pagamento estar ligado na API. */
export const SALES_OPEN = preview

/** Os clubes de leitura existem no app. */
export const CLUBS_OPEN = preview

/** Preços em centavos. Os mesmos de `store_product` na API, que é quem cobra. */
export const PRICES = { yearly: 5990, monthly: 790 }
