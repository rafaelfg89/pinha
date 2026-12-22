// Tipos compartilhados do módulo local "reading-live".
// O estado vem pronto do app (src/reading/liveSurface.ts); aqui só repassamos.

import type { LivePhase, LiveSegment, LiveSurfaceState } from '../../../src/reading/liveSurface'

export type { LivePhase, LiveSegment, LiveSurfaceState }

/** Ações que os botões da tela de bloqueio pedem ao app. */
export type LiveAction = 'pause' | 'resume' | 'stop'

export interface LiveActionEvent {
  action: LiveAction
  /** Id do link da sessão (o bookId, se o app mandar no estado; senão o sessionId). */
  id: string | null
  /**
   * Android: a chave da sessão que veio no link (`k`). Qualquer site ou app pode abrir um link
   * `pinhabook://`, então quem ouvir tem de conferir com o id da sessão antes de agir
   * (`decideSessionLink`). iOS: sempre null (o botão roda dentro do app).
   */
  key?: string | null
}

export interface LiveSubscription {
  remove(): void
}

export interface ReadingLiveSurface {
  start(state: LiveSurfaceState): Promise<void>
  update(state: LiveSurfaceState): Promise<void>
  end(): Promise<void>
  /**
   * Toques em Pausar / Retomar / Encerrar fora do app.
   * iOS: botões da Live Activity (LiveActivityIntent, sem abrir o app).
   * Android: as ações da notificação abrem o app pelo link `pinhabook://session/<bookId>?action=…`;
   * este ouvinte recebe o mesmo link (inclusive o que abriu o app do zero).
   */
  addActionListener(listener: (event: LiveActionEvent) => void): LiveSubscription
}
