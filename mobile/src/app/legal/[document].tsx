import { router, useLocalSearchParams } from 'expo-router'
import { X } from 'lucide-react-native'
import type { ReactNode } from 'react'
import { Linking, ScrollView, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { IconButton } from '@/components/IconButton'
import { useI18n } from '@/i18n'
import { LEGAL_DOCUMENTS } from '@/legal/documents'
import { READABLE_WIDTH, useWindowLayout } from '@/theme/layout'
import { type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

// Termos de uso e Política de privacidade dentro do app, no idioma escolhido.
// O texto vem de TERMOS.md e PRIVACIDADE.md (scripts/build-legal.mjs).
export default function LegalScreen() {
  const { t, locale } = useI18n()
  const { c } = useTheme()
  const { gutter } = useWindowLayout()
  const { document } = useLocalSearchParams<{ document: string }>()
  const id = document === 'policy' ? 'policy' : 'terms'
  return (
    <SafeAreaView style={[styles.root, { backgroundColor: c.paper }]}>
      <View style={[styles.bar, { paddingLeft: gutter }]}>
        <Text accessibilityRole="header" style={[type.title, styles.flex, { color: c.textPrimary }]}>
          {t(`legal.${id}`)}
        </Text>
        <IconButton accessibilityLabel={t('common.close')} variant="tonal" icon={<X size={22} color={c.textPrimary} />} onPress={() => router.back()} />
      </View>
      <ScrollView contentContainerStyle={[styles.content, { paddingHorizontal: gutter }]}>
        {LEGAL_DOCUMENTS[id][locale].split(/\n{2,}/).map((block, i) => (
          <Block key={i} text={block} />
        ))}
      </ScrollView>
    </SafeAreaView>
  )
}

/** Só o markdown que os dois documentos usam: títulos, parágrafos, listas, negrito e links. */
function Block({ text }: { text: string }) {
  const { c } = useTheme()
  if (text.startsWith('# ')) return null // o título já está na barra
  if (text.startsWith('## ')) {
    return (
      <Text accessibilityRole="header" style={[type.headline, styles.heading, { color: c.textPrimary }]}>
        {text.slice(3)}
      </Text>
    )
  }
  if (text.startsWith('_')) return <Text style={[type.caption, { color: c.textSecondary }]}>{text.replace(/^_|_$/g, '')}</Text>
  if (text.startsWith('- ')) {
    return (
      <View style={styles.list}>
        {text.split('\n').map((line, i) => (
          <View key={i} style={styles.item}>
            <Text style={[type.body, { color: c.emberText }]} importantForAccessibility="no" accessibilityElementsHidden>
              •
            </Text>
            <Inline text={line.slice(2)} />
          </View>
        ))}
      </View>
    )
  }
  return <Inline text={text} />
}

const INLINE = /\*\*(.+?)\*\*|\[(.+?)\]\(((?:https:\/\/|mailto:)[^)]+)\)|<(https:\/\/[^>]+)>/g

function Inline({ text }: { text: string }) {
  const { c } = useTheme()
  const parts: ReactNode[] = []
  let last = 0
  for (const m of text.matchAll(INLINE)) {
    if (m.index > last) parts.push(text.slice(last, m.index))
    const url = m[3] ?? m[4]
    parts.push(
      m[1] ? (
        <Text key={m.index} style={styles.bold}>
          {m[1]}
        </Text>
      ) : (
        <Text key={m.index} accessibilityRole="link" onPress={() => void Linking.openURL(url)} style={[styles.link, { color: c.emberText }]}>
          {m[2] ?? url}
        </Text>
      ),
    )
    last = m.index + m[0].length
  }
  if (last < text.length) parts.push(text.slice(last))
  return <Text style={[type.body, styles.inline, { color: c.textPrimary }]}>{parts}</Text>
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  bar: { flexDirection: 'row', alignItems: 'center', paddingRight: 8, minHeight: 56, gap: 8, width: '100%', maxWidth: READABLE_WIDTH, alignSelf: 'center' },
  content: { gap: 12, paddingBottom: 40, width: '100%', maxWidth: READABLE_WIDTH, alignSelf: 'center' },
  heading: { marginTop: 12 },
  list: { gap: 8 },
  item: { flexDirection: 'row', gap: 10 },
  inline: { flexShrink: 1 },
  bold: { fontFamily: 'Shantell-Bold' },
  link: { textDecorationLine: 'underline' },
})
