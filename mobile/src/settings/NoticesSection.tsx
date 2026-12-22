import { router, useFocusEffect } from 'expo-router'
import { BellRing } from 'lucide-react-native'
import { useCallback, useState } from 'react'
import { Linking, StyleSheet, Text, View } from 'react-native'
import { Button } from '@/components/Button'
import { Avatar } from '@/components/clubs'
import { useToast } from '@/components/Toast'
import { ListRow, RowGroup } from '@/components/ui'
import { useAccount } from '@/data/account'
import { askNotices, getNoticePreferences, noticesAllowed, setNoticePreferences, shouldAskNotices, type NoticePreferences } from '@/data/clubNotices'
import { clubErrorKey, listBlocks, unblockPerson, type Profile } from '@/data/clubs'
import { useI18n } from '@/i18n'
import { type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'
import { Group, SwitchRow } from './parts'

const KINDS: (keyof NoticePreferences)[] = ['meetings', 'roomOpen', 'messages', 'invites']

// Figma "Clubes de leitura" › K18 Avisos. Cada tipo de aviso liga e desliga
// sozinho, e vale em todos os aparelhos da conta. Os bloqueios moram aqui também.
export function NoticesSection() {
  const { t, locale } = useI18n()
  const { c } = useTheme()
  const toast = useToast()
  const { account } = useAccount()
  const [prefs, setPrefs] = useState<NoticePreferences | null>(null)
  const [allowed, setAllowed] = useState(true)
  const [canAsk, setCanAsk] = useState(false)
  const [blocks, setBlocks] = useState<Profile[]>([])

  const load = useCallback(() => {
    void noticesAllowed().then(setAllowed)
    void shouldAskNotices().then(setCanAsk)
    if (!account) return
    getNoticePreferences().then(p => p && setPrefs(p), () => undefined)
    listBlocks().then(setBlocks, () => undefined)
  }, [account])
  useFocusEffect(load)

  const change = async (k: keyof NoticePreferences, v: boolean) => {
    if (!prefs) return
    setPrefs({ ...prefs, [k]: v })
    try {
      const saved = await setNoticePreferences({ [k]: v })
      if (saved) setPrefs(saved)
    } catch (e) {
      setPrefs(prefs)
      toast({ message: t(clubErrorKey(e)) })
    }
  }

  const allow = async () => {
    if (canAsk) {
      await askNotices(t, locale)
      load()
    } else void Linking.openSettings()
  }

  if (!account) {
    return (
      <Group title={t('settings.section.notices')}>
        <Text style={[type.body, { color: c.textSecondary }]}>{t('clubs.notices.signedOut')}</Text>
        <Button label={t('clubs.signedOut.cta')} variant="secondary" arrow={false} onPress={() => router.push('/sign-in')} />
      </Group>
    )
  }

  return (
    <>
      {!allowed ? (
        <View style={[styles.card, { backgroundColor: c.emberSoft }]}>
          <BellRing size={22} color={c.emberText} />
          <View style={styles.flex}>
            <Text style={[type.headline, { color: c.textPrimary }]}>{t('clubs.notices.offTitle')}</Text>
            <Text style={[type.caption, { color: c.textSecondary }]}>{t('clubs.notices.offText')}</Text>
          </View>
          <Button label={t(canAsk ? 'clubs.notices.allow' : 'clubs.notices.openSettings')} variant="secondary" arrow={false} onPress={() => void allow()} />
        </View>
      ) : null}
      <RowGroup title={t('clubs.notices.clubs')}>
        {KINDS.map(k => (
          <SwitchRow key={k} title={t(`clubs.notices.${k}`)} desc={t(`clubs.notices.${k}.desc`)} value={prefs?.[k] ?? true} onChange={v => void change(k, v)} />
        ))}
      </RowGroup>
      <RowGroup title={t('clubs.blocks.title')}>
        {blocks.length ? (
          blocks.map(b => (
            <ListRow
              key={b.publicId}
              title={b.displayName}
              left={<Avatar n={b.avatar} size={32} />}
              right={<Text style={[type.callout, { color: c.emberText }]}>{t('clubs.blocks.unblock')}</Text>}
              onPress={() =>
                void unblockPerson(b.publicId).then(
                  () => setBlocks(x => x.filter(y => y.publicId !== b.publicId)),
                  e => toast({ message: t(clubErrorKey(e)) }),
                )
              }
            />
          ))
        ) : (
          <ListRow title={t('clubs.blocks.none')} />
        )}
      </RowGroup>
    </>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  card: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 14, flexWrap: 'wrap' },
})
