// Tokens do Pinha Book — UI v2 (estilo editorial). Espelham as variáveis
// "Pinha v2 · Cores" e os estilos de texto "v2/*" do Figma (página
// "Design System v2"). Regras de contraste:
// - ember (laranja) só em títulos manuscritos grandes (≥ 24), ícones e sobre ink;
// - texto laranja pequeno usa emberText;
// - textDecorative nunca é usado em texto que precisa ser lido.

export type ColorScheme = 'light' | 'dark'

const light = {
  paper: '#F6EEE3',
  paper2: '#EDE3D4',
  card: '#FFFCF6',
  ink: '#161513',
  /** Texto e ícones sobre ink (botão principal, aba ativa, aviso). */
  onInk: '#F6EEE3',
  forest: '#223D31',
  /** Texto sobre forest (painel da meta diária). */
  onForest: '#F6EEE3',
  textPrimary: '#161513',
  textSecondary: '#5C564E',
  /** Só decorativo (números de fundo, ornamentos). Nunca para texto que precisa ser lido. */
  textDecorative: '#8A8378',
  lineSoft: '#E2D7C6',
  lineStrong: '#161513',
  ember: '#E25A10',
  emberText: '#B04A10',
  emberSoft: '#FBE1D0',
  blush: '#F4B3B6',
  sage: '#9AAE8E',
  butter: '#F3C969',
  pinecone: '#7A3B1E',
  success: '#2F7B54',
  danger: '#C03A25',
  /** Fundo do selo de avisos que apagam algo. */
  dangerSoft: '#F8DCD6',
  highlight: '#F9D98A',
}

const dark: typeof light = {
  paper: '#14221B',
  paper2: '#1D3027',
  card: '#22382D',
  ink: '#F6EEE3',
  onInk: '#14221B',
  forest: '#0F1C16',
  onForest: '#F6EEE3',
  textPrimary: '#F6EEE3',
  textSecondary: '#C9C0B2',
  textDecorative: '#8E9C93',
  lineSoft: '#2E4438',
  lineStrong: '#F6EEE3',
  ember: '#F2823F',
  emberText: '#F2A06B',
  emberSoft: '#4A2614',
  blush: '#7A4548',
  sage: '#5E7359',
  butter: '#8A6A1E',
  pinecone: '#B96A45',
  success: '#7CC59A',
  danger: '#F08A74',
  dangerSoft: '#4A1E17',
  highlight: '#6B5414',
}

export const colors = { light, dark }
/** Trechos marcados: os papéis manteiga, sálvia e rosa (iguais aos de reader-web/common.js e do desktop). */
export const MARK_COLORS = {
  light: { yellow: '#F9D98A', green: '#C5D6BA', pink: '#F7C6C8' },
  dark: { yellow: '#6B5414', green: '#3B5A40', pink: '#74404A' },
} as const
export type Colors = typeof light

export const space = { 4: 4, 8: 8, 12: 12, 16: 16, 20: 20, 24: 24, 32: 32, 40: 40, 56: 56 } as const
/** Cantos quase retos (editorial): botões e campos 4, cartões 6, folhas 20. */
export const radius = { sm: 4, md: 6, lg: 8, xl: 20, full: 999 } as const

/** Alvo mínimo de toque (Android 48 dp; iOS pede 44 pt — usamos 48 nos dois). */
export const minTouch = 48

/** Sombra leve de papel (capas e cartões). */
export const paperShadow = {
  shadowColor: '#161513',
  shadowOpacity: 0.08,
  shadowRadius: 8,
  shadowOffset: { width: 0, height: 3 },
  elevation: 2,
} as const

/** Famílias empacotadas no app (src/app/_layout.tsx). */
export const fonts = {
  display: 'Fraunces-Black',
  titleBold: 'Fraunces-Bold',
  titleSemi: 'Fraunces-SemiBold',
  ui: 'Shantell-Regular',
  uiMedium: 'Shantell-Medium',
  uiBold: 'Shantell-Bold',
  hand: 'PinhaHand-Bold',
  handSemi: 'PinhaHand-SemiBold',
} as const

// Escala "v2/*". Os tamanhos são a base: o sistema escala com o tamanho de
// texto do usuário (allowFontScaling fica ligado em todo o app).
export const type = {
  /** v2/Display — Fraunces Black 44/46 */
  display: { fontFamily: fonts.display, fontSize: 44, lineHeight: 46, letterSpacing: -0.6 },
  /** v2/H1 — Fraunces Black 32/40 (32/36 no Figma): com menos altura, o Android corta o "g", o "j" e o "q". */
  largeTitle: { fontFamily: fonts.display, fontSize: 32, lineHeight: 40, letterSpacing: -0.4 },
  /** v2/H2 — Fraunces Bold 24/30 */
  title: { fontFamily: fonts.titleBold, fontSize: 24, lineHeight: 30, letterSpacing: -0.2 },
  /** v2/H3 — Fraunces SemiBold 18/24 */
  headline: { fontFamily: fonts.titleSemi, fontSize: 18, lineHeight: 24 },
  /** v2/Corpo — Shantell Sans 16/24 */
  body: { fontFamily: fonts.ui, fontSize: 16, lineHeight: 24 },
  /** v2/Rótulo — Shantell Sans Medium 14/20 */
  callout: { fontFamily: fonts.uiMedium, fontSize: 14, lineHeight: 20 },
  subhead: { fontFamily: fonts.ui, fontSize: 14, lineHeight: 20 },
  /** v2/Legenda — Shantell Sans 13/18 */
  caption: { fontFamily: fonts.ui, fontSize: 13, lineHeight: 18 },
  /** v2/Botão — Shantell Sans Bold 16/20 */
  button: { fontFamily: fonts.uiBold, fontSize: 16, lineHeight: 20 },
  /** v2/Manuscrito — Shantell Sans Informal 24/30 Bold */
  hand: { fontFamily: fonts.hand, fontSize: 24, lineHeight: 30 },
  /** v2/Manuscrito pequeno — 18/24 SemiBold */
  handSmall: { fontFamily: fonts.handSemi, fontSize: 18, lineHeight: 24 },
  /** Texto do livro (só dentro do leitor). */
  reading: { fontFamily: 'Literata-Regular', fontSize: 18, lineHeight: 30 },
} as const
