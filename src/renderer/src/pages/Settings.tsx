import { useEffect, useState } from 'react'
import { FolderOpen, Moon, Sun, Monitor } from 'lucide-react'
import type { Settings, ThemeSetting } from '@shared/types'
import { useApp } from '../app-context'
import { invalidate, useQuery } from '../lib/store'
import { useImport } from '../lib/useImport'

export function SettingsPage(): React.ReactNode {
  const { toast } = useApp()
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
    ['light', 'Claro', <Sun size={14} key="s" />],
    ['dark', 'Escuro', <Moon size={14} key="m" />],
    ['system', 'Sistema', <Monitor size={14} key="c" />]
  ]

  return (
    <div className="screen">
      <h1 className="t-display-xl" style={{ margin: 0 }}>
        Ajustes
      </h1>
      <div className="settings">
        <div className="field">
          <div className="grow col">
            <span className="t-heading-s">Seu nome</span>
            <span className="t-body-s c-secondary">Usado na saudação da tela inicial.</span>
          </div>
          <input
            type="text"
            value={form.userName}
            placeholder="Como quer ser chamado?"
            onChange={(e) => setForm({ ...form, userName: e.target.value })}
            onBlur={() => void save({ userName: form.userName })}
          />
        </div>
        <div className="field">
          <div className="grow col">
            <span className="t-heading-s">Tema</span>
            <span className="t-body-s c-secondary">No escuro, as páginas do PDF também escurecem.</span>
          </div>
          <div className="segmented">
            {THEMES.map(([v, l, ic]) => (
              <button key={v} className={form.theme === v ? 'on' : ''} onClick={() => void save({ theme: v })}>
                {ic} {l}
              </button>
            ))}
          </div>
        </div>
        <div className="field">
          <div className="grow col">
            <span className="t-heading-s">Meta diária de leitura</span>
            <span className="t-body-s c-secondary">Aparece como linha tracejada nas estatísticas.</span>
          </div>
          <input
            type="number"
            min={5}
            max={600}
            value={form.dailyGoalMinutes}
            onChange={(e) => setForm({ ...form, dailyGoalMinutes: Number(e.target.value) })}
            onBlur={() => void save({ dailyGoalMinutes: form.dailyGoalMinutes })}
          />
          <span className="t-body-s c-secondary">min</span>
        </div>
        <div className="field">
          <div className="grow col">
            <span className="t-heading-s">Meta de livros no ano</span>
          </div>
          <input
            type="number"
            min={1}
            max={365}
            value={form.yearlyGoal}
            onChange={(e) => setForm({ ...form, yearlyGoal: Number(e.target.value) })}
            onBlur={() => void save({ yearlyGoal: form.yearlyGoal })}
          />
          <span className="t-body-s c-secondary">livros</span>
        </div>
        <div className="field">
          <div className="grow col">
            <span className="t-heading-s">Importar uma pasta</span>
            <span className="t-body-s c-secondary">Adiciona todos os PDFs da pasta (e subpastas). Os arquivos não são copiados.</span>
          </div>
          <button className="btn btn-secondary" onClick={() => void importFolder()}>
            <FolderOpen /> Escolher pasta
          </button>
        </div>
        <div className="field">
          <div className="grow col">
            <span className="t-heading-s">Dicionário</span>
            <span className="t-body-s c-secondary">
              Definições, fonética e áudio: Free Dictionary API. Tradução: MyMemory. Tudo que você consulta fica em cache e
              funciona offline depois. Sem áudio do dicionário, a pronúncia usa as vozes do Windows.
            </span>
          </div>
          <button
            className="btn btn-ghost"
            onClick={async () => {
              await window.folio.dictionary.clearCache()
              toast({ message: 'Cache do dicionário limpo' })
            }}
          >
            Limpar cache
          </button>
        </div>
        <div className="field">
          <div className="grow col">
            <span className="t-heading-s">Seus dados</span>
            <span className="t-body-s c-secondary">Biblioteca, progresso e vocabulário ficam só neste computador (pinha.db).</span>
          </div>
          <button className="btn btn-ghost" onClick={() => void window.folio.settings.openDataFolder()}>
            <FolderOpen /> Abrir pasta
          </button>
        </div>
      </div>
    </div>
  )
}
