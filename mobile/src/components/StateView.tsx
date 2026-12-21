import type { ReactNode } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import type { MascotPose } from '@/brand/assets'
import { Mascot } from '@/components/brand'
import { type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

/**
 * Estado com o serelepe (Figma M22–M28): carregando, vazio ou erro.
 * Mensagem curta, sem culpar o leitor, sempre com uma saída (children = botões).
 */
export function StateView({ pose, title, text, children, size = 210 }: {
  pose: MascotPose
  title: string
  text?: string
  children?: ReactNode
  size?: number
}) {
  const { c } = useTheme()
  return (
    <View style={styles.root}>
      <Mascot pose={pose} size={size} />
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
