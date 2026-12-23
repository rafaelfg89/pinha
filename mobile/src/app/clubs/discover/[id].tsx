import { router, useLocalSearchParams } from 'expo-router'
import { Globe, Lock } from 'lucide-react-native'
import { useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { Button } from '@/components/Button'
import { BookRow } from '@/components/clubSetup'
import { ClubBookCover } from '@/components/clubs'
import { SetupLabel, SetupScreen } from '@/components/SetupScreen'
import { useToast } from '@/components/Toast'
import { useRemote } from '@/components/useRemote'
import { ApiError } from '@/data/api'
import { clubErrorKey, joinClub, publicClub, type Membership } from '@/data/clubs'
import { useI18n } from '@/i18n'
import { type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

// Figma "Clubes de leitura" › K29 Clube encontrado (aberto) e K30 Pedido enviado.
// Clube aberto: entra na hora. Por convite ou com aprovação: vira pedido, e quem
// cuida do clube aprova. Antes de entrar, o perfil público, como no convite.
export default function FoundClubScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const { t } = useI18n()
  const { c } = useTheme()
  const toast = useToast()
  const club = useRemote(() => publicClub(id), id)
  const [joining, setJoining] = useState(false)
  const [status, setStatus] = useState<Membership | null>(null)
  const d = club.data
  const membership = status ?? d?.membership ?? null

  const join = async () => {
    setJoining(true)
    try {
      const r = await joinClub(id)
      if (r.membership === 'active') router.replace({ pathname: '/clubs/[id]', params: { id: r.clubId } })
      else setStatus(r.membership)
    } catch (e) {
      if (e instanceof ApiError && e.code === 'PROFILE_REQUIRED') {
        router.push({ pathname: '/clubs/profile', params: { next: `/clubs/discover/${id}` } })
      } else toast({ message: t(clubErrorKey(e)) })
    } finally {
      setJoining(false)
    }
  }

  const open = d?.joinPolicy === 'open'
  const AccessIcon = open ? Globe : Lock
  const footer =
    membership === 'active' ? (
      <Button label={t('clubs.discover.openClub')} onPress={() => router.replace({ pathname: '/clubs/[id]', params: { id } })} />
    ) : membership === 'pending' || membership === 'waitlisted' ? (
      <>
        <Button label={t(membership === 'pending' ? 'clubs.discover.requested' : 'clubs.discover.waitlisted')} variant="secondary" arrow={false} disabled />
        <Text style={[type.caption, { color: c.textSecondary }]}>{t(membership === 'pending' ? 'clubs.discover.requestedNote' : 'clubs.invite.waitlistText')}</Text>
      </>
    ) : (
      <>
        <Button label={joining ? t('common.loading') : t(open ? 'clubs.discover.join' : 'clubs.discover.ask')} arrow={false} disabled={joining} onPress={() => void join()} />
        <Text style={[type.caption, { color: c.textSecondary }]}>{t('clubs.discover.joinNote')}</Text>
      </>
    )

  return (
    <SetupScreen loading={club.loading && !d} error={!d ? club.error : null} footer={d ? footer : null}>
      {d ? (
        <>
          <View style={styles.head}>
            <ClubBookCover book={d.book} width={72} seed={d.id} />
            <View style={styles.flex}>
              <Text accessibilityRole="header" style={[type.title, { color: c.textPrimary }]}>
                {d.name}
              </Text>
              <Text style={[type.caption, { color: c.textSecondary }]}>
                {d.owner ? t('clubs.discover.peopleWith', { count: d.members, name: d.owner.displayName }) : t('clubs.people', { count: d.members })}
              </Text>
            </View>
          </View>
          {d.about ? <Text style={[type.body, { color: c.textSecondary }]}>{d.about}</Text> : null}
          <View style={styles.access}>
            <AccessIcon size={18} color={c.textPrimary} />
            <Text style={[type.callout, styles.flex, { color: c.textPrimary }]}>{t(open ? 'clubs.discover.openNote' : 'clubs.discover.approvalNote')}</Text>
          </View>
          {d.book ? (
            <>
              <SetupLabel>{t('clubs.books.now')}</SetupLabel>
              <BookRow book={d.book} seed={`${d.id}-now`} />
            </>
          ) : null}
          {d.upcoming.length ? (
            <>
              <SetupLabel>{t('clubs.books.next')}</SetupLabel>
              {d.upcoming.map((b, i) => (
                <BookRow key={`${b.title}-${i}`} book={b} seed={`${d.id}-${i}`} />
              ))}
            </>
          ) : null}
        </>
      ) : null}
    </SetupScreen>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  access: { flexDirection: 'row', alignItems: 'center', gap: 8 },
})
