import { router, useLocalSearchParams } from 'expo-router'
import { X } from 'lucide-react-native'
import { useEffect, useState } from 'react'
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Button } from '@/components/Button'
import { ArtHero, Avatar, ClubBookCover } from '@/components/clubs'
import { IconButton } from '@/components/IconButton'
import { useToast } from '@/components/Toast'
import { useAccount } from '@/data/account'
import { ApiError } from '@/data/api'
import { acceptInvite, clubErrorKey, previewInvite, type InvitePreview } from '@/data/clubs'
import { useI18n } from '@/i18n'
import { READABLE_WIDTH, useWindowLayout } from '@/theme/layout'
import { type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

// Figma "Clubes de leitura" › K06 Convite. Abre pelo link
// (pinhabook://clubs/invite/CÓDIGO) ou pelo código digitado em "Tenho um convite".
export default function InviteScreen() {
  const { code } = useLocalSearchParams<{ code: string }>()
  const { t } = useI18n()
  const { c } = useTheme()
  const { gutter } = useWindowLayout()
  const toast = useToast()
  const { account } = useAccount()
  const [preview, setPreview] = useState<InvitePreview | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [joining, setJoining] = useState(false)
  const [waiting, setWaiting] = useState<'pending' | 'waitlisted' | null>(null)

  useEffect(() => {
    if (!account) return
    previewInvite(code).then(setPreview, setError)
  }, [code, account])

  const join = async () => {
    setJoining(true)
    try {
      const r = await acceptInvite(code)
      if (r.membership === 'active' || r.membership === 'removed') router.replace({ pathname: '/clubs/[id]', params: { id: r.clubId } })
      else setWaiting(r.membership)
    } catch (e) {
      if (e instanceof ApiError && e.code === 'PROFILE_REQUIRED') {
        router.push({ pathname: '/clubs/profile', params: { next: `/clubs/invite/${code}` } })
      } else toast({ message: t(clubErrorKey(e)) })
    } finally {
      setJoining(false)
    }
  }

  const close = () => (router.canGoBack() ? router.back() : router.replace('/clubs'))

  return (
    <SafeAreaView edges={['top', 'left', 'right', 'bottom']} style={[styles.root, { backgroundColor: c.paper }]}>
      <ScrollView contentContainerStyle={[styles.content, { paddingHorizontal: gutter, maxWidth: READABLE_WIDTH }]}>
        <View style={styles.top}>
          <IconButton accessibilityLabel={t('common.close')} icon={<X size={24} color={c.textPrimary} />} onPress={close} />
        </View>
        {!account ? (
          <ArtHero art="readerOpensInvite" title={t('clubs.invite.title')} text={t('clubs.invite.signIn')}>
            <Button label={t('clubs.signedOut.cta')} onPress={() => router.push('/sign-in')} />
          </ArtHero>
        ) : waiting ? (
          <ArtHero art="readerOpensInvite" title={t(waiting === 'pending' ? 'clubs.invite.pendingTitle' : 'clubs.invite.waitlistTitle')} text={t(waiting === 'pending' ? 'clubs.invite.pendingText' : 'clubs.invite.waitlistText')}>
            <Button label={t('clubs.invite.toClubs')} arrow={false} onPress={() => router.replace('/clubs')} />
          </ArtHero>
        ) : error ? (
          <ArtHero art="readerOpensInvite" title={t(clubErrorKey(error))}>
            <Button label={t('clubs.invite.toClubs')} variant="secondary" arrow={false} onPress={() => router.replace('/clubs')} />
          </ArtHero>
        ) : !preview ? (
          <ActivityIndicator color={c.textSecondary} style={styles.loading} />
        ) : (
          <ArtHero art="readerOpensInvite" title={preview.name} text={preview.owner ? t('clubs.invite.from', { name: preview.owner.displayName }) : undefined}>
            {preview.about ? <Text style={[type.body, { color: c.textPrimary }]}>{preview.about}</Text> : null}
            {preview.book ? (
              <View style={[styles.book, { backgroundColor: c.card }]}>
                <ClubBookCover book={preview.book} width={56} seed={preview.name} />
                <View style={styles.flex}>
                  <Text style={[type.handSmall, { color: c.emberText }]}>{t('clubs.book.now')}</Text>
                  <Text style={[type.headline, { color: c.textPrimary }]}>{preview.book.title}</Text>
                  {preview.book.author ? <Text style={[type.caption, { color: c.textSecondary }]}>{preview.book.author}</Text> : null}
                </View>
              </View>
            ) : null}
            <View style={styles.meta}>
              {preview.owner ? <Avatar n={preview.owner.avatar} size={32} /> : null}
              <Text style={[type.caption, { color: c.textSecondary }]}>
                {t('clubs.people', { count: preview.members })}
                {preview.joinPolicy === 'approval' ? ` · ${t('clubs.invite.approval')}` : ''}
              </Text>
            </View>
            <Button label={joining ? t('common.loading') : t('clubs.invite.join')} disabled={joining} onPress={() => void join()} />
            <Button label={t('common.notNow')} variant="ghost" arrow={false} onPress={close} />
          </ArtHero>
        )}
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  content: { flexGrow: 1, gap: 14, paddingBottom: 24, width: '100%', alignSelf: 'center' },
  top: { flexDirection: 'row', marginHorizontal: -8 },
  loading: { marginTop: 120 },
  book: { flexDirection: 'row', gap: 12, padding: 12, borderRadius: 14, alignItems: 'center' },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 8 },
})
