const ZONE = 'America/Sao_Paulo'

export const money = (cents: number) => `R$ ${(cents / 100).toFixed(2).replace('.', ',')}`

/** "21 de dezembro de 2027" */
export const longDay = (iso: string) =>
  new Date(iso).toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: ZONE })

export const deviceName = (platform: string | null) =>
  ({ android: 'Celular ou tablet Android', ios: 'iPhone ou iPad', windows: 'Computador com Windows', web: 'Navegador' })[platform ?? ''] ?? 'Aparelho'

/** "hoje", "ontem" ou a data. */
export function relativeDay(iso: string, now = new Date()): string {
  const day = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: ZONE })
  const diff = Math.round((Date.parse(day(now)) - Date.parse(day(new Date(iso)))) / 86_400_000)
  return diff <= 0 ? 'hoje' : diff === 1 ? 'ontem' : `em ${longDay(iso)}`
}

/** O prazo do código Pix, que o Asaas manda no horário de São Paulo: "hoje, às 23:59". */
export function pixDeadline(raw: string | null, now = new Date()): string | null {
  const match = raw && /^(\d{4}-\d{2}-\d{2})[ T](\d{2}):(\d{2})/.exec(raw)
  if (!match) return null
  const [, day, hour, minute] = match
  const today = now.toLocaleDateString('en-CA', { timeZone: ZONE })
  return `${day === today ? 'hoje' : longDay(`${day}T15:00:00Z`)}, às ${hour}:${minute}`
}
