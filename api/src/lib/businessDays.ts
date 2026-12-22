/**
 * Prazo em dias úteis, contados no horário de São Paulo: a denúncia recebida
 * na sexta à noite vence na terça à noite, não no domingo.
 *
 * Feriados não entram: o prazo é a promessa mínima, e responder antes é sempre
 * possível.
 */
const ZONE_OFFSET_MS = 3 * 60 * 60 * 1000 // São Paulo não tem horário de verão desde 2019

export function addBusinessDays(from: Date, days: number): Date {
  const local = new Date(from.getTime() - ZONE_OFFSET_MS)
  let left = days
  while (left > 0) {
    local.setUTCDate(local.getUTCDate() + 1)
    const weekday = local.getUTCDay()
    if (weekday !== 0 && weekday !== 6) left--
  }
  return new Date(local.getTime() + ZONE_OFFSET_MS)
}
