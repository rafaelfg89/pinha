/**
 * Regras de texto dos clubes: links, nomes reservados e termos ofensivos.
 *
 * Onde cada regra vale (docs/CLUBES-DE-LEITURA.md, seção 10):
 * - **Nomes** (perfil público, clube, rótulo de link de compra): sem cara de
 *   link, sem termo da marca ou da equipe e sem palavrão nem ofensa. O nome do
 *   clube vai no aviso de todo mundo; é ali que um golpe parece oficial.
 * - **Mensagens, descrição e recado de encontro:** só as ofensas de ódio.
 *   Adultos falando de livros xingam, citam e discutem temas pesados; a
 *   denúncia cuida do resto.
 *
 * Antes de comparar, o texto perde o que serve para disfarçar: caractere
 * invisível, letra de outro alfabeto que parece latina (о cirílico), ponto
 * largo (．), acento, número e símbolo no lugar de letra (p0rr4), letras soltas
 * (p o r r a) e letras repetidas. As palavras são comparadas inteiras, com as
 * flexões de sempre, para não barrar quem só tem o pedaço no meio (Scunthorpe):
 * Pinhão, Maricá, Níger, Spica e fagote passam.
 */

// ---------------------------------------------------------- normalização

/** Letras de outros alfabetos que se passam por latinas. */
const LOOKALIKE: Record<string, string> = {
  а: 'a', в: 'b', е: 'e', ё: 'e', к: 'k', м: 'm', н: 'h', о: 'o', р: 'p', с: 'c', т: 't', у: 'y', х: 'x', і: 'i', ї: 'i', ј: 'j', ѕ: 's',
  ԁ: 'd', ӏ: 'l', ԛ: 'q', ԝ: 'w', α: 'a', β: 'b', ε: 'e', ι: 'i', κ: 'k', ν: 'v', ο: 'o', ρ: 'p', τ: 't', υ: 'u', χ: 'x',
  ø: 'o', ł: 'l', đ: 'd', ı: 'i', ß: 'ss',
}
const LOOKALIKE_RE = new RegExp(`[${Object.keys(LOOKALIKE).join('')}]`, 'gu')

/** Sem invisíveis, com pontos e letras de largura normal, minúsculas e letras parecidas trocadas. */
function unmask(text: string): string {
  return text
    .normalize('NFKC')
    .replace(/[\p{Cf}͏ᅟᅠㅤ]/gu, '')
    .replace(/[。｡︒]/g, '.')
    .replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2') // "ClubeDoPinha" são três palavras
    .toLowerCase()
    .replace(LOOKALIKE_RE, (ch) => LOOKALIKE[ch] ?? ch)
}

const LEET: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '8': 'b', '@': 'a', $: 's', '!': 'i', '|': 'i', '€': 'e' }

function tokens(plain: string): string[] {
  const parts = plain.split(/[^a-zçñ]+/u).filter(Boolean)
  // Letras soltas em sequência viram uma palavra: "p o r r a", "p.o.r.r.a".
  const out: string[] = []
  let run = ''
  for (const t of parts) {
    if (t.length === 1) {
      run += t
      continue
    }
    if (run) out.push(run)
    run = ''
    out.push(t)
  }
  if (run) out.push(run)
  return out
}

/**
 * As palavras do texto, de dois jeitos: com número e símbolo valendo como
 * letra ("p0rr4", "P1nh4") e valendo como separador ("Merda!", "Suporte1").
 * Uma regra bate se bater em qualquer um.
 */
export function words(text: string): string[] {
  const plain = unmask(text).normalize('NFKD').replace(/\p{M}/gu, '')
  const asLetters = plain.replace(/[0134578@$!|€]/g, (ch) => LEET[ch] ?? ch)
  return [...new Set([...tokens(plain), ...tokens(asLetters)])]
}

/** "porraaaa" e "porra" são a mesma palavra. */
const squash = (w: string) => w.replace(/(.)\1+/g, '$1')
/** Para as ofensas de ódio, só três ou mais viram duas: "niggggger" é "nigger", e "Níger" continua Níger. */
const trim3 = (w: string) => w.replace(/(.)\1{2,}/g, '$1$1')
const accentless = (t: string) => t.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()

/** Plural e flexões de sempre. Sem "a" e "o" soltos: "pinhão" não é "pinha", "Spica" não é ofensa. */
const PLURAL = ['', 's', 'es']
const FLEXIONS = [...PLURAL, 'ing', 'in', 'er', 'ers', 'ed', 'ao', 'oes', 'ada', 'ado', 'adas', 'ados', 'eiro', 'eira', 'ice', 'zinha', 'zinho', 'zona', 'zao']
/** Diminutivo e aumentativo trocam a última vogal: merda → merdinha, puta → putona. */
const DIMINUTIVES = ['inha', 'inho', 'inhas', 'inhos', 'ona', 'onas']

function matcher(terms: string[], opts: { form: (w: string) => string; suffixes: string[]; diminutives?: boolean }) {
  const set = new Set(terms.map((t) => opts.form(accentless(t))))
  const stems = new Set(opts.diminutives ? [...set].filter((t) => /[aeo]$/.test(t)).map((t) => t.slice(0, -1)) : [])
  const hit = (w: string) =>
    opts.suffixes.some((s) => w.length > s.length && w.endsWith(s) && set.has(w.slice(0, w.length - s.length))) ||
    DIMINUTIVES.some((s) => w.length > s.length && w.endsWith(s) && stems.has(w.slice(0, w.length - s.length)))
  return (text: string) => words(text).some((w) => hit(opts.form(w)))
}

// ---------------------------------------------------------------- links

/**
 * Fim de domínio que aparece em link de verdade. Uma lista, e não "qualquer
 * coisa depois do ponto", para não barrar abreviação comum na conversa
 * ("cap.5", "p.ex", "Sr.Silva").
 */
const TLDS = [
  'com', 'net', 'org', 'br', 'pt', 'io', 'me', 'ly', 'app', 'link', 'site', 'shop', 'store', 'info', 'co', 'xyz', 'gg',
  'tv', 'cc', 'to', 'sh', 'ai', 'dev', 'page', 'live', 'online', 'club', 'fun', 'top', 'vip', 'ws', 'biz', 'pro', 'one',
  'us', 'uk', 'de', 'fr', 'es', 'it', 'ru', 'cn', 'in', 'mx', 'ar', 'cl', 'eu', 'blog', 'news', 'chat', 'email', 'click',
  'website', 'space', 'tech', 'world', 'social', 'group', 'team', 'work', 'zone', 'icu', 'bio', 'lat', 'wtf',
  // encurtadores e páginas de links
  'ee', 'gl', 'gle', 'be', 'gd', 'am', 'at', 'li', 'tk', 'ml', 'ga', 'cf', 'nu', 'la', 'fm', 'ms', 'im', 'so',
]
/**
 * Finais que também são palavra ("ontem.de novo", "livro.me emocionei", "ayer.es
 * genial"): só contam com barra depois ou com um nome curto antes, como em
 * t.me, wa.me e bit.do.
 */
const WORDLIKE = new Set(['me', 'de', 'es', 'it', 'in', 'to', 'us', 'at', 'am', 'be', 'so', 'la', 'li', 'ar', 'pro', 'one', 'top', 'fun', 'nu', 'im', 'ms'])
const DOMAIN = new RegExp(
  `(?:^|[^\\p{L}\\p{N}.-])([\\p{L}\\p{N}-]+(?:\\.[\\p{L}\\p{N}-]+)*)(\\s*)\\.(\\s*)(${TLDS.join('|')})(?![\\p{L}\\p{N}])(\\s*\\/)?`,
  'gu',
)
/** "t[.]me", "discord(dot)gg", "t dot me": o jeito de escrever link para escapar de filtro. */
const DISGUISED_DOT = new RegExp(`[[({]\\s*(\\.|ponto|dot|punto)\\s*[\\])}]|\\b(dot|punto)\\s+(${TLDS.join('|')})\\b`, 'u')

/** O texto parece levar a um endereço. Vale para nomes e para as mensagens de quem não é dono. */
export function looksLikeLink(text: string): boolean {
  const plain = unmask(text)
  if (/https?:|www\s*\.|:\/\/|\\\\/.test(plain)) return true
  if (DISGUISED_DOT.test(plain)) return true
  for (const m of plain.matchAll(DOMAIN)) {
    const [, label, before, after, tld, slash] = m as unknown as [string, string, string, string, string, string | undefined]
    // Espaço dos dois lados (" . ") ou com barra depois é disfarce; de um lado só, sem barra, é frase ("Gostei. Com").
    if ((before || after) && !(before && after) && !slash) continue
    if (WORDLIKE.has(tld) && !slash && label.split('.').pop()!.length > 3) continue
    return true
  }
  return false
}

/** Nome com @ parece perfil de rede social ou e-mail: também é um jeito de levar a outro lugar. */
export const looksLikeHandle = (text: string) => /[@＠]/.test(text)

// ------------------------------------------------------------------ listas

/** Marca e equipe: ninguém se chama assim, nem um clube. Palavra inteira, sem plural: "Pinhas" é nome. */
const RESERVED = [
  'pinha', 'pinhabook', 'studioaraucaria',
  'suporte', 'support', 'soporte', 'oficial', 'official', 'verificado', 'verificada', 'verified',
  'admin', 'administrador', 'administradora', 'administracao', 'administrator', 'administracion',
  'moderador', 'moderadora', 'moderacao', 'moderator', 'moderacion',
]
/** A marca do estúdio em duas palavras; "Araucária" sozinha é cidade e árvore. */
const RESERVED_PAIRS: Array<[string, string]> = [['studio', 'araucaria'], ['estudio', 'araucaria']]

/**
 * Ofensas de ódio (raça, origem, orientação, identidade). Valem em todo
 * texto. Só as que não têm outro sentido comum em pt, en ou es: "Kike" é
 * apelido, "spice" é tempero, "chink" é fresta.
 */
const SLURS = ['nigger', 'nigga', 'faggot', 'tranny', 'wetback', 'maricon', 'sudaca']

/** Palavrão e xingamento: fora dos nomes, que aparecem para todo mundo e nos avisos. */
const PROFANITY = [
  // pt
  'porra', 'caralho', 'buceta', 'boceta', 'xoxota', 'xereca', 'piroca', 'puta', 'puto', 'putaria', 'merda', 'foder', 'foda',
  'fodase', 'fudido', 'fodido', 'cuzao', 'arrombado', 'arrombada', 'vagabunda', 'vadia', 'otario', 'babaca', 'corno', 'punheta',
  'siririca', 'desgracado', 'escroto', 'bosta', 'fdp', 'pqp', 'vsf', 'tnc', 'krl',
  // Ofensas que às vezes são retomadas por quem é alvo delas: fora dos nomes, livres na conversa.
  'viado', 'traveco', 'sapatao', 'mongoloide',
  // en
  'fuck', 'fucker', 'motherfucker', 'shit', 'bullshit', 'cunt', 'pussy', 'bitch', 'asshole', 'whore', 'slut', 'wanker', 'twat',
  // es
  'mierda', 'joder', 'pendejo', 'cabron', 'verga', 'chingar', 'chinga', 'culero', 'gilipollas', 'pinche',
]

const hasReserved = matcher(RESERVED, { form: squash, suffixes: [''] })
const hasSlur = matcher(SLURS, { form: trim3, suffixes: PLURAL })
const hasProfanity = matcher(PROFANITY, { form: squash, suffixes: FLEXIONS, diminutives: true })

function hasReservedPair(text: string): boolean {
  const ws = tokens(unmask(text).normalize('NFKD').replace(/\p{M}/gu, ''))
  return ws.some((w, i) => RESERVED_PAIRS.some(([a, b]) => w === a && ws[i + 1] === b))
}

export type NameProblem = 'link' | 'reserved' | 'offensive'

/** O que impede o texto de ser nome. `null` quando pode. */
export function nameProblem(name: string): NameProblem | null {
  if (looksLikeLink(name) || looksLikeHandle(name)) return 'link'
  if (hasSlur(name) || hasProfanity(name)) return 'offensive'
  if (hasReserved(name) || hasReservedPair(name)) return 'reserved'
  return null
}

/** Palavrão ou ofensa: vale para o rótulo do link de compra, que pode ter domínio e "oficial". */
export const hasOffensiveTerm = (text: string) => hasSlur(text) || hasProfanity(text)

/** Ofensa de ódio no texto: vale para mensagem, descrição e recado. */
export const hasHateTerm = (text: string) => hasSlur(text)
