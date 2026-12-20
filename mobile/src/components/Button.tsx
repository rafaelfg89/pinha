import { Pressable, StyleSheet, Text, type PressableProps } from 'react-native'
import { minTouch, paperShadow, radius, type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

type Variant = 'primary' | 'secondary' | 'ghost' | 'destructive'

interface Props extends Omit<PressableProps, 'children'> {
  label: string
  variant?: Variant
  /** Para ações cujo resultado não é óbvio pelo rótulo (ex.: "Abre o seletor de arquivos"). */
  hint?: string
}

/** Botão do componente Figma "Mobile/Button": 52 px de altura, rótulo sempre visível. */
export function Button({ label, variant = 'primary', hint, style, ...rest }: Props) {
  const { c } = useTheme()
  const palette = {
    primary: { bg: c.accentPrimary, fg: c.textOnAccent, border: 'transparent' },
    secondary: { bg: c.bgSurface, fg: c.textPrimary, border: c.borderDefault },
    ghost: { bg: 'transparent', fg: c.accentInk, border: 'transparent' },
    destructive: { bg: c.bgSurface, fg: c.statusDanger, border: c.borderDefault },
  }[variant]

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      style={state => [
        styles.base,
        variant !== 'ghost' && paperShadow,
        { backgroundColor: palette.bg, borderColor: palette.border, opacity: state.pressed ? 0.85 : 1 },
        typeof style === 'function' ? style(state) : style,
      ]}
      {...rest}
    >
      <Text style={[type.headline, { color: palette.fg }]}>{label}</Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  base: {
    minHeight: Math.max(minTouch, 52),
    paddingHorizontal: 24,
    paddingVertical: 14,
    borderRadius: radius.full,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
})
