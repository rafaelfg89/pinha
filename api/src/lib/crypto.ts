/**
 * Primitivas de criptografia, sem conhecimento de domínio.
 *
 * Tudo aqui é `node:crypto`: nenhuma dependência a mais para auditar, e as
 * mesmas primitivas que o resto do ecossistema usa.
 */

import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto'
import { env } from '../env.ts'

const encryptionKey = Buffer.from(env.DATA_ENCRYPTION_KEY, 'base64url').subarray(0, 32)
const lookupKey = Buffer.from(env.LOOKUP_HMAC_KEY, 'base64url')

export function sha256Hex(value: string | Buffer): string {
  return createHash('sha256').update(value).digest('hex')
}

/** Bytes aleatórios em base64url: refresh tokens, códigos de uso único, state. */
export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url')
}

/** Comparação em tempo constante. Tamanhos diferentes já respondem não. */
export function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a)
  const bb = Buffer.from(b)
  if (ba.length !== bb.length) return false
  return timingSafeEqual(ba, bb)
}

/** O desafio PKCE S256: base64url(sha256(verifier)), como no RFC 7636. */
export function pkceChallenge(verifier: string): string {
  return createHash('sha256').update(verifier).digest('base64url')
}

/**
 * Chave de busca de um valor pessoal (e-mail), sem guardar o valor.
 *
 * HMAC e não hash puro: sem a chave, ninguém confere uma lista de e-mails
 * conhecidos contra a coluna.
 */
export function lookupHash(value: string): string {
  return createHmac('sha256', lookupKey).update(value.trim().toLowerCase()).digest('hex')
}

/**
 * Assinatura curta de um valor para um fim só (o link de descadastro, por
 * exemplo). A chave é derivada da de busca com o nome do fim: uma assinatura
 * de um fim não vale em outro, nem como chave de busca.
 */
export function purposeMac(purpose: string, value: string): string {
  const key = createHmac('sha256', lookupKey).update(`pinha/${purpose}/v1`).digest()
  return createHmac('sha256', key).update(value).digest('base64url').slice(0, 32)
}

/**
 * Cifra com AES-256-GCM. Formato: `v1.<iv>.<tag>.<cifrado>`, tudo base64url.
 *
 * O prefixo de versão existe para a troca de chave: quando houver `v2`, as
 * linhas antigas continuam legíveis até serem regravadas.
 */
export function encrypt(plaintext: string): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', encryptionKey, iv)
  const data = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return ['v1', iv.toString('base64url'), tag.toString('base64url'), data.toString('base64url')].join('.')
}

export function decrypt(sealed: string): string {
  const [version, iv, tag, data] = sealed.split('.')
  if (version !== 'v1' || !iv || !tag || !data) throw new Error('formato cifrado desconhecido')
  const decipher = createDecipheriv('aes-256-gcm', encryptionKey, Buffer.from(iv, 'base64url'))
  decipher.setAuthTag(Buffer.from(tag, 'base64url'))
  return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8')
}

/**
 * O pseudônimo de uma conta, para o backoffice: `L-` mais seis caracteres.
 *
 * Derivado do id com a chave de busca, então é estável e não se reverte para
 * o id sem a chave. É o único nome de pessoa que o backoffice conhece.
 */
export function pseudonymFor(accountId: string): string {
  const digest = createHmac('sha256', lookupKey).update(`pseudonym:${accountId}`).digest()
  // Base32 de Crockford: sem I, L, O e U, que se confundem lidos em voz alta.
  const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
  let out = ''
  for (let i = 0; i < 6; i++) out += alphabet[digest[i]! % 32]
  return `L-${out}`
}
