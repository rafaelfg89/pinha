/**
 * URLs assinadas para baixar um livro.
 *
 * O arquivo nunca é público: não existe caminho estático para ele. Quem quer
 * baixar pede a URL com a sessão (`POST /v1/files/:md5/url`) e recebe um link
 * que vale **cinco minutos**, para **um arquivo** e **uma conta**.
 *
 * Por que URL assinada em vez de baixar com o `Authorization` direto: o
 * download em segundo plano do Android e do iOS (e o `<a download>` da web)
 * não mandam cabeçalho. A URL carrega a permissão, e por isso vive pouco e
 * tem chave própria (`FILE_URL_SECRET`), separada da das sessões.
 *
 * O token vai na query, e query de URL acaba em log. Por isso o servidor tira
 * a query de toda linha de log (ver `server.ts`).
 */

import { SignJWT, jwtVerify } from 'jose'
import { env } from '../env.ts'
import { errors } from '../lib/http.ts'

const key = new TextEncoder().encode(env.FILE_URL_SECRET)
const AUDIENCE = 'file-download'

export async function signDownloadUrl(accountId: string, cloudFileId: string) {
  const expiresAt = new Date(Date.now() + env.SIGNED_URL_TTL_SECONDS * 1000)
  const token = await new SignJWT({ f: cloudFileId })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(accountId)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(Math.floor(expiresAt.getTime() / 1000))
    .sign(key)

  return { url: `${env.PUBLIC_API_URL}/v1/files/download?t=${token}`, expiresAt: expiresAt.toISOString() }
}

export async function verifyDownloadToken(token: string): Promise<{ accountId: string; cloudFileId: string }> {
  try {
    const { payload } = await jwtVerify(token, key, { audience: AUDIENCE, algorithms: ['HS256'] })
    if (typeof payload.sub !== 'string' || typeof payload.f !== 'string') throw new Error('incompleto')
    return { accountId: payload.sub, cloudFileId: payload.f }
  } catch {
    throw errors.forbidden('DOWNLOAD_LINK_INVALID', 'Link de download inválido ou vencido', {
      userMessage: 'O link de download expirou. Tente baixar de novo.',
    })
  }
}
