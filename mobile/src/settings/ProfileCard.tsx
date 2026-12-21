import { router } from 'expo-router'
import { UserRound } from 'lucide-react-native'
import { StyleSheet, Text, View } from 'react-native'
import { Button } from '@/components/Button'
import { Card } from '@/components/ui'
import { useAccount } from '@/data/account'
import { settings, useSetting } from '@/data/settings'
import { intlLocale, useI18n } from '@/i18n'
import { radius, type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

/** Retrato da pessoa: a inicial do nome em papel sálvia. O nome sempre aparece ao lado, em texto. */
function Avatar({ name }: { name: string }) {
  const { c } = useTheme()
  const initial = [...name.trim()][0]?.toUpperCase()
  return (
    <View style={[styles.avatar, { backgroundColor: c.sage }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {initial ? (
        <Text allowFontScaling={false} style={[type.largeTitle, { color: c.textPrimary }]}>
          {initial}
        </Text>
      ) : (
        <UserRound size={30} color={c.textPrimary} strokeWidth={2} />
      )}
    </View>
  )
}

/** O topo dos Ajustes: quem é a pessoa, o e-mail e o plano; sem conta, o convite para entrar. */
export function ProfileCard() {
  const { t, locale } = useI18n()
  const { c } = useTheme()
  const { account } = useAccount()
  const name = useSetting(settings.name)
  const since = account && new Date(account.createdAt).toLocaleDateString(intlLocale(locale), { month: 'long', year: 'numeric' })
  return (
    <Card>
      <View style={styles.row} accessible>
        <Avatar name={name || account?.email || ''} />
        <View style={styles.text}>
          <Text style={[type.title, { color: c.textPrimary }]}>{name || account?.email?.split('@')[0] || t('account.guest')}</Text>
          <Text style={[type.subhead, { color: c.textSecondary }]}>{account ? (account.email ?? t('account.hiddenEmail')) : t('account.guest.desc')}</Text>
          {since ? <Text style={[type.caption, { color: c.textSecondary }]}>{t('account.since', { date: since })}</Text> : null}
          {account ? (
            <View style={[styles.plan, { backgroundColor: c.paper2 }]}>
              <Text style={[type.callout, { color: c.textPrimary }]}>{t(`account.plan.${account.plan}`)}</Text>
            </View>
          ) : null}
        </View>
      </View>
      {account ? null : <Button label={t('account.signIn')} onPress={() => router.push('/sign-in')} />}
    </Card>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  avatar: { width: 64, height: 64, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, gap: 2 },
  plan: { alignSelf: 'flex-start', borderRadius: radius.full, paddingHorizontal: 12, paddingVertical: 4, marginTop: 6 },
})
