import { router } from 'expo-router'
import { X } from 'lucide-react-native'
import { useState } from 'react'
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Button } from '@/components/Button'
import { ArtHero, Field } from '@/components/clubs'
import { IconButton } from '@/components/IconButton'
import { inviteCode } from '@/data/clubs'
import { useI18n } from '@/i18n'
import { READABLE_WIDTH, useWindowLayout } from '@/theme/layout'
import { useTheme } from '@/theme/useTheme'

// "Tenho um convite": para quem recebeu o código por mensagem e não tocou no link.
export default function JoinScreen() {
  const { t } = useI18n()
  const { c } = useTheme()
  const { gutter } = useWindowLayout()
  const [text, setText] = useState('')
  const [error, setError] = useState(false)

  const go = () => {
    const code = inviteCode(text)
    if (!code) return setError(true)
    router.replace({ pathname: '/clubs/invite/[code]', params: { code } })
  }

  return (
    <SafeAreaView edges={['top', 'left', 'right', 'bottom']} style={[styles.root, { backgroundColor: c.paper }]}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.root}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.content, { paddingHorizontal: gutter, maxWidth: READABLE_WIDTH }]}>
          <View style={styles.top}>
            <IconButton accessibilityLabel={t('common.close')} icon={<X size={24} color={c.textPrimary} />} onPress={() => router.back()} />
          </View>
          <ArtHero art="readerOpensInvite" title={t('clubs.join.title')} text={t('clubs.join.text')}>
            <Field
              label={t('clubs.join.code')}
              value={text}
              onChangeText={v => {
                setText(v)
                setError(false)
              }}
              autoCapitalize="none"
              autoCorrect={false}
              onSubmitEditing={go}
              returnKeyType="go"
              error={error ? t('clubs.join.error') : null}
            />
            <Button label={t('clubs.continue')} disabled={!text.trim()} onPress={go} />
          </ArtHero>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { flexGrow: 1, gap: 14, paddingBottom: 24, width: '100%', alignSelf: 'center' },
  top: { flexDirection: 'row', marginHorizontal: -8 },
})
