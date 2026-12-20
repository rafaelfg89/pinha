import { router } from 'expo-router'
import { StyleSheet, Text, View } from 'react-native'
import { Button } from '@/components/Button'
import { Screen } from '@/components/Screen'
import { StateView } from '@/components/StateView'
import { Card } from '@/components/ui'
import { getDb } from '@/data/db'
import { useLive } from '@/data/live'
import { useI18n } from '@/i18n'
import { type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

interface Word {
  id: string
  term: string
  ipa: string | null
  translation: string | null
}

// Figma M14 · Salvos (e M27 · Salvos vazio). As palavras chegam com o leitor.
export default function Salvos() {
  const { t } = useI18n()
  const { c } = useTheme()
  const words = useLive('vocab', () => getDb().getAllSync<Word>('SELECT id, term, ipa, translation FROM vocabulary ORDER BY created_at DESC'))
  return (
    <Screen title={t('tab.saved')}>
      {words.length ? (
        words.map(w => (
          <Card key={w.id}>
            <View style={styles.row}>
              <Text style={[type.title, { color: c.textPrimary }]}>{w.term}</Text>
              {w.ipa ? <Text style={[type.subhead, styles.ipa, { color: c.textSecondary }]}>{w.ipa}</Text> : null}
            </View>
            {w.translation ? <Text style={[type.subhead, { color: c.textPrimary }]}>{w.translation}</Text> : null}
          </Card>
        ))
      ) : (
        <StateView pose="pinhao" title={t('saved.empty.title')} text={t('saved.empty.text')}>
          <Button label={t('saved.empty.open')} onPress={() => router.push('/biblioteca')} />
        </StateView>
      )}
    </Screen>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  ipa: { fontFamily: 'Literata-Italic' },
})
