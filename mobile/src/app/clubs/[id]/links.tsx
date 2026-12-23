import { router, useLocalSearchParams } from 'expo-router'
import { useState } from 'react'
import { Text } from 'react-native'
import { Button } from '@/components/Button'
import { LinksEditor } from '@/components/clubSetup'
import { useDialog } from '@/components/Dialog'
import { SetupScreen } from '@/components/SetupScreen'
import { useToast } from '@/components/Toast'
import { useRemote } from '@/components/useRemote'
import { clubErrorKey, getClub, setBookLinks, type LinkInput } from '@/data/clubs'
import { useI18n } from '@/i18n'
import { type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

// Figma "Clubes de leitura" › K26 Onde comprar: até três lugares para o livro
// atual, de uma livraria ou da página de quem criou o clube. O botão leva o nome
// da livraria (ou de quem criou) e o endereço; quem participa vê assim.
export default function ClubLinksScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const { t } = useI18n()
  const { c } = useTheme()
  const toast = useToast()
  const dialog = useDialog()
  const club = useRemote(() => getClub(id), id)
  const [links, setLinks] = useState<LinkInput[] | null>(null)
  const [saving, setSaving] = useState(false)
  const d = club.data
  const current = links ?? d?.book?.links.map(l => ({ url: l.url, partnership: l.partnership })) ?? []

  const save = async () => {
    setSaving(true)
    try {
      const { affiliateWarning } = await setBookLinks(id, current)
      if (affiliateWarning) await dialog.info({ title: t('clubs.links.affiliateTitle'), message: t('clubs.links.affiliateText') })
      toast({ message: t('clubs.links.saved') })
      router.back()
    } catch (e) {
      toast({ message: t(clubErrorKey(e)) })
    } finally {
      setSaving(false)
    }
  }

  return (
    <SetupScreen
      title={t('clubs.links.editTitle')}
      loading={club.loading && !d}
      error={!d ? club.error : null}
      footer={<Button label={saving ? t('common.loading') : t('clubs.save')} arrow={false} disabled={saving || links === null} onPress={() => void save()} />}
    >
      {d?.book ? <Text style={[type.caption, { color: c.textSecondary }]}>{t('clubs.links.textFor', { title: d.book.title })}</Text> : null}
      <LinksEditor links={current} onChange={setLinks} ownerName={d?.owner?.displayName ?? null} />
    </SetupScreen>
  )
}
