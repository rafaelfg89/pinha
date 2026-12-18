import { BookOpen, Bookmark, ChartColumn, House, Library, SlidersHorizontal, User } from 'lucide-react'
import { LogoMark } from './Logo'
import { useApp, type Route } from '../app-context'

const ITEMS: { name: Route['name']; label: string; icon: React.ReactNode }[] = [
  { name: 'home', label: 'Início', icon: <House size={20} strokeWidth={1.75} /> },
  { name: 'library', label: 'Biblioteca', icon: <Library size={20} strokeWidth={1.75} /> },
  { name: 'reader', label: 'Leitor', icon: <BookOpen size={20} strokeWidth={1.75} /> },
  { name: 'saved', label: 'Salvos', icon: <Bookmark size={20} strokeWidth={1.75} /> },
  { name: 'stats', label: 'Estatísticas', icon: <ChartColumn size={20} strokeWidth={1.75} /> }
]

export function Sidebar({ userName }: { userName: string }): React.ReactNode {
  const { route, go, lastDocId } = useApp()
  return (
    <nav className="app-sidebar" aria-label="Navegação principal">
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
          {it.label}
        </button>
      ))}
      <div className="grow" />
      <button
        className={`nav-item ${route.name === 'settings' ? 'active' : ''}`}
        onClick={() => go({ name: 'settings' })}
      >
        <SlidersHorizontal size={20} strokeWidth={1.75} />
        Ajustes
      </button>
      <button className="avatar" title={userName || 'Definir seu nome nos Ajustes'} onClick={() => go({ name: 'settings' })}>
        {userName.trim() ? userName.trim()[0].toUpperCase() : <User size={16} />}
      </button>
    </nav>
  )
}
