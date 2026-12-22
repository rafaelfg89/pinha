import { Storage } from 'expo-sqlite/kv-store'
import { useSyncExternalStore } from 'react'
import { syncDb } from './syncDb'
import { markChanged } from './syncEngine'
import type { SharingGroup } from './telemetryEvents'

// Ajustes simples do aparelho (chave/valor no SQLite local).
const listeners = new Set<() => void>()
const emit = () => listeners.forEach(l => l())
const sub = (l: () => void) => {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}

function get(key: string): string | null {
  return Storage.getItemSync(key)
}
function set(key: string, value: string): void {
  Storage.setItemSync(key, value)
  emit()
}

export const settings = {
  onboarded: () => get('onboarded') === '1',
  setOnboarded: () => set('onboarded', '1'),
  /**
   * O que a pessoa compartilha (Ajustes › Privacidade), por grupo. Vem ligado e só vale
   * com conta e termos aceitos. Quem respondeu "Agora não" na antiga tela de estatísticas
   * de uso (`analytics_consent` = 0) continua com tudo desligado até ligar por conta própria.
   */
  shares: (group: SharingGroup): boolean => (get(`share_${group}`) ?? get('analytics_consent')) !== '0',
  setShares: (group: SharingGroup, on: boolean) => set(`share_${group}`, on ? '1' : '0'),

  // Mesmos ajustes do desktop (src/main/services/settings.ts), com os mesmos padrões e limites.
  /** Idioma da tradução no dicionário: auto segue o idioma do app (em inglês, não traduz). */
  translateTo: (): TranslateSetting => {
    const v = get('translate_to')
    return v === 'pt-BR' || v === 'es' || v === 'none' ? v : 'auto'
  },
  setTranslateTo: (v: TranslateSetting) => set('translate_to', v),
  /** Tema do app: claro, escuro ou o do sistema. */
  theme: (): ThemeSetting => {
    const v = get('theme')
    return v === 'light' || v === 'dark' ? v : 'system'
  },
  setTheme: (v: ThemeSetting) => set('theme', v),
  /** Nome usado na saudação (até 60 caracteres). */
  name: (): string => get('name') ?? '',
  setName: (v: string) => set('name', v.trim().slice(0, 60)),
  /** Meta diária em minutos: 5–600, padrão 30. */
  dailyGoalMinutes: (): number => clampInt(get('daily_goal'), 5, 600, 30),
  setDailyGoalMinutes: (v: number) => {
    applySyncedGoal('daily_goal', v)
    markChanged(syncDb, 'setting', 'daily_goal')
  },
  /** Meta de livros no ano: 1–365, padrão 12. */
  yearlyGoalBooks: (): number => clampInt(get('yearly_goal'), 1, 365, 12),
  setYearlyGoalBooks: (v: number) => {
    applySyncedGoal('yearly_goal', v)
    markChanged(syncDb, 'setting', 'yearly_goal')
  },
  /** Dados de leitura iguais em todos os aparelhos da conta (Ajustes › Conta). */
  syncReading: () => get('sync_reading') !== '0',
  setSyncReading: (on: boolean) => set('sync_reading', on ? '1' : '0'),
  /** Pinha Cloud: enviar e baixar livros também pelos dados móveis. Vem desligado (só Wi-Fi). */
  cloudCellular: () => get('cloud_cellular') === '1',
  setCloudCellular: (on: boolean) => set('cloud_cellular', on ? '1' : '0'),
}

/** As metas acompanham a conta (sync.ts); os outros ajustes são de cada aparelho. */
export type GoalKey = 'daily_goal' | 'yearly_goal'
export const isGoal = (key: string): key is GoalKey => key === 'daily_goal' || key === 'yearly_goal'
export const savedGoals = (): GoalKey[] => (['daily_goal', 'yearly_goal'] as const).filter(key => get(key) !== null)

/** Meta que chegou de outro aparelho: grava sem mandar de volta. */
export function applySyncedGoal(key: GoalKey, value: number): void {
  set(key, String(key === 'daily_goal' ? clampInt(String(value), 5, 600, 30) : clampInt(String(value), 1, 365, 12)))
}

export type TranslateSetting = 'auto' | 'pt-BR' | 'es' | 'none'
export type ThemeSetting = 'light' | 'dark' | 'system'

function clampInt(raw: string | null, min: number, max: number, fallback: number): number {
  const n = raw === null ? NaN : Math.round(Number(raw))
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback
}

/** Re-renderiza quando algum ajuste muda. */
export function useSetting<T>(read: () => T): T {
  return useSyncExternalStore(sub, read)
}
