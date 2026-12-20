import { router } from 'expo-router'
import { X } from 'lucide-react-native'
import { StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Button } from '@/components/Button'
import { IconButton } from '@/components/IconButton'
import { StateView } from '@/components/StateView'
import { useI18n } from '@/i18n'
import { useTheme } from '@/theme/useTheme'

// Login ainda não existe (Pinha Nuvem é a próxima fase): tela honesta de "em breve".
export default function Entrar() {
  const { t } = useI18n()
  const { c } = useTheme()
  return (
    <SafeAreaView style={[styles.root, { backgroundColor: c.bgCanvas }]}>
      <View style={styles.bar}>
        <IconButton accessibilityLabel={t('common.close')} variant="tonal" icon={<X size={22} color={c.textPrimary} />} onPress={() => router.back()} />
      </View>
      <View style={styles.body}>
        <StateView pose="lanterna" title={t('signin.title')} text={t('signin.text')}>
          <Button label={t('common.back')} variant="secondary" onPress={() => router.back()} />
        </StateView>
      </View>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  bar: { flexDirection: 'row', justifyContent: 'flex-end', paddingHorizontal: 8 },
  body: { flex: 1, justifyContent: 'center', paddingHorizontal: 16 },
})
