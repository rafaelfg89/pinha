import type { ReactNode } from 'react'
import { ChevronLeft } from 'lucide-react-native'
import { ScrollView, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { FLOATING_BAR_SPACE } from '@/components/AppNav'
import { IconButton } from '@/components/IconButton'
import { useI18n } from '@/i18n'
import { useWindowLayout } from '@/theme/layout'
import { type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

interface Props {
  title: string
  /** Linha pequena acima do título (ex.: a data no Início). */
  subtitle?: string
  children?: ReactNode
  /** Linha pequena abaixo do título (Figma V06: "7 livros · 3 em leitura · 1 concluído"). */
  note?: string
  /** Linha manuscrita em ember abaixo do título (Figma V08: "14 palavras guardadas como pinhões"). */
  tagline?: string
  /** Ações à direita do título (IconButtons, busca). */
  actions?: ReactNode
  /** Largura máxima do conteúdo (texto e formulários: READABLE_WIDTH). Sem valor, ocupa a janela. */
  maxWidth?: number
  /** Sem rolagem própria (a tela cuida dela, ex.: lista + detalhe). */
  fixed?: boolean
  /** Tela fora das abas: mostra o voltar acima do título. */
  onBack?: () => void
}

/**
 * Estrutura de tela com título grande (Figma "Mobile/TopBar · Grande" e T01–T08).
 * A margem lateral segue a classe da janela (16 no celular, 24 a partir de 600),
 * e o conteúdo pode ter largura máxima para não virar linhas de 1200 px.
 */
export function Screen({ title, subtitle, note, tagline, children, actions, maxWidth, fixed, onBack }: Props) {
  const { c } = useTheme()
  const { t } = useI18n()
  const { gutter, widthClass, rail } = useWindowLayout()
  const back = onBack ? (
    <View style={styles.back}>
      <IconButton accessibilityLabel={t('common.back')} icon={<ChevronLeft size={26} color={c.textPrimary} />} onPress={onBack} />
    </View>
  ) : null
  const header = (
    <View style={styles.header}>
      <View style={styles.titles}>
        {subtitle ? <Text style={[type.subhead, { color: c.textSecondary }]}>{subtitle}</Text> : null}
        <Text accessibilityRole="header" style={[type.largeTitle, { color: c.textPrimary }]}>
          {title}
        </Text>
        {note ? <Text style={[type.caption, { color: c.textSecondary }]}>{note}</Text> : null}
        {tagline ? <Text style={[type.handSmall, { color: c.emberText }]}>{tagline}</Text> : null}
      </View>
      {actions ? <View style={styles.actions}>{actions}</View> : null}
    </View>
  )
  // Com a barra flutuante embaixo, o conteúdo rola por trás dela: sobra espaço no fim.
  const inner = {
    paddingHorizontal: gutter,
    paddingTop: widthClass === 'compact' ? 0 : 16,
    paddingBottom: rail ? 32 : FLOATING_BAR_SPACE,
    width: '100%' as const,
    maxWidth,
    alignSelf: 'center' as const,
  }
  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={[styles.root, { backgroundColor: c.paper }]}>
      {fixed ? (
        <View style={[styles.fixed, inner]}>
          {back}
          {header}
          {children}
        </View>
      ) : (
        <ScrollView contentContainerStyle={[styles.content, inner]}>
          {back}
          {header}
          {children}
        </ScrollView>
      )}
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { gap: 16 },
  fixed: { flex: 1, gap: 16 },
  header: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', paddingTop: 8, gap: 8 },
  titles: { flexShrink: 1, flexGrow: 1, gap: 2 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 },
  back: { marginLeft: -8, marginBottom: -12 },
})
