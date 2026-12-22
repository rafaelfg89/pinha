/**
 * Avisos no Android, direto pelo Firebase Cloud Messaging (API HTTP v1).
 *
 * Sem intermediário: o servidor assina um JWT com a conta de serviço do
 * projeto, troca por um token de acesso do Google e manda o aviso. Só o Google
 * vê o aviso no caminho, e é isso que a Privacidade diz.
 *
 * Aqui só tradução de contrato. Quem decide quem recebe o quê é
 * `modules/notifications.ts`.
 */

import { importPKCS8, SignJWT } from 'jose'
import { z } from 'zod'
import { env } from '../env.ts'
import { outbound } from '../lib/outbound.ts'

const TOKEN_URL = 'https://oauth2.googleapis.com/token'
const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging'

export const pushConfigured = () => Boolean(env.FCM_PROJECT_ID && env.FCM_CLIENT_EMAIL && env.FCM_PRIVATE_KEY)

let cached: { token: string; expiresAt: number } | null = null

/** O token de acesso vale uma hora; pede outro cinco minutos antes de vencer. */
async function accessToken(): Promise<string> {
  if (cached && cached.expiresAt - 5 * 60_000 > Date.now()) return cached.token
  const key = await importPKCS8(env.FCM_PRIVATE_KEY!, 'RS256')
  const now = Math.floor(Date.now() / 1000)
  const assertion = await new SignJWT({ scope: SCOPE })
    .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
    .setIssuer(env.FCM_CLIENT_EMAIL!)
    .setSubject(env.FCM_CLIENT_EMAIL!)
    .setAudience(TOKEN_URL)
    .setIssuedAt(now)
    .setExpirationTime(now + 3600)
    .sign(key)
  const response = await outbound(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
  })
  if (!response.ok) throw new Error(`Google OAuth respondeu ${response.status}`)
  const body = z.object({ access_token: z.string().min(1), expires_in: z.number().int().positive() }).parse(await response.json())
  cached = { token: body.access_token, expiresAt: Date.now() + body.expires_in * 1000 }
  return cached.token
}

/** Só para testes: esquece o token de acesso guardado. */
export function forgetFcmToken() {
  cached = null
}

export type PushMessage = { title: string; body: string; data: Record<string, string> }

/**
 * `sent`: entregue ao Google. `gone`: o aparelho não existe mais (app
 * desinstalado, token trocado) e o token deve sair do banco. `retry`: falha
 * passageira; o laço tenta de novo.
 */
export type PushResult = 'sent' | 'gone' | 'retry'

export async function sendPush(token: string, message: PushMessage): Promise<PushResult> {
  let response: Response
  try {
    response = await outbound(`https://fcm.googleapis.com/v1/projects/${encodeURIComponent(env.FCM_PROJECT_ID!)}/messages:send`, {
      method: 'POST',
      headers: { authorization: `Bearer ${await accessToken()}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        message: {
          token,
          notification: { title: message.title, body: message.body },
          data: message.data,
          android: { priority: 'high', notification: { channel_id: 'clubs' } },
        },
      }),
    })
  } catch {
    return 'retry'
  }
  if (response.ok) return 'sent'
  if (response.status === 404) return 'gone'
  if (response.status === 401) {
    cached = null
    return 'retry'
  }
  if (response.status === 400) {
    // Token mal formado também é aparelho perdido; o resto do 400 é erro nosso e não melhora repetindo.
    const detail = await response.text().catch(() => '')
    return /UNREGISTERED/.test(detail) || /registration token/i.test(detail) ? 'gone' : 'retry'
  }
  return 'retry'
}
