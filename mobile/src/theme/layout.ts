import { useWindowDimensions } from 'react-native'

// Classes de tamanho de janela (Material 3 / Android "window size classes").
// A decisão é sempre pelo tamanho da JANELA, nunca por "é tablet": ela muda ao
// dobrar/desdobrar, girar e em tela dividida. No iOS, a largura compacta e a
// regular do iPhone Duo e do iPad caem nas mesmas faixas.
//   largura: compact < 600 · medium 600–839 · expanded 840–1199 · large ≥ 1200
//   altura:  compact < 480 · medium 480–899 · expanded ≥ 900

export type WidthClass = 'compact' | 'medium' | 'expanded' | 'large'
export type HeightClass = 'compact' | 'medium' | 'expanded'

export function widthClassOf(width: number): WidthClass {
  if (width < 600) return 'compact'
  if (width < 840) return 'medium'
  if (width < 1200) return 'expanded'
  return 'large'
}

export function heightClassOf(height: number): HeightClass {
  if (height < 480) return 'compact'
  if (height < 900) return 'medium'
  return 'expanded'
}

export interface WindowLayout {
  width: number
  height: number
  widthClass: WidthClass
  heightClass: HeightClass
  /** Janela larga o bastante para dois painéis lado a lado (lista + detalhe, livro + dicionário). */
  twoPane: boolean
  /** Navegação no trilho lateral em vez da barra de baixo. */
  rail: boolean
  landscape: boolean
  /** Margem lateral do conteúdo (Material: 16 / 24 / 24 / 24). */
  gutter: number
}

export function useWindowLayout(): WindowLayout {
  const { width, height } = useWindowDimensions()
  const widthClass = widthClassOf(width)
  const heightClass = heightClassOf(height)
  return {
    width,
    height,
    widthClass,
    heightClass,
    twoPane: widthClass === 'expanded' || widthClass === 'large',
    // Trilho a partir de medium; também em celular deitado (altura compacta),
    // onde a barra de baixo comeria o pouco espaço vertical.
    rail: widthClass !== 'compact' || heightClass === 'compact',
    landscape: width > height,
    gutter: widthClass === 'compact' ? 16 : 24,
  }
}

/** Largura máxima de leitura confortável para blocos de texto e formulários. */
export const READABLE_WIDTH = 720
/** Folhas de baixo não ocupam a largura toda em telas grandes (Material / Play Tier 2). */
export const SHEET_MAX_WIDTH = 640
/** Painel lateral (dicionário, aparência, sumário) em janelas largas. */
export const SIDE_PANEL_WIDTH = 400
