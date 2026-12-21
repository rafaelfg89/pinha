import { CameraView } from 'expo-camera'
import { X } from 'lucide-react-native'
import { useRef, useState } from 'react'
import { AccessibilityInfo, Modal, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { IconButton } from '@/components/IconButton'
import { useI18n } from '@/i18n'
import { parseIsbn } from '@/lib/bookLookup'
import { radius, type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

/**
 * Lê o código de barras da contracapa (EAN-13, que nos livros é o próprio ISBN).
 * Quem abre já conferiu a permissão da câmera. Nenhuma imagem é guardada.
 */
export function BarcodeScanner({ onIsbn, onClose }: { onIsbn: (isbn: string) => void; onClose: () => void }) {
  const { t } = useI18n()
  const { c } = useTheme()
  const insets = useSafeAreaInsets()
  const [notBook, setNotBook] = useState(false)
  // A câmera avisa várias vezes por segundo: só a primeira leitura válida vale.
  const done = useRef(false)

  const read = (data: string) => {
    if (done.current) return
    const isbn = parseIsbn(data)
    if (!isbn) {
      if (!notBook) AccessibilityInfo.announceForAccessibility(t('scan.notBook'))
      setNotBook(true)
      return
    }
    done.current = true
    onIsbn(isbn)
  }

  return (
    <Modal visible animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <View style={styles.root}>
        <CameraView style={StyleSheet.absoluteFill} facing="back" barcodeScannerSettings={{ barcodeTypes: ['ean13'] }} onBarcodeScanned={r => read(r.data)} />
        <View style={[styles.top, { paddingTop: insets.top + 8 }]}>
          <IconButton accessibilityLabel={t('common.close')} background={c.card} icon={<X size={22} color={c.textPrimary} />} onPress={onClose} />
        </View>
        <View style={styles.middle} pointerEvents="none">
          <View style={styles.frame} />
        </View>
        <View accessibilityLiveRegion="polite" style={[styles.note, { backgroundColor: c.card, marginBottom: insets.bottom + 24 }]}>
          <Text accessibilityRole="header" style={[type.headline, styles.center, { color: c.textPrimary }]}>
            {notBook ? t('scan.notBook') : t('scan.title')}
          </Text>
          <Text style={[type.callout, styles.center, { color: c.textSecondary }]}>{notBook ? t('scan.notBookText') : t('scan.text')}</Text>
        </View>
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#161513', justifyContent: 'space-between' },
  top: { flexDirection: 'row', justifyContent: 'flex-end', paddingHorizontal: 12 },
  middle: { alignItems: 'center' },
  frame: { width: '78%', maxWidth: 420, height: 170, borderWidth: 3, borderColor: '#F6EEE3', borderRadius: radius.lg },
  note: { marginHorizontal: 20, padding: 18, gap: 4, borderRadius: radius.md, maxWidth: 480, alignSelf: 'center' },
  center: { textAlign: 'center' },
})
