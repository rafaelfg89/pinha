import { router } from 'expo-router'
import * as FS from 'expo-file-system/legacy'
import * as Sharing from 'expo-sharing'
import { Bell, BookA, Cloud, Download, ExternalLink, Goal, Info, LogOut, Palette, ShieldCheck, Trash2, UserRound, type LucideIcon } from 'lucide-react-native'
import { useState, type ReactNode } from 'react'
import { Linking, StyleSheet, TextInput } from 'react-native'
import { PaperIcon } from '@/components/brand'
import { Button } from '@/components/Button'
import { useDialog } from '@/components/Dialog'
import { LanguagePicker } from '@/components/LanguagePicker'
import { LegalLinks } from '@/components/LegalLinks'
import { OptionGroup } from '@/components/OptionGroup'
import { useToast } from '@/components/Toast'
import { ListRow, RowGroup } from '@/components/ui'
import { deleteAccount, exportAccountData, signOut, useAccount } from '@/data/account'
import { appVersion } from '@/data/api'
import { clearDictionaryCache } from '@/data/dictionary'
import { settings, useSetting, type ThemeSetting, type TranslateSetting } from '@/data/settings'
import { setSyncReading } from '@/data/sync'
import { forgetSentData, setSharing } from '@/data/telemetry'
import { SHARING_GROUPS, type SharingGroup } from '@/data/telemetryEvents'
import { useI18n } from '@/i18n'
import { radius, type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'
import { forgetDevice } from '@/data/clubNotices'
import { CloudSection } from './CloudSection'
import { NoticesSection } from './NoticesSection'
import { ActionRow, Group, Stepper, SwitchRow } from './parts'

// Ajustes separados por categoria, como no desktop (Settings.tsx). Assunto de
// privacidade fica só na categoria Privacidade.

const PROJECT_URL = 'https://github.com/rafaelfg89/pinha'

/** Único lugar da interface que diz de onde vêm os dados. */
const CREDITS = [
  { id: 'dictionary', name: 'Free Dictionary API', url: 'https://dictionaryapi.dev' },
  { id: 'translation', name: 'MyMemory', url: 'https://mymemory.translated.net' },
  { id: 'books', name: 'Open Library', url: 'https://openlibrary.org' },
]

export type SectionId = 'account' | 'cloud' | 'notices' | 'appearance' | 'goals' | 'dictionary' | 'privacy' | 'about'

export const SECTIONS: { id: SectionId; icon: LucideIcon; Content: () => ReactNode }[] = [
  { id: 'account', icon: UserRound, Content: AccountSection },
  { id: 'cloud', icon: Cloud, Content: CloudSection },
  { id: 'notices', icon: Bell, Content: NoticesSection },
  { id: 'appearance', icon: Palette, Content: AppearanceSection },
  { id: 'goals', icon: Goal, Content: GoalsSection },
  { id: 'dictionary', icon: BookA, Content: DictionarySection },
  { id: 'privacy', icon: ShieldCheck, Content: PrivacySection },
  { id: 'about', icon: Info, Content: AboutSection },
]

/** Conversa com o servidor a partir de um toque: trava o botão e avisa se não deu certo. */
function useServerAction() {
  const { t } = useI18n()
  const dialog = useDialog()
  const [busy, setBusy] = useState(false)
  const run = async (action: () => Promise<void>, failure: string) => {
    setBusy(true)
    try {
      await action()
    } catch {
      await dialog.info({ title: t('account.errorTitle'), message: t(failure) })
    } finally {
      setBusy(false)
    }
  }
  return { busy, run }
}

function AccountSection() {
  const { t } = useI18n()
  const { c } = useTheme()
  const toast = useToast()
  const dialog = useDialog()
  const { busy, run } = useServerAction()
  const { account } = useAccount()
  const syncReading = useSetting(settings.syncReading)
  const [name, setName] = useState(settings.name)

  const leave = async () => {
    const yes = await dialog.confirm({
      title: t('account.signOut.title'),
      message: t('account.signOut.body'),
      confirm: t('account.signOut.confirm'),
      cancel: t('account.signOut.cancel'),
      icon: LogOut,
    })
    if (!yes) return
    toast({ message: t('account.signedOut') })
    // Antes de sair: este aparelho para de receber os avisos dos clubes desta conta.
    await forgetDevice()
    await signOut()
  }

  const remove = async () => {
    const yes = await dialog.confirm({
      kind: 'destructive',
      title: t('account.delete.title'),
      message: t('account.delete.body'),
      confirm: t('account.delete.confirm'),
      cancel: t('account.delete.cancel'),
    })
    if (!yes) return
    await run(async () => {
      await deleteAccount()
      toast({ message: t('account.deleted') })
    }, 'account.delete.failed')
  }

  return (
    <>
      <Group title={t('settings.name.title')}>
        <TextInput
          value={name}
          onChangeText={v => {
            setName(v)
            settings.setName(v)
          }}
          placeholder={t('settings.name.placeholder')}
          placeholderTextColor={c.textSecondary}
          accessibilityLabel={t('settings.name.title')}
          maxLength={60}
          autoCapitalize="words"
          returnKeyType="done"
          style={[type.body, styles.input, { color: c.textPrimary, backgroundColor: c.card, borderColor: c.textSecondary }]}
        />
      </Group>
      {account ? (
        <>
          <RowGroup>
            <ListRow
              title={account.email ?? t('account.hiddenEmail')}
              subtitle={account.providers.map(p => t(`account.provider.${p}`)).join(' + ')}
            />
            <ListRow
              title={t('account.plan')}
              value={t(`account.plan.${account.plan}`)}
              onPress={() => router.push({ pathname: '/settings/[section]', params: { section: 'cloud' } })}
            />
          </RowGroup>
          <RowGroup>
            <SwitchRow title={t('account.sync')} desc={t('account.sync.desc')} value={syncReading} onChange={setSyncReading} />
          </RowGroup>
          <RowGroup>
            <ActionRow title={t('account.signOut')} icon={LogOut} disabled={busy} onPress={() => void leave()} />
            <ActionRow destructive title={t('account.delete')} icon={Trash2} disabled={busy} onPress={() => void remove()} />
          </RowGroup>
        </>
      ) : null}
    </>
  )
}

function AppearanceSection() {
  const { t } = useI18n()
  const theme = useSetting(settings.theme)
  return (
    <>
      <Group title={t('settings.theme.title')}>
        <OptionGroup<ThemeSetting>
          label={t('settings.theme.title')}
          value={theme}
          onChange={settings.setTheme}
          options={[
            { id: 'system', label: t('settings.theme.system') },
            { id: 'light', label: t('settings.theme.light') },
            { id: 'dark', label: t('settings.theme.dark') },
          ]}
        />
      </Group>
      <Group title={t('settings.language')}>
        <LanguagePicker />
      </Group>
    </>
  )
}

function GoalsSection() {
  const { t } = useI18n()
  const daily = useSetting(settings.dailyGoalMinutes)
  const yearly = useSetting(settings.yearlyGoalBooks)
  return (
    <>
      <Group title={t('settings.dailyGoal.title')}>
        <Stepper label={t('settings.dailyGoal.title')} value={daily} unit={t('settings.dailyGoal.unit')} onChange={settings.setDailyGoalMinutes} step={5} min={5} max={600} />
      </Group>
      <Group title={t('settings.yearlyGoal.title')}>
        <Stepper label={t('settings.yearlyGoal.title')} value={yearly} unit={t('settings.yearlyGoal.unit')} onChange={settings.setYearlyGoalBooks} step={1} min={1} max={365} />
      </Group>
    </>
  )
}

function DictionarySection() {
  const { t } = useI18n()
  const toast = useToast()
  const translateTo = useSetting(settings.translateTo)
  return (
    <>
      <Group title={t('settings.translateTo.title')}>
        <OptionGroup<TranslateSetting>
          label={t('settings.translateTo.title')}
          value={translateTo}
          onChange={settings.setTranslateTo}
          options={[
            { id: 'auto', label: t('settings.translateTo.auto') },
            { id: 'pt-BR', label: 'Português (Brasil)', lang: 'pt-BR' },
            { id: 'es', label: 'Español', lang: 'es-ES' },
            { id: 'none', label: t('settings.translateTo.none') },
          ]}
        />
      </Group>
      <Group title={t('settings.dictionary.title')}>
        <Button
          variant="secondary"
          label={t('settings.dictionary.clear')}
          onPress={() => {
            clearDictionaryCache()
            toast({ message: t('settings.dictionary.cleared') })
          }}
        />
      </Group>
    </>
  )
}

function SharingSwitch({ group }: { group: SharingGroup }) {
  const { t } = useI18n()
  const on = useSetting(() => settings.shares(group))
  return <SwitchRow title={t(`privacy.${group}`)} desc={t(`privacy.${group}.desc`)} value={on} onChange={v => setSharing(group, v)} />
}

function PrivacySection() {
  const { t } = useI18n()
  const toast = useToast()
  const dialog = useDialog()
  const { busy, run } = useServerAction()
  const { account } = useAccount()

  const exportData = () =>
    run(async () => {
      const file = `${FS.cacheDirectory}${t('privacy.export.fileName')}`
      await FS.writeAsStringAsync(file, await exportAccountData())
      await Sharing.shareAsync(file, { mimeType: 'application/json', UTI: 'public.json', dialogTitle: t('privacy.export') })
    }, 'privacy.export.failed')

  const forget = async () => {
    const yes = await dialog.confirm({
      kind: 'destructive',
      title: t('privacy.forget.title'),
      message: t('privacy.forget.body'),
      confirm: t('privacy.forget.confirm'),
      cancel: t('privacy.forget.cancel'),
    })
    if (!yes) return
    await run(async () => {
      await forgetSentData()
      toast({ message: t('privacy.forget.done') })
    }, 'privacy.forget.failed')
  }

  return (
    <>
      <Group title={t('privacy.share.title')} desc={t(account ? 'privacy.share.desc' : 'privacy.share.signedOut')}>
        <RowGroup>
          {SHARING_GROUPS.map(group => (
            <SharingSwitch key={group} group={group} />
          ))}
        </RowGroup>
      </Group>
      {account ? (
        <Group title={t('privacy.data.title')}>
          <RowGroup>
            <ActionRow title={t('privacy.export')} icon={Download} disabled={busy} onPress={() => void exportData()} />
            <ActionRow destructive title={t('privacy.forget')} icon={Trash2} disabled={busy} onPress={() => void forget()} />
          </RowGroup>
        </Group>
      ) : null}
      <Group title={t('privacy.lookup.title')} desc={t('privacy.lookup.desc')} />
      <Group title={t('privacy.documents')}>
        <LegalLinks />
      </Group>
    </>
  )
}

function AboutSection() {
  const { t } = useI18n()
  return (
    <>
      <RowGroup>
        <ListRow title="Pinha Book" subtitle={`${t('about.version', { version: appVersion() })}. ${t('about.madeBy')}`} left={<PaperIcon name="pineNut" size={22} />} />
        <ActionRow role="link" title={t('about.site')} icon={ExternalLink} onPress={() => void Linking.openURL(PROJECT_URL)} />
      </RowGroup>
      <Group title={t('about.credits')}>
        <RowGroup>
          {CREDITS.map(({ id, name, url }) => (
            <ActionRow key={id} role="link" title={t(`about.credits.${id}`)} value={name} icon={ExternalLink} onPress={() => void Linking.openURL(url)} />
          ))}
        </RowGroup>
      </Group>
    </>
  )
}

const styles = StyleSheet.create({
  input: { minHeight: 48, borderRadius: radius.sm, borderWidth: 1, paddingHorizontal: 14 },
})
