/** Textos da moderação que as telas de denúncias e de clubes dividem. */

import type { ReportAction, ReportReason, ReportRow } from './metrics.ts'

export const REASONS: Record<ReportReason, string> = {
  spoiler: 'Spoiler fora da etapa',
  offense: 'Ofensa ou ataque',
  spam: 'Propaganda ou repetição',
  inappropriate: 'Conteúdo impróprio',
  other: 'Outro motivo',
  scam: 'Golpe ou página falsa',
}

const ACTION_DONE: Record<ReportAction, string> = {
  hide_post: 'mensagem oculta',
  warn: 'advertência',
  remove_member: 'removida do clube',
  suspend_club: 'clube suspenso',
  dismiss: 'arquivada',
  remove_link: 'link tirado do ar',
}

/** "em 2 dias", "hoje", "atrasada": o prazo como a pessoa pensa. */
export function dueLabel(row: Pick<ReportRow, 'dueAt' | 'overdue' | 'status' | 'action'>): string {
  if (row.status !== 'open') return row.action ? ACTION_DONE[row.action] : 'respondida'
  if (row.overdue) return 'atrasada'
  const days = Math.round((Date.parse(row.dueAt) - Date.now()) / 86_400_000)
  return days <= 0 ? 'hoje' : days === 1 ? 'amanhã' : `em ${days} dias`
}

