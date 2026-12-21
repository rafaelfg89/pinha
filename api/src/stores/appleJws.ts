/**
 * Verificação dos JWS da App Store (StoreKit 2 e App Store Server
 * Notifications v2).
 *
 * Cada JWS traz no cabeçalho a cadeia de certificados (`x5c`): folha,
 * intermediário da Apple e a raiz. Confiar no JWS é provar quatro coisas, e
 * pular qualquer uma deixa forjar uma assinatura:
 *
 * 1. a raiz da cadeia é **exatamente** a Apple Root CA - G3 (impressão
 *    digital fixada em `env.ts`; os testes trocam pela raiz de teste);
 * 2. cada certificado foi assinado pelo seguinte, e todos estão na validade;
 * 3. a folha e o intermediário têm as extensões que a Apple usa para marcar
 *    "isto é da App Store" (OIDs `…6.11.1` e `…6.2.1`) — sem isso, qualquer
 *    certificado emitido sob a mesma raiz para outro fim serviria;
 * 4. o JWS foi assinado pela chave da folha, com ES256.
 *
 * Tudo com `node:crypto` e `jose`; nenhuma biblioteca da Apple.
 */

import { X509Certificate } from 'node:crypto'
import { compactVerify, decodeProtectedHeader } from 'jose'
import { env } from '../env.ts'

/** OID 1.2.840.113635.100.6.11.1, codificado em DER: marca a folha de assinatura da App Store. */
const LEAF_OID = Buffer.from([0x06, 0x0a, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x63, 0x64, 0x06, 0x0b, 0x01])
/** OID 1.2.840.113635.100.6.2.1: marca o intermediário (WWDR). */
const INTERMEDIATE_OID = Buffer.from([0x06, 0x0a, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x63, 0x64, 0x06, 0x02, 0x01])

export class AppleJwsError extends Error {}

export async function verifyAppleJws<T>(jws: string, now = new Date()): Promise<T> {
  let x5c: string[] | undefined
  try {
    const header = decodeProtectedHeader(jws)
    if (header.alg !== 'ES256') throw new AppleJwsError(`alg ${header.alg} recusado`)
    x5c = header.x5c
  } catch (e) {
    if (e instanceof AppleJwsError) throw e
    throw new AppleJwsError('cabeçalho ilegível')
  }
  if (!x5c || x5c.length !== 3) throw new AppleJwsError('cadeia x5c ausente ou incompleta')

  let certs: X509Certificate[]
  try {
    certs = x5c.map((der) => new X509Certificate(Buffer.from(der, 'base64')))
  } catch {
    throw new AppleJwsError('certificado ilegível')
  }
  const [leaf, intermediate, root] = certs as [X509Certificate, X509Certificate, X509Certificate]

  const fingerprint = root.fingerprint256.replace(/:/g, '').toUpperCase()
  if (!env.APPLE_ROOT_FINGERPRINTS.includes(fingerprint)) throw new AppleJwsError('raiz não é a da Apple')

  for (const cert of certs) {
    if (new Date(cert.validFrom) > now || new Date(cert.validTo) < now) {
      throw new AppleJwsError('certificado fora da validade')
    }
  }
  if (!leaf.checkIssued(intermediate) || !leaf.verify(intermediate.publicKey)) {
    throw new AppleJwsError('folha não assinada pelo intermediário')
  }
  if (!intermediate.checkIssued(root) || !intermediate.verify(root.publicKey)) {
    throw new AppleJwsError('intermediário não assinado pela raiz')
  }
  if (!leaf.raw.includes(LEAF_OID)) throw new AppleJwsError('folha sem a marca da App Store')
  if (!intermediate.raw.includes(INTERMEDIATE_OID)) throw new AppleJwsError('intermediário sem a marca da Apple')

  try {
    const { payload } = await compactVerify(jws, leaf.publicKey, { algorithms: ['ES256'] })
    return JSON.parse(new TextDecoder().decode(payload)) as T
  } catch {
    throw new AppleJwsError('assinatura do JWS não confere')
  }
}
