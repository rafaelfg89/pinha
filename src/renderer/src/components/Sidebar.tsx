import { Bookmark, ChartColumn, House, LibraryBig, Settings } from 'lucide-react'
import appIconUrl from '../assets/app-icon.png'
import { useApp, type Route } from '../app-context'
import { useQuery } from '../lib/store'
import { useI18n } from '../i18n'

type NavTarget = Exclude<Route['name'], 'reader' | 'paper' | 'paperNotes' | 'session' | 'finished'>

// O leitor não tem item próprio: abrir um livro mantém "Biblioteca" ativa (Figma › DK2).
const ITEMS: { name: NavTarget; label: string; icon: React.ReactNode }[] = [
  { name: 'home', label: 'nav.home', icon: <House strokeWidth={2} /> },
  { name: 'library', label: 'nav.library', icon: <LibraryBig strokeWidth={2} /> },
  { name: 'saved', label: 'nav.saved', icon: <Bookmark strokeWidth={2} /> },
  { name: 'stats', label: 'nav.stats', icon: <ChartColumn strokeWidth={2} /> },
  { name: 'settings', label: 'nav.settings', icon: <Settings strokeWidth={2} /> }
]

/** Barra lateral flutuante do desktop (Figma › v2/Barra lateral flutuante (desktop)). */
export function Sidebar(): React.ReactNode {
  const { route, go } = useApp()
  const { t } = useI18n()
  const { data: stats } = useQuery('stats', () => window.folio.stats.summary())
  // Leitor, livro de papel, sessão, notas e concluídos moram dentro da Biblioteca.
  const activeName: Route['name'] = ['reader', 'paper', 'paperNotes', 'session', 'finished'].includes(route.name) ? 'library' : route.name
  const streak = stats?.streak ?? 0

  return (
    <nav className="app-sidebar" aria-label={t('nav.main')}>
      <div className="sidebar-brand">
        <img src={appIconUrl} alt="" width={36} height={36} draggable={false} />
        <span className="t-h3">Pinha Book</span>
      </div>
      {ITEMS.map((it) => (
        <button
          key={it.name}
          className={`nav-item ${activeName === it.name ? 'active' : ''}`}
          aria-current={activeName === it.name ? 'page' : undefined}
          onClick={() => go({ name: it.name } as Route)}
        >
          {it.icon}
          {t(it.label)}
        </button>
      ))}
      <div className="grow" />
      <p className="sidebar-note t-caption">
        {streak >= 2 ? t('nav.streak', { count: streak }) : streak === 1 ? t('nav.streakToday') : t('nav.streakNone')}
      </p>
    </nav>
  )
}
