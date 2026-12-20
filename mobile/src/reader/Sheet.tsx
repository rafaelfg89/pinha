import { X } from 'lucide-react-native'
import type { ReactNode } from 'react'
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { IconButton } from '@/components/IconButton'
import { useI18n } from '@/i18n'
import { radius, type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

/**
 * Folha que sobe do rodapé (Figma M08, M10, M11). Fecha pelo X, pelo fundo
 * escurecido ou pelo voltar do sistema. Para o leitor de tela é um diálogo.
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
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <View style={styles.root}>
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityRole="button" accessibilityLabel={t('common.close')} />
        <View accessibilityViewIsModal style={[styles.sheet, { backgroundColor: c.bgCanvas, paddingBottom: Math.max(insets.bottom, 12) }]}>
          <View style={[styles.handle, { backgroundColor: c.borderDefault }]} />
          <View style={styles.head}>
            <Text accessibilityRole="header" style={[type.title, styles.title, { color: c.textPrimary }, titleStyle]} numberOfLines={2}>
              {title}
            </Text>
            <IconButton variant="tonal" accessibilityLabel={t('common.close')} icon={<X size={20} color={c.textPrimary} />} onPress={onClose} />
          </View>
          <ScrollView style={styles.scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
            {children}
          </ScrollView>
          {footer ? <View style={styles.footer}>{footer}</View> : null}
        </View>
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: 'rgba(20, 16, 12, 0.4)' },
  sheet: { borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, maxHeight: '86%', paddingTop: 8 },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, marginBottom: 4 },
  head: { flexDirection: 'row', alignItems: 'center', paddingLeft: 20, paddingRight: 8, gap: 8 },
  title: { flex: 1 },
  scroll: { flexGrow: 0 },
  content: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 16, gap: 16 },
  footer: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingTop: 8 },
})
