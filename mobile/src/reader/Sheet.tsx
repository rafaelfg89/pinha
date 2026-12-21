import { X } from 'lucide-react-native'
import { useEffect, useState, type ReactNode } from 'react'
import { AccessibilityInfo, Animated, BackHandler, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { IconButton } from '@/components/IconButton'
import { useI18n } from '@/i18n'
import { SHEET_MAX_WIDTH, SIDE_PANEL_WIDTH, useWindowLayout } from '@/theme/layout'
import { radius, type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

/**
 * Folha do leitor (Figma M08, M10, M11; tablet T03).
 * - Janela compacta: sobe do rodapé, por cima do livro, com fundo escurecido.
 * - Janela média: idem, mas centralizada e com no máximo 640 de largura
 *   (folhas não ocupam a largura toda em telas grandes — Material / Play Tier 2).
 * - Janela larga (≥ 840): painel lateral à direita, sem cobrir o livro: a tela
 *   do leitor encolhe para dar lugar a ele (ver `sidePanelWidth`).
 * É uma camada da própria tela, não um Modal do sistema: assim os avisos
 * (toasts) aparecem por cima dela, como no desktop. Fecha pelo X, pelo fundo e
 * pelo voltar do Android.
 */
export function Sheet({ visible, title, titleStyle, onClose, children, footer }: {
  visible: boolean
  title: string
  titleStyle?: object
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
}) {
  const { c } = useTheme()
  const { t } = useI18n()
  const insets = useSafeAreaInsets()
  const layout = useWindowLayout()
  const side = layout.twoPane
  const [slide] = useState(() => new Animated.Value(0))

  useEffect(() => {
    if (!visible) return
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose()
      return true
    })
    return () => sub.remove()
  }, [visible, onClose])

  useEffect(() => {
    if (!visible || side) return
    let alive = true
    slide.setValue(0)
    AccessibilityInfo.isReduceMotionEnabled().then(reduce => {
      if (!alive) return
      if (reduce) slide.setValue(1)
      else Animated.timing(slide, { toValue: 1, duration: 220, useNativeDriver: true }).start()
    })
    return () => {
      alive = false
    }
  }, [visible, side, slide])

  if (!visible) return null

  const head = (
    <View style={styles.head}>
      <Text accessibilityRole="header" style={[type.title, styles.title, { color: c.textPrimary }, titleStyle]} numberOfLines={2}>
        {title}
      </Text>
      <IconButton variant="tonal" accessibilityLabel={t('common.close')} icon={<X size={20} color={c.textPrimary} />} onPress={onClose} />
    </View>
  )
  const body = (
    <ScrollView style={side ? styles.flex : styles.scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      {children}
    </ScrollView>
  )

  if (side) {
    return (
      <View
        style={[
          styles.side,
          { width: SIDE_PANEL_WIDTH, paddingTop: insets.top + 8, paddingBottom: Math.max(insets.bottom, 12), paddingRight: insets.right, backgroundColor: c.paper, borderLeftColor: c.lineSoft },
        ]}
      >
        {head}
        {body}
        {footer ? <View style={styles.footer}>{footer}</View> : null}
      </View>
    )
  }

  const translateY = slide.interpolate({ inputRange: [0, 1], outputRange: [400, 0] })
  return (
    <View style={styles.overlay}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityRole="button" accessibilityLabel={t('common.close')} />
      <Animated.View
        accessibilityViewIsModal
        style={[
          styles.sheet,
          { backgroundColor: c.paper, paddingBottom: Math.max(insets.bottom, 12), maxWidth: SHEET_MAX_WIDTH, transform: [{ translateY }] },
        ]}
      >
        <View style={[styles.handle, { backgroundColor: c.lineSoft }]} />
        {head}
        {body}
        {footer ? <View style={styles.footer}>{footer}</View> : null}
      </Animated.View>
    </View>
  )
}

/** Quanto a tela do leitor precisa encolher para o painel lateral aberto. */
export function useSidePanelInset(open: boolean): number {
  const { twoPane } = useWindowLayout()
  const insets = useSafeAreaInsets()
  return open && twoPane ? SIDE_PANEL_WIDTH + insets.right : 0
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  overlay: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, justifyContent: 'flex-end', alignItems: 'center' },
  backdrop: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: 'rgba(20, 16, 12, 0.4)' },
  sheet: { width: '100%', borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, maxHeight: '86%', paddingTop: 8 },
  side: { position: 'absolute', top: 0, right: 0, bottom: 0, borderLeftWidth: StyleSheet.hairlineWidth },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, marginBottom: 4 },
  head: { flexDirection: 'row', alignItems: 'center', paddingLeft: 20, paddingRight: 8, gap: 8 },
  title: { flex: 1 },
  scroll: { flexGrow: 0 },
  content: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 16, gap: 16 },
  footer: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingTop: 8 },
})
