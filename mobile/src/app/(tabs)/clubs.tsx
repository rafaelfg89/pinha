import { router } from 'expo-router'
import { Plus } from 'lucide-react-native'
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native'
import { Button } from '@/components/Button'
import { ArtHero, ClubCard } from '@/components/clubs'
import { IconButton } from '@/components/IconButton'
import { Screen } from '@/components/Screen'
import { useRemote } from '@/components/useRemote'
import { useAccount } from '@/data/account'
import { apiAvailable } from '@/data/api'
import { clubErrorKey, listClubs } from '@/data/clubs'
import { useI18n } from '@/i18n'
import { READABLE_WIDTH } from '@/theme/layout'
import { type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

// Figma "Clubes de leitura" › K01 Clubes e K02 Clubes sem clubes.
// Criar clube é da Pinha Cloud: o botão só aparece para quem assina, e no
// Android nada aqui leva a preço ou compra (pagamento só no site).
export default function ClubsScreen() {
  const { t } = useI18n()
  const { c } = useTheme()
  const { account } = useAccount()
  const signedIn = !!account && apiAvailable()
  const canCreate = signedIn && account?.cloud.mode === 'full'
  const { data, error, loading, reload } = useRemote(() => (signedIn ? listClubs() : Promise.resolve([])), signedIn ? account!.id : 'out')

  const create = canCreate ? (
    <IconButton accessibilityLabel={t('clubs.create')} variant="tonal" background={c.ink} icon={<Plus size={24} color={c.onInk} />} onPress={() => router.push('/clubs/new')} />
  ) : null

  if (!signedIn) {
    return (
      <Screen title={t('clubs.title')} maxWidth={READABLE_WIDTH}>
        <ArtHero art="readersOnBench" title={t('clubs.empty.title')} text={t('clubs.signedOut.text')}>
          <Button label={t('clubs.signedOut.cta')} onPress={() => router.push('/sign-in')} />
        </ArtHero>
      </Screen>
    )
  }

  const clubs = data ?? []
  const note = clubs.length ? t('clubs.count', { count: clubs.length }) : undefined
  return (
    <Screen title={t('clubs.title')} note={note} actions={create} maxWidth={READABLE_WIDTH}>
      {loading && !data ? <ActivityIndicator color={c.textSecondary} style={styles.loading} /> : null}
      {error && !data ? (
        <View style={styles.error}>
          <Text style={[type.body, { color: c.textSecondary }]}>{t(clubErrorKey(error))}</Text>
          <Button label={t('clubs.retry')} variant="secondary" onPress={() => void reload()} />
        </View>
      ) : null}
      {data && clubs.length === 0 ? (
        <ArtHero art="readersOnBench" title={t('clubs.empty.title')} text={t('clubs.empty.text')}>
          {canCreate ? <Button label={t('clubs.createFirst')} onPress={() => router.push('/clubs/new')} /> : null}
          <Button label={t('clubs.haveInvite')} variant={canCreate ? 'secondary' : 'primary'} arrow={false} onPress={() => router.push('/clubs/join')} />
        </ArtHero>
      ) : null}
      {clubs.length ? (
        <>
          {clubs.map(club => (
            <ClubCard key={club.id} club={club} onPress={() => router.push({ pathname: '/clubs/[id]', params: { id: club.id } })} />
          ))}
          <Button label={t('clubs.haveInvite')} variant="ghost" arrow={false} onPress={() => router.push('/clubs/join')} />
        </>
      ) : null}
    </Screen>
  )
}

const styles = StyleSheet.create({
  loading: { marginTop: 40 },
  error: { gap: 12, marginTop: 24 },
})
