import type { ReactNode } from 'react'
import { ScrollView, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

interface Props {
  title: string
  /** Linha pequena acima do título (ex.: a data no Início). */
  subtitle?: string
  children?: ReactNode
  /** Ações à direita do título (IconButtons). */
  actions?: ReactNode
}

/** Estrutura de tela com título grande (Figma "Mobile/TopBar · Grande"). */
export function Screen({ title, subtitle, children, actions }: Props) {
  const { c } = useTheme()
  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={[styles.root, { backgroundColor: c.bgCanvas }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.header}>
          <View style={styles.titles}>
            {subtitle ? <Text style={[type.subhead, { color: c.textSecondary }]}>{subtitle}</Text> : null}
            <Text accessibilityRole="header" style={[type.largeTitle, { color: c.textPrimary }]}>
              {title}
            </Text>
          </View>
          {actions ? <View style={styles.actions}>{actions}</View> : null}
        </View>
        {children}
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { paddingHorizontal: 16, paddingBottom: 32, gap: 16 },
  header: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', paddingTop: 8, gap: 8 },
  titles: { flexShrink: 1, flexGrow: 1, gap: 2 },
  actions: { flexDirection: 'row' },
})
