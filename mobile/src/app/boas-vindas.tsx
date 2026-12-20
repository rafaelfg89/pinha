import { router } from 'expo-router'
import { ScrollView, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Button } from '@/components/Button'
import { Logo, Mascot, PaperIcon } from '@/components/brand'
import { useI18n } from '@/i18n'
import { type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

// Figma M01 · Boas-vindas.
export default function BoasVindas() {
  const { t } = useI18n()
  const { c } = useTheme()
  const features = [
    { icon: 'leitor', title: t('welcome.f1.title'), sub: t('welcome.f1.sub') },
    { icon: 'dicionario', title: t('welcome.f2.title'), sub: t('welcome.f2.sub') },
    { icon: 'pinhao', title: t('welcome.f3.title'), sub: t('welcome.f3.sub') },
  ] as const
  return (
    <SafeAreaView style={[styles.root, { backgroundColor: c.bgCanvas }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <Mascot pose="acenando" size={170} style={styles.center} />
        <View style={styles.brand}>
          <Logo size={44} />
          <Text accessibilityRole="header" style={[type.largeTitle, { color: c.textPrimary }]}>
            Pinha Book
          </Text>
        </View>
        <Text style={[type.body, styles.centerText, { color: c.textSecondary }]}>{t('welcome.text')}</Text>
        <View style={styles.features}>
          {features.map(f => (
            <View key={f.icon} style={styles.feature} accessible accessibilityLabel={`${f.title}. ${f.sub}`}>
              <PaperIcon name={f.icon} size={30} />
              <View style={styles.featureText}>
                <Text style={[type.body, { color: c.textPrimary }]}>{f.title}</Text>
                <Text style={[type.subhead, { color: c.textSecondary }]}>{f.sub}</Text>
              </View>
            </View>
          ))}
        </View>
        <View style={styles.actions}>
          <Button label={t('welcome.start')} onPress={() => router.push('/privacidade')} />
          <Button label={t('welcome.signIn')} variant="secondary" onPress={() => router.push('/entrar')} />
          <Text style={[type.subhead, styles.centerText, { color: c.textSecondary }]}>{t('welcome.note')}</Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { padding: 24, gap: 16, flexGrow: 1 },
  center: { alignSelf: 'center' },
  centerText: { textAlign: 'center' },
  brand: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  features: { gap: 14, paddingVertical: 4 },
  feature: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  featureText: { flex: 1, gap: 2 },
  actions: { gap: 10, marginTop: 'auto' },
})
