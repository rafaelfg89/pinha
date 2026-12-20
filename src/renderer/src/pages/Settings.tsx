import { useEffect, useState } from 'react'
import { FolderOpen, Moon, Sun, Monitor } from 'lucide-react'
import { LOCALES, intlLocale } from '@shared/i18n'
import type { LanguageSetting, Settings, ThemeSetting, TranslateTarget } from '@shared/types'
import { useApp } from '../app-context'
import { useI18n } from '../i18n'
import { invalidate, useQuery } from '../lib/store'
import { useImport } from '../lib/useImport'

export function SettingsPage(): React.ReactNode {
  const { toast } = useApp()
  const { t } = useI18n()
  const { importFolder } = useImport()
  const { data } = useQuery('settings', () => window.folio.settings.get())
  const [form, setForm] = useState<Settings | null>(null)

  useEffect(() => {
    if (data) setForm(data)
  }, [data])

  const save = async (patch: Partial<Settings>): Promise<void> => {
    const next = await window.folio.settings.set(patch)
    setForm(next)
    invalidate('settings', 'stats')
  }

  if (!form) return <div className="screen" />

  const THEMES: [ThemeSetting, string, React.ReactNode][] = [
    ['light', t('settings.theme.light'), <Sun size={14} key="s" />],
    ['dark', t('settings.theme.dark'), <Moon size={14} key="m" />],
    ['system', t('settings.theme.system'), <Monitor size={14} key="c" />]
  ]
  const LANGS: [LanguageSetting, string, string | undefined][] = [
    ['system', t('settings.language.system'), undefined],
    // Cada idioma aparece no próprio idioma, com lang para o leitor de tela pronunciar certo.
    ...LOCALES.map((l): [LanguageSetting, string, string] => [l.id, l.native, intlLocale(l.id)])
  ]
  const TARGETS: [TranslateTarget, string, string | undefined][] = [
    ['auto', t('settings.translateTo.auto'), undefined],
    ['pt-BR', 'Português (Brasil)', 'pt-BR'],
    ['es', 'Español', 'es-ES'],
    ['none', t('settings.translateTo.none'), undefined]
  ]

  return (
    <div className="screen">
      <div className="titles col" style={{ gap: 6 }}>
        <h1 className="t-h1">{t('settings.title')}</h1>
        <p className="t-hand c-ember">{t('settings.subtitle')}</p>
      </div>
      <div className="settings">
        <div className="field">
          <div className="grow col">
            <span className="t-body-strong" id="lbl-language">
              {t('settings.language.title')}
            </span>
            <span className="t-caption c-secondary">{t('settings.language.desc')}</span>
          </div>
          <div className="segmented" role="radiogroup" aria-labelledby="lbl-language">
            {LANGS.map(([v, l, lang]) => (
              <button
                key={v}
                role="radio"
                aria-checked={form.language === v}
                lang={lang}
                className={form.language === v ? 'on' : ''}
                onClick={() => void save({ language: v })}
              >
                {l}
              </button>
            ))}
          </div>
        </div>
        <div className="field">
          <div className="grow col">
            <span className="t-body-strong" id="lbl-translate">
              {t('settings.translateTo.title')}
            </span>
            <span className="t-caption c-secondary">{t('settings.translateTo.desc')}</span>
          </div>
          <select
            aria-labelledby="lbl-translate"
            value={form.translateTo}
            onChange={(e) => void save({ translateTo: e.target.value as TranslateTarget })}
          >
            {TARGETS.map(([v, l, lang]) => (
              <option key={v} value={v} lang={lang}>
                {l}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <div className="grow col">
            <span className="t-body-strong">{t('settings.name.title')}</span>
            <span className="t-caption c-secondary">{t('settings.name.desc')}</span>
          </div>
          <input
            type="text"
            aria-label={t('settings.name.title')}
            value={form.userName}
            placeholder={t('settings.name.placeholder')}
            onChange={(e) => setForm({ ...form, userName: e.target.value })}
            onBlur={() => void save({ userName: form.userName })}
          />
        </div>
        <div className="field">
          <div className="grow col">
            <span className="t-body-strong">{t('settings.theme.title')}</span>
            <span className="t-caption c-secondary">{t('settings.theme.desc')}</span>
          </div>
          <div className="segmented">
            {THEMES.map(([v, l, ic]) => (
              <button key={v} className={form.theme === v ? 'on' : ''} aria-pressed={form.theme === v} onClick={() => void save({ theme: v })}>
                {ic} {l}
              </button>
            ))}
          </div>
        </div>
        <div className="field">
          <div className="grow col">
            <span className="t-body-strong">{t('settings.dailyGoal.title')}</span>
            <span className="t-caption c-secondary">{t('settings.dailyGoal.desc')}</span>
          </div>
          <input
            type="number"
            aria-label={t('settings.dailyGoal.title')}
            min={5}
            max={600}
            value={form.dailyGoalMinutes}
            onChange={(e) => setForm({ ...form, dailyGoalMinutes: Number(e.target.value) })}
            onBlur={() => void save({ dailyGoalMinutes: form.dailyGoalMinutes })}
          />
          <span className="t-caption c-secondary">{t('settings.dailyGoal.unit')}</span>
        </div>
        <div className="field">
          <div className="grow col">
            <span className="t-body-strong">{t('settings.yearlyGoal.title')}</span>
          </div>
          <input
            type="number"
            aria-label={t('settings.yearlyGoal.title')}
            min={1}
            max={365}
            value={form.yearlyGoal}
            onChange={(e) => setForm({ ...form, yearlyGoal: Number(e.target.value) })}
            onBlur={() => void save({ yearlyGoal: form.yearlyGoal })}
          />
          <span className="t-caption c-secondary">{t('settings.yearlyGoal.unit')}</span>
        </div>
        <div className="field">
          <div className="grow col">
            <span className="t-body-strong">{t('settings.folder.title')}</span>
            <span className="t-caption c-secondary">{t('settings.folder.desc')}</span>
          </div>
          <button className="btn btn-secondary btn-sm" onClick={() => void importFolder()}>
            <FolderOpen /> {t('settings.folder.button')}
          </button>
        </div>
        <div className="field">
          <div className="grow col">
            <span className="t-body-strong">{t('settings.dictionary.title')}</span>
            <span className="t-caption c-secondary">{t('settings.dictionary.desc')}</span>
          </div>
          <button
            className="btn btn-secondary btn-sm"
            onClick={async () => {
              await window.folio.dictionary.clearCache()
              toast({ message: t('settings.dictionary.cleared') })
            }}
          >
            {t('settings.dictionary.clear')}
          </button>
        </div>
        <div className="field">
          <div className="grow col">
            <span className="t-body-strong">{t('settings.data.title')}</span>
            <span className="t-caption c-secondary">{t('settings.data.desc')}</span>
          </div>
          <button className="btn btn-secondary btn-sm" onClick={() => void window.folio.settings.openDataFolder()}>
            <FolderOpen /> {t('settings.data.open')}
          </button>
        </div>
      </div>
    </div>
  )
}
