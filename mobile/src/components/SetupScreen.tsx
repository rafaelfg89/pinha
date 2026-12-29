import { router } from 'expo-router'
import { ChevronLeft } from 'lucide-react-native'
import type { ReactNode } from 'react'
import { ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Button } from '@/components/Button'
import { IconButton } from '@/components/IconButton'
import { StateView } from '@/components/StateView'
import { clubErrorKey } from '@/data/clubs'
import { useI18n } from '@/i18n'
import { READABLE_WIDTH, useWindowLayout } from '@/theme/layout'
import { type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

/**
 * A moldura das telas de quem cuida do clube e da busca (Figma › K25 a K30):
 * voltar, título grande, conteúdo que rola e o rodapé com a ação principal.
 * Enquanto carrega, o indicador; sem dado e com erro, o motivo e o voltar.
 */
export function SetupScreen({ title, loading, error, footer, children }: { title?: string; loading?: boolean; error?: unknown; footer?: ReactNode; children?: ReactNode }) {
  const { t } = useI18n()
  const { c } = useTheme()
  const { gutter } = useWindowLayout()
  if (loading) return <ActivityIndicator color={c.textSecondary} style={styles.loading} />
  if (error) {
    return (
      <StateView art="personLantern" title={t(clubErrorKey(error))}>
        <Button label={t('common.back')} onPress={() => router.back()} />
      </StateView>
    )
  }
  return (
    <SafeAreaView edges={['top', 'left', 'right', 'bottom']} style={[styles.root, { backgroundColor: c.paper }]}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.root}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.content, { paddingHorizontal: gutter, maxWidth: READABLE_WIDTH }]}>
          <View style={styles.top}>
            <IconButton accessibilityLabel={t('common.back')} icon={<ChevronLeft size={26} color={c.textPrimary} />} onPress={() => router.back()} />
          </View>
          {title ? (
            <Text accessibilityRole="header" style={[type.largeTitle, { color: c.textPrimary }]}>
              {title}
            </Text>
          ) : null}
          {children}
          {footer ? (
            <>
              <View style={styles.flex} />
              {footer}
            </>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}

/** Rótulo de seção dentro dessas telas ("Lendo agora", "Próximos"). */
export function SetupLabel({ children }: { children: string }) {
  const { c } = useTheme()
  return (
    <Text accessibilityRole="header" style={[type.callout, { color: c.textPrimary }]}>
      {children}
    </Text>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  loading: { marginTop: 120 },
  content: { flexGrow: 1, gap: 14, paddingBottom: 32, width: '100%', alignSelf: 'center' },
  top: { flexDirection: 'row', marginHorizontal: -8 },
})
