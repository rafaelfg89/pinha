import { router } from 'expo-router'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useI18n } from '@/i18n'
import type { LegalDocument } from '@/legal/documents'
import { minTouch, type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

const DOCUMENTS: LegalDocument[] = ['terms', 'policy']

/** Termos de uso e Política de privacidade, cada um com alvo de 48. */
export function LegalLinks() {
  const { t } = useI18n()
  const { c } = useTheme()
  return (
    <View style={styles.row}>
      {DOCUMENTS.map(document => (
        <Pressable
          key={document}
          accessibilityRole="link"
          onPress={() => router.push({ pathname: '/legal/[document]', params: { document } })}
          style={({ pressed }) => [styles.link, { opacity: pressed ? 0.7 : 1 }]}
        >
          <Text style={[type.button, styles.label, { color: c.emberText }]}>{t(`legal.${document}`)}</Text>
        </Pressable>
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 24 },
  link: { minHeight: minTouch, justifyContent: 'center' },
  label: { textDecorationLine: 'underline' },
})
