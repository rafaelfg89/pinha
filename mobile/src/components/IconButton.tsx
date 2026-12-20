import type { ReactNode } from 'react'
import { Pressable, StyleSheet, View, type PressableProps } from 'react-native'
import { minTouch, radius } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

interface Props extends Omit<PressableProps, 'children' | 'accessibilityLabel'> {
  /** Obrigatório: um botão só de ícone não tem texto para o leitor de tela. */
  accessibilityLabel: string
  icon: ReactNode
  variant?: 'plain' | 'tonal' | 'accent'
  /** Cor de fundo própria (ex.: no leitor, que tem temas próprios). */
  background?: string
}

/** Componente Figma "Mobile/IconButton": alvo de 48×48, fundo visual de 40. */
export function IconButton({ accessibilityLabel, icon, variant = 'plain', background, ...rest }: Props) {
  const { c } = useTheme()
  const bg = background ?? (variant === 'tonal' ? c.bgSubtle : variant === 'accent' ? c.accentSoft : 'transparent')
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} hitSlop={4} style={styles.target} {...rest}>
      <View style={[styles.circle, { backgroundColor: bg }]} importantForAccessibility="no-hide-descendants">
        {icon}
      </View>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  target: { width: minTouch, height: minTouch, alignItems: 'center', justifyContent: 'center' },
  circle: { width: 40, height: 40, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center' },
})
