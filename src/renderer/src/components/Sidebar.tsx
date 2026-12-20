import { BookOpen, Bookmark, ChartColumn, House, Library, SlidersHorizontal, User } from 'lucide-react'
import { LogoMark } from './Logo'
import { useApp, type Route } from '../app-context'
import { useI18n } from '../i18n'

const ITEMS: { name: Route['name']; label: string; icon: React.ReactNode }[] = [
  { name: 'home', label: 'nav.home', icon: <House size={20} strokeWidth={1.75} /> },
  { name: 'library', label: 'nav.library', icon: <Library size={20} strokeWidth={1.75} /> },
  { name: 'reader', label: 'nav.reader', icon: <BookOpen size={20} strokeWidth={1.75} /> },
  { name: 'saved', label: 'nav.saved', icon: <Bookmark size={20} strokeWidth={1.75} /> },
  { name: 'stats', label: 'nav.stats', icon: <ChartColumn size={20} strokeWidth={1.75} /> }
]

export function Sidebar({ userName }: { userName: string }): React.ReactNode {
  const { route, go, lastDocId } = useApp()
  const { t } = useI18n()
  return (
    <nav className="app-sidebar" aria-label={t('nav.main')}>
      <div className="logo">
        <LogoMark />
      </div>
      {ITEMS.map((it) => (
        <button
          key={it.name}
          className={`nav-item ${route.name === it.name ? 'active' : ''}`}
          aria-current={route.name === it.name ? 'page' : undefined}
          onClick={() => go(it.name === 'reader' ? { name: 'reader', docId: lastDocId ?? undefined } : ({ name: it.name } as Route))}
        >
          {it.icon}
          {t(it.label)}
        </button>
      ))}
      <div className="grow" />
      <button
        className={`nav-item ${route.name === 'settings' ? 'active' : ''}`}
        onClick={() => go({ name: 'settings' })}
      >
        <SlidersHorizontal size={20} strokeWidth={1.75} />
        {t('nav.settings')}
      </button>
      <button className="avatar" title={userName || t('nav.setName')}
        aria-label={userName || t('nav.setName')} onClick={() => go({ name: 'settings' })}>
        {userName.trim() ? userName.trim()[0].toUpperCase() : <User size={16} />}
      </button>
    </nav>
  )
}
