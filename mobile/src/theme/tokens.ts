// Tokens do Pinha Book — espelham as variáveis do Figma ("Folio / Cores" e
// "Folio / Dimensões") e os estilos de texto "Mobile/*" da página 07 · Mobile.
// Contraste conferido no quadro "Acessibilidade — critérios e contraste".

export type ColorScheme = 'light' | 'dark'

const light = {
  bgCanvas: '#f6f3ee',
  bgSurface: '#ffffff',
  bgSubtle: '#efebe4',
  bgInverse: '#1b1a18',
  textPrimary: '#1b1a18',
  textSecondary: '#6f6a62',
  /** Só decorativo: 2,4:1 sobre o canvas. Nunca para texto que precisa ser lido. */
  textTertiary: '#a39e95',
  textInverse: '#ffffff',
  /** Texto e ícones sobre accentPrimary (âmbar). Escuro fixo nos dois modos: 9,3:1. */
  textOnAccent: '#1b1a18',
  /** Decorativo (1,3:1). Bordas de campos e controles usam textSecondary. */
  borderDefault: '#e7e2da',
  accentPrimary: '#f4b23e',
  accentSoft: '#fdf1d8',
  accentInk: '#8a5a00',
  highlightYellow: '#fce58a',
  statusSuccess: '#2f7b54',
  statusDanger: '#c03a25',
  // Marca (recorte de papel). Verde araucária = seleção; terracota = progresso; âmbar = ação.
  brandTerracotta: '#C8612B',
  brandTerracottaSoft: '#F6DCCB',
  brandSage: '#A9C4A6',
  brandSageSoft: '#E6EFE3',
  brandAraucaria: '#2F6B3A',
  brandPinhao: '#8E3F1A',
  brandButter: '#F7D58A',
  brandLine: '#5A2A14',
}

const dark: typeof light = {
  bgCanvas: '#141311',
  bgSurface: '#1e1c1a',
  bgSubtle: '#2a2724',
  bgInverse: '#f2efea',
  textPrimary: '#f2efea',
  textSecondary: '#a8a29a',
  textTertiary: '#6f6a62',
  textInverse: '#1b1a18',
  textOnAccent: '#1b1a18',
  borderDefault: '#34312d',
  accentPrimary: '#f4b23e',
  accentSoft: '#3a2f1a',
  accentInk: '#f6c870',
  highlightYellow: '#6b5a17',
  statusSuccess: '#5dbb8a',
  statusDanger: '#f07a66',
  brandTerracotta: '#E08A5C',
  brandTerracottaSoft: '#4A2A1C',
  brandSage: '#6F8F6C',
  brandSageSoft: '#26302A',
  brandAraucaria: '#8DBE93',
  brandPinhao: '#E7A27F',
  brandButter: '#5C4A1E',
  brandLine: '#E9C7B4',
}

export const colors = { light, dark }
export type Colors = typeof light

export const space = { 4: 4, 8: 8, 12: 12, 16: 16, 20: 20, 24: 24, 32: 32, 40: 40, 56: 56 } as const
export const radius = { sm: 8, md: 12, lg: 20, xl: 28, full: 999 } as const

/** Alvo mínimo de toque (Android 48 dp; iOS pede 44 pt — usamos 48 nos dois). */
export const minTouch = 48

/** Sombra de recorte de papel (Figma: Shadow/Paper). */
export const paperShadow = {
  shadowColor: '#5A2A14',
  shadowOpacity: 0.1,
  shadowRadius: 9,
  shadowOffset: { width: 0, height: 4 },
  elevation: 3,
} as const

// Escala tipográfica "Mobile/*". Os tamanhos são a base: o sistema escala com
// o tamanho de texto do usuário (allowFontScaling fica ligado em todo o app).
export const type = {
  largeTitle: { fontFamily: 'Fraunces-SemiBold', fontSize: 30, lineHeight: 36, letterSpacing: -0.3 },
  title: { fontFamily: 'Fraunces-SemiBold', fontSize: 22, lineHeight: 28, letterSpacing: -0.2 },
  headline: { fontFamily: 'Inter-SemiBold', fontSize: 17, lineHeight: 24, letterSpacing: -0.2 },
  body: { fontFamily: 'Inter-Regular', fontSize: 16, lineHeight: 24 },
  callout: { fontFamily: 'Inter-Medium', fontSize: 15, lineHeight: 20 },
  subhead: { fontFamily: 'Inter-Regular', fontSize: 14, lineHeight: 20 },
  caption: { fontFamily: 'Inter-Medium', fontSize: 12, lineHeight: 16, letterSpacing: 0.2 },
  reading: { fontFamily: 'Literata-Regular', fontSize: 18, lineHeight: 30 },
} as const
