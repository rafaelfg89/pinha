import { router, useLocalSearchParams } from 'expo-router'
import { ChevronLeft } from 'lucide-react-native'
import { ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { IconButton } from '@/components/IconButton'
import { WordDetail } from '@/components/WordDetail'
import { useI18n } from '@/i18n'
import { READABLE_WIDTH, useWindowLayout } from '@/theme/layout'
import { useTheme } from '@/theme/useTheme'

// Figma M15 · Palavra salva — detalhe (no celular; no tablet ela fica ao lado da lista).
export default function WordScreen() {
  const { term } = useLocalSearchParams<{ term: string }>()
  const { t } = useI18n()
  const { c } = useTheme()
  const { gutter } = useWindowLayout()
  return (
    <SafeAreaView style={[styles.root, { backgroundColor: c.paper }]}>
      <View style={styles.bar}>
        <IconButton accessibilityLabel={t('common.back')} icon={<ChevronLeft size={24} color={c.textPrimary} />} onPress={() => router.back()} />
      </View>
      <ScrollView contentContainerStyle={[styles.content, { paddingHorizontal: gutter }]}>
        {term ? <WordDetail term={term} onRemoved={() => router.back()} /> : null}
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  bar: { flexDirection: 'row', paddingHorizontal: 4 },
  content: { paddingBottom: 40, width: '100%', maxWidth: READABLE_WIDTH, alignSelf: 'center' },
})
