import type { ReactNode } from 'react'
import { Image, StyleSheet, Text, View } from 'react-native'
import { ART } from '@/brand/assets'
import { type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

/**
 * Estado com uma pessoa em recorte de papel (Figma M22–M28): carregando, vazio ou erro.
 * Mensagem curta, sem culpar o leitor, sempre com uma saída (children = botões).
 */
export function StateView({ art, title, text, children, size = 210 }: {
  art: keyof typeof ART
  title: string
  text?: string
  children?: ReactNode
  size?: number
}) {
  const { c } = useTheme()
  return (
    <View style={styles.root}>
      <Image source={ART[art]} style={{ width: size, height: size }} resizeMode="contain" accessible={false} importantForAccessibility="no" accessibilityElementsHidden />
      <Text accessibilityRole="header" style={[type.title, styles.center, { color: c.textPrimary }]}>
        {title}
      </Text>
      {text ? <Text style={[type.body, styles.center, { color: c.textSecondary }]}>{text}</Text> : null}
      {children ? <View style={styles.actions}>{children}</View> : null}
    </View>
  )
}

const styles = StyleSheet.create({
  root: { alignItems: 'center', gap: 12, paddingHorizontal: 12, paddingVertical: 16 },
  center: { textAlign: 'center' },
  actions: { alignSelf: 'stretch', gap: 10, marginTop: 8 },
})
