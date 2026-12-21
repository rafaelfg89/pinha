import { ArrowRight } from 'lucide-react-native'
import { Pressable, StyleSheet, Text, type PressableProps } from 'react-native'
import { minTouch, radius, type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

type Variant = 'primary' | 'secondary' | 'ghost' | 'destructive'

interface Props extends Omit<PressableProps, 'children'> {
  label: string
  variant?: Variant
  /** Para ações cujo resultado não é óbvio pelo rótulo (ex.: "Abre o seletor de arquivos"). */
  hint?: string
  /** Seta laranja depois do rótulo (padrão: só no principal). */
  arrow?: boolean
}

/**
 * Botão v2 (Figma: v2/Botão).
 * - principal: retângulo ink, cantos de 4, 56 de altura, rótulo manuscrito creme
 *   e seta ember — um por tela;
 * - secundário: contorno ink;
 * - "ghost": só texto (ex.: "Agora não");
 * - destrutivo: contorno com texto em vermelho.
 */
export function Button({ label, variant = 'primary', hint, arrow, style, ...rest }: Props) {
  const { c } = useTheme()
  const palette = {
    primary: { bg: c.ink, fg: c.onInk, border: c.ink },
    secondary: { bg: 'transparent', fg: c.textPrimary, border: c.lineStrong },
    ghost: { bg: 'transparent', fg: c.textSecondary, border: 'transparent' },
    destructive: { bg: 'transparent', fg: c.danger, border: c.danger },
  }[variant]
  const primary = variant === 'primary'
  const showArrow = arrow ?? primary

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      style={state => [
        styles.base,
        primary && styles.primary,
        { backgroundColor: palette.bg, borderColor: palette.border, opacity: state.pressed ? 0.85 : 1 },
        typeof style === 'function' ? style(state) : style,
      ]}
      {...rest}
    >
      <Text style={[primary ? styles.handLabel : variant === 'ghost' ? type.body : type.button, { color: palette.fg }]}>{label}</Text>
      {showArrow ? <ArrowRight size={20} color={c.ember} strokeWidth={2.4} /> : null}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  base: {
    minHeight: minTouch,
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: radius.sm,
    borderWidth: 1.5,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  primary: { minHeight: 56 },
  handLabel: { fontFamily: 'PinhaHand-Bold', fontSize: 19, lineHeight: 24 },
})
