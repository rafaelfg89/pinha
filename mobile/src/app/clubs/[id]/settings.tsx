import { router, useLocalSearchParams } from 'expo-router'
import { useState } from 'react'
import { Button } from '@/components/Button'
import { AccessPicker, SwitchRow } from '@/components/clubSetup'
import { Field } from '@/components/clubs'
import { SetupLabel, SetupScreen } from '@/components/SetupScreen'
import { useToast } from '@/components/Toast'
import { useRemote } from '@/components/useRemote'
import { clubErrorKey, getClub, updateClub, type JoinPolicy, type Listing } from '@/data/clubs'
import { useI18n } from '@/i18n'

/** O que a linha "Aparecer na busca" explica em cada situação. */
const LISTING_NOTE: Record<Listing, string> = {
  hidden: 'clubs.listing.toggleNote',
  pending: 'clubs.listing.pending',
  listed: 'clubs.listing.listed',
  rejected: 'clubs.listing.rejected',
}

// Figma "Clubes de leitura" › K27 Ajustes do clube: nome, sobre, quem participa e
// se aparece na busca. Só quem criou o clube chega aqui.
export default function ClubSettingsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const { t } = useI18n()
  const toast = useToast()
  const club = useRemote(() => getClub(id), id)
  const [draft, setDraft] = useState<{ name: string; about: string; joinPolicy: JoinPolicy; listed: boolean } | null>(null)
  const [nameError, setNameError] = useState(false)
  const [saving, setSaving] = useState(false)
  const d = club.data
  const form = draft ?? (d ? { name: d.name, about: d.about ?? '', joinPolicy: d.joinPolicy, listed: d.listing === 'pending' || d.listing === 'listed' } : null)
  const edit = (patch: Partial<NonNullable<typeof form>>) => form && setDraft({ ...form, ...patch })

  const save = async () => {
    if (!form) return
    if (form.name.trim().length < 3) return setNameError(true)
    setSaving(true)
    try {
      const r = await updateClub(id, { name: form.name.trim(), about: form.about.trim() || null, joinPolicy: form.joinPolicy, listed: form.listed })
      toast({ message: t(r.listing === 'pending' && d?.listing !== 'pending' ? 'clubs.settings.savedReview' : 'clubs.settings.saved') })
      router.back()
    } catch (e) {
      toast({ message: t(clubErrorKey(e)) })
    } finally {
      setSaving(false)
    }
  }

  // A situação vale para o que está salvo; com a busca desligada aqui, a explicação é a padrão.
  const note = form?.listed && d ? LISTING_NOTE[d.listing === 'hidden' ? 'hidden' : d.listing] : LISTING_NOTE.hidden
  return (
    <SetupScreen
      title={t('clubs.settings.title')}
      loading={club.loading && !d}
      error={!d ? club.error : null}
      footer={<Button label={saving ? t('common.loading') : t('clubs.save')} arrow={false} disabled={saving || !draft} onPress={() => void save()} />}
    >
      {form ? (
        <>
          <Field
            label={t('clubs.new.name')}
            value={form.name}
            onChangeText={v => {
              edit({ name: v })
              setNameError(false)
            }}
            maxLength={60}
            error={nameError ? t('clubs.new.nameError') : null}
          />
          <Field label={t('clubs.new.about')} value={form.about} onChangeText={v => edit({ about: v })} maxLength={280} multiline />
          <SetupLabel>{t('clubs.access.title')}</SetupLabel>
          <AccessPicker value={form.joinPolicy} onChange={v => edit({ joinPolicy: v })} />
          <SwitchRow title={t('clubs.listing.toggle')} detail={t(note)} value={form.listed} onValueChange={v => edit({ listed: v })} />
        </>
      ) : null}
    </SetupScreen>
  )
}
