import { router } from 'expo-router'
import { Image, StyleSheet, Text, View } from 'react-native'
import { ART } from '@/brand/assets'
import { Button } from '@/components/Button'
import { useI18n } from '@/i18n'
import { useWindowLayout } from '@/theme/layout'
import { radius, type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

/** Estante vazia (Figma V04): uma arte e o convite para o primeiro livro. Cada tela usa a sua arte. */
export function EmptyShelf({ art }: { art: keyof typeof ART }) {
  const { t } = useI18n()
  const { c } = useTheme()
  const { width, gutter, rail } = useWindowLayout()
  // Tamanho explícito (largura em % não vale para imagem dentro da rolagem).
  const artW = Math.min(520, width - gutter * 2 - (rail ? 110 : 0))
  return (
    <View style={styles.empty}>
      <Image source={ART[art]} style={[styles.art, { width: artW, height: artW / 1.05, backgroundColor: c.paper2 }]} resizeMode="cover" accessible={false} />
      <Text accessibilityRole="header" style={[type.title, styles.center, { color: c.textPrimary }]}>
        {t('library.empty.title')}
      </Text>
      <Text style={[type.body, styles.center, { color: c.textSecondary }]}>{t('library.empty.text')}</Text>
      <Button label={t('library.empty.add')} onPress={() => router.push('/add')} style={styles.button} />
    </View>
  )
}

const styles = StyleSheet.create({
  empty: { gap: 14, alignItems: 'center', paddingTop: 8, width: '100%', maxWidth: 520, alignSelf: 'center' },
  art: { borderRadius: radius.sm },
  center: { textAlign: 'center' },
  button: { alignSelf: 'stretch', marginTop: 8 },
})
