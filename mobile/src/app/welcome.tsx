import { router } from 'expo-router'
import { Image, ScrollView, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { ART } from '@/brand/assets'
import { Button } from '@/components/Button'
import { useI18n } from '@/i18n'
import { READABLE_WIDTH, useWindowLayout } from '@/theme/layout'
import { radius, type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

// Figma "Mobile v2 · Telas" › V01 Boas-vindas. Ilustração, título em Fraunces
// Black, acento manuscrito em ember com o traço embaixo e um único botão.
// Em janela larga, a ilustração vai para a esquerda e o texto para a direita.
export default function WelcomeScreen() {
  const { t } = useI18n()
  const { c } = useTheme()
  const { twoPane, gutter, width } = useWindowLayout()
  // Tamanho explícito: dentro da rolagem a imagem não respeita largura em %.
  const artW = twoPane ? Math.min(520, (width - gutter * 2) / 2 - 40) : Math.min(560, width - (gutter + 8) * 2)
  const art = (
    <Image source={ART.readerAmongBooks} style={[styles.art, { width: artW, height: artW / 1.04, backgroundColor: c.paper2 }]} resizeMode="cover" accessible={false} />
  )
  const text = (
    <View style={styles.text}>
      <Text accessibilityRole="header" style={[type.display, styles.title, { color: c.textPrimary }]}>
        {t('welcome.title')}
      </Text>
      <Text style={[type.hand, { color: c.ember }]}>{t('welcome.hand')}</Text>
      <View style={[styles.stroke, { backgroundColor: c.ember }]} />
      <Text style={[type.body, { color: c.textSecondary }]}>{t('welcome.text')}</Text>
    </View>
  )
  return (
    <SafeAreaView style={[styles.root, { backgroundColor: c.paper }]}>
      <ScrollView contentContainerStyle={[styles.content, { paddingHorizontal: gutter + 8 }]}>
        {twoPane ? (
          <View style={styles.row}>
            <View style={styles.half}>{art}</View>
            <View style={[styles.half, styles.rowText]}>
              {text}
              <Button label={t('welcome.start')} onPress={() => router.push('/goal')} />
            </View>
          </View>
        ) : (
          <>
            {art}
            {text}
            <View style={styles.actions}>
              <Button label={t('welcome.start')} onPress={() => router.push('/goal')} />
            </View>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { paddingVertical: 24, gap: 20, flexGrow: 1, width: '100%', maxWidth: READABLE_WIDTH * 1.6, alignSelf: 'center' },
  art: { borderRadius: radius.sm, alignSelf: 'center' },
  text: { gap: 10 },
  title: { fontSize: 40, lineHeight: 44 },
  stroke: { width: 210, height: 2.5, borderRadius: 2, marginTop: -2, marginBottom: 6 },
  actions: { marginTop: 'auto', paddingTop: 12 },
  row: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 40 },
  half: { flex: 1 },
  rowText: { gap: 28 },
})
