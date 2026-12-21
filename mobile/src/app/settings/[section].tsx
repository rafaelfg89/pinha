import { Redirect, router, useLocalSearchParams } from 'expo-router'
import { ChevronLeft } from 'lucide-react-native'
import { ScrollView, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { IconButton } from '@/components/IconButton'
import { useI18n } from '@/i18n'
import { SECTIONS } from '@/settings/sections'
import { READABLE_WIDTH, useWindowLayout } from '@/theme/layout'
import { type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

/** Uma categoria dos Ajustes, no celular. */
export default function SettingsSectionScreen() {
  const { t } = useI18n()
  const { c } = useTheme()
  const { gutter } = useWindowLayout()
  const { section } = useLocalSearchParams<{ section: string }>()
  const found = SECTIONS.find(s => s.id === section)
  if (!found) return <Redirect href="/settings" />
  const { Content } = found
  return (
    <SafeAreaView style={[styles.root, { backgroundColor: c.paper }]}>
      <View style={[styles.bar, { paddingHorizontal: gutter - 8 }]}>
        <IconButton accessibilityLabel={t('common.back')} icon={<ChevronLeft size={26} color={c.textPrimary} />} onPress={() => router.back()} />
      </View>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.content, { paddingHorizontal: gutter }]}>
        <Text accessibilityRole="header" style={[type.largeTitle, { color: c.textPrimary }]}>
          {t(`settings.section.${found.id}`)}
        </Text>
        <Content />
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  bar: { flexDirection: 'row', alignItems: 'center' },
  content: { gap: 24, paddingBottom: 48, width: '100%', maxWidth: READABLE_WIDTH, alignSelf: 'center' },
})
