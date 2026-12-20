import { Storage } from 'expo-sqlite/kv-store'
import { useSyncExternalStore } from 'react'
import { PixelRatio } from 'react-native'
import type { ColorScheme } from '@/theme/tokens'

// Aparência do texto no leitor (Figma M10). Vale para livros de texto
// ajustável (EPUB, MOBI, AZW3, FB2, TXT); no PDF só o tema muda.

export type ReaderTheme = 'light' | 'sepia' | 'dark' | 'contrast'
export type ReaderFont = 'literata' | 'inter' | 'atkinson' | 'original'
export type LineSpacing = 'compact' | 'normal' | 'wide'

export interface Appearance {
  /** null = segue o tema do app (claro/escuro). */
  theme: ReaderTheme | null
  font: ReaderFont
  lineHeight: LineSpacing
  justify: boolean
  /** Tamanho do texto acompanha o ajuste de acessibilidade do aparelho. */
  useSystemSize: boolean
  /** Em %, usado quando useSystemSize = false. */
  size: number
}

export const DEFAULT_APPEARANCE: Appearance = {
  theme: null,
  font: 'literata',
  lineHeight: 'normal',
  justify: false,
  useSystemSize: true,
  size: 100,
}

export const SIZE_MIN = 80
export const SIZE_MAX = 240
export const SIZE_STEP = 10

/** Cores do leitor (iguais às da página de leitura em reader-web/common.js). */
export const READER_COLORS: Record<ReaderTheme, { bg: string; fg: string; muted: string; bar: string; line: string; button: string; track: string; dark: boolean }> = {
  light: { bg: '#F6EEE3', fg: '#161513', muted: '#5C564E', bar: '#F6EEE3', line: '#E2D7C6', button: '#EDE3D4', track: '#E2D7C6', dark: false },
  sepia: { bg: '#EFDFC4', fg: '#3E2A1C', muted: '#6B5440', bar: '#EFDFC4', line: '#DCC7A6', button: '#E4D0B0', track: '#DCC7A6', dark: false },
  dark: { bg: '#14221B', fg: '#F6EEE3', muted: '#C9C0B2', bar: '#14221B', line: '#2E4438', button: '#1D3027', track: '#2E4438', dark: true },
  contrast: { bg: '#000000', fg: '#FFE14D', muted: '#FFFFFF', bar: '#000000', line: '#FFFFFF', button: '#000000', track: '#5A5A5A', dark: true },
}

const KEY = 'reader_appearance'
const listeners = new Set<() => void>()
let cacheRaw: string | null | undefined
let cacheValue: Appearance = DEFAULT_APPEARANCE

export function getAppearance(): Appearance {
  const raw = Storage.getItemSync(KEY)
  if (raw === cacheRaw) return cacheValue
  cacheRaw = raw
  try {
    cacheValue = raw ? { ...DEFAULT_APPEARANCE, ...(JSON.parse(raw) as Partial<Appearance>) } : DEFAULT_APPEARANCE
  } catch {
    cacheValue = DEFAULT_APPEARANCE
  }
  return cacheValue
}

export function setAppearance(patch: Partial<Appearance>): void {
  Storage.setItemSync(KEY, JSON.stringify({ ...getAppearance(), ...patch }))
  listeners.forEach(l => l())
}

export function useAppearance(): Appearance {
  return useSyncExternalStore(
    l => {
      listeners.add(l)
      return () => {
        listeners.delete(l)
      }
    },
    getAppearance,
  )
}

export function effectiveTheme(a: Appearance, scheme: ColorScheme): ReaderTheme {
  return a.theme ?? (scheme === 'dark' ? 'dark' : 'light')
}

export function effectiveSize(a: Appearance): number {
  if (!a.useSystemSize) return a.size
  return Math.round(Math.min(SIZE_MAX, Math.max(SIZE_MIN, PixelRatio.getFontScale() * 100)))
}

/** O que a página de leitura precisa saber para desenhar o texto. */
export function webSettings(a: Appearance, scheme: ColorScheme) {
  return {
    theme: effectiveTheme(a, scheme),
    font: a.font,
    lineHeight: a.lineHeight,
    justify: a.justify,
    size: effectiveSize(a),
  }
}
export type WebSettings = ReturnType<typeof webSettings>
