import { router, useLocalSearchParams, type Href } from 'expo-router'
import { Check, X } from 'lucide-react-native'
import { useEffect, useState } from 'react'
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Button } from '@/components/Button'
import { Avatar, AvatarPicker, Field } from '@/components/clubs'
import { IconButton } from '@/components/IconButton'
import { useToast } from '@/components/Toast'
import { clubErrorKey, getProfile, saveProfile } from '@/data/clubs'
import { useI18n } from '@/i18n'
import { READABLE_WIDTH, useWindowLayout } from '@/theme/layout'
import { radius, type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

const RULES = ['spoilers', 'respect', 'links', 'report'] as const

// Figma "Clubes de leitura" › K14 Seu perfil nos clubes e K15 Combinados.
// Nos clubes a pessoa aparece só com o nome que escolher e um avatar
// ilustrado; o e-mail e a foto da conta nunca aparecem. `next` é para onde
// seguir depois (criar clube, aceitar convite).
const SAFE_NEXT = /^\/clubs\/invite\/[A-Za-z0-9_-]{10,20}$/

export default function ClubProfileScreen() {
  const { next } = useLocalSearchParams<{ next?: string }>()
  const { t } = useI18n()
  const { c } = useTheme()
  const { gutter } = useWindowLayout()
  const toast = useToast()
  const [step, setStep] = useState<'profile' | 'rules'>('profile')
  const [name, setName] = useState('')
  const [avatar, setAvatar] = useState(1)
  const [existing, setExisting] = useState(false)
  const [adult, setAdult] = useState(false)
  const [nameError, setNameError] = useState(false)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    getProfile()
      .then(p => {
        if (!p) return
        setName(p.displayName)
        setAvatar(p.avatar)
        setExisting(true)
      })
      .catch(() => undefined)
  }, [])

  const toRules = () => {
    const clean = name.trim()
    if (clean.length < 2 || clean.length > 30) return setNameError(true)
    setName(clean)
    setStep('rules')
  }

  const save = async () => {
    setSaving(true)
    try {
      await saveProfile(name, avatar)
      // Só volta para um convite do próprio app: `next` vem do link e poderia apontar para um site.
      if (next && SAFE_NEXT.test(next)) router.replace(next as Href)
      else router.back()
    } catch (e) {
      toast({ message: t(clubErrorKey(e)) })
    } finally {
      setSaving(false)
    }
  }

  return (
    <SafeAreaView edges={['top', 'left', 'right', 'bottom']} style={[styles.root, { backgroundColor: c.paper }]}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.root}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.content, { paddingHorizontal: gutter, maxWidth: READABLE_WIDTH }]}>
          <View style={styles.top}>
            <IconButton accessibilityLabel={t('common.close')} icon={<X size={24} color={c.textPrimary} />} onPress={() => router.back()} />
          </View>
          {step === 'profile' ? (
            <>
              <Text accessibilityRole="header" style={[type.largeTitle, { color: c.textPrimary }]}>
                {t('clubs.profile.title')}
              </Text>
              <Text style={[type.body, { color: c.textSecondary }]}>{t('clubs.profile.text')}</Text>
              <View style={styles.preview}>
                <Avatar n={avatar} size={88} ring={c.ember} />
              </View>
              <Field
                label={t('clubs.profile.name')}
                value={name}
                onChangeText={v => {
                  setName(v)
                  setNameError(false)
                }}
                maxLength={30}
                autoCapitalize="words"
                placeholder={t('clubs.profile.namePlaceholder')}
                error={nameError ? t('clubs.profile.nameError') : null}
              />
              <Text style={[type.callout, { color: c.textPrimary }]}>{t('clubs.profile.avatar')}</Text>
              <AvatarPicker value={avatar} onChange={setAvatar} label={n => t('clubs.profile.avatarN', { n })} />
              <View style={styles.flex} />
              <Button label={t('clubs.continue')} onPress={toRules} />
            </>
          ) : (
            <>
              <Text accessibilityRole="header" style={[type.largeTitle, { color: c.textPrimary }]}>
                {t('clubs.rules.title')}
              </Text>
              {RULES.map((r, i) => (
                <View key={r} style={[styles.rule, { backgroundColor: c.card }]}>
                  <Text style={[type.hand, styles.ruleN, { color: c.emberText }]}>{i + 1}</Text>
                  <View style={styles.flex}>
                    <Text style={[type.headline, { color: c.textPrimary }]}>{t(`clubs.rules.${r}.title`)}</Text>
                    <Text style={[type.caption, { color: c.textSecondary }]}>{t(`clubs.rules.${r}.text`)}</Text>
                  </View>
                </View>
              ))}
              {!existing ? (
                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: adult }}
                  onPress={() => setAdult(v => !v)}
                  style={styles.check}
                >
                  <View style={[styles.box, { borderColor: adult ? c.ink : c.lineStrong, backgroundColor: adult ? c.ink : c.card }]}>
                    {adult ? <Check size={16} color={c.onInk} /> : null}
                  </View>
                  <Text style={[type.body, styles.flex, { color: c.textPrimary }]}>{t('clubs.rules.adult')}</Text>
                </Pressable>
              ) : null}
              <View style={styles.flex} />
              <Button label={saving ? t('common.loading') : t('clubs.rules.accept')} disabled={saving || (!existing && !adult)} onPress={() => void save()} />
              <Button label={t('common.back')} variant="ghost" arrow={false} onPress={() => setStep('profile')} />
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  content: { flexGrow: 1, gap: 14, paddingBottom: 24, width: '100%', alignSelf: 'center' },
  top: { flexDirection: 'row', marginHorizontal: -8 },
  preview: { alignItems: 'center', paddingVertical: 6 },
  rule: { flexDirection: 'row', gap: 14, padding: 16, borderRadius: 14, alignItems: 'flex-start' },
  ruleN: { width: 22, textAlign: 'center' },
  check: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
  box: { width: 26, height: 26, borderRadius: radius.sm, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
})
