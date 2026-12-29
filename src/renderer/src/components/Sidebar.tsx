import { Bookmark, House, LibraryBig, Settings, Users } from 'lucide-react'
import appIconUrl from '../assets/app-icon.png'
import { useApp, type Route } from '../app-context'
import { useQuery } from '../lib/store'
import { useI18n } from '../i18n'
import { useAccount } from '../lib/account'
import { Avatar } from './Avatar'

type NavTarget = Exclude<Route['name'], 'reader' | 'paper' | 'paperNotes' | 'session' | 'finished' | 'signIn' | 'stats'>

// O leitor não tem item próprio: abrir um livro mantém "Biblioteca" ativa (Figma › DK2).
// Clubes ocupam o lugar de Estatísticas, que abrem pelo cartão da semana no Início.
const ITEMS: { name: NavTarget; label: string; icon: React.ReactNode }[] = [
  { name: 'home', label: 'nav.home', icon: <House strokeWidth={2} /> },
  { name: 'library', label: 'nav.library', icon: <LibraryBig strokeWidth={2} /> },
  { name: 'clubs', label: 'nav.clubs', icon: <Users strokeWidth={2} /> },
  { name: 'saved', label: 'nav.saved', icon: <Bookmark strokeWidth={2} /> },
  { name: 'settings', label: 'nav.settings', icon: <Settings strokeWidth={2} /> }
]

/** Barra lateral flutuante do desktop (Figma › v2/Barra lateral flutuante (desktop)). */
export function Sidebar(): React.ReactNode {
  const { route, go } = useApp()
  const { t } = useI18n()
  const { data: stats } = useQuery('stats', () => window.folio.stats.summary())
  // Leitor, livro de papel, sessão, notas e concluídos moram dentro da Biblioteca.
  const activeName: Route['name'] = ['reader', 'paper', 'paperNotes', 'session', 'finished'].includes(route.name)
    ? 'library'
    : route.name === 'stats'
      ? 'home'
      : route.name
  const streak = stats?.streak
  const note = !streak?.current ? 'nav.streakNone' : streak.current > 1 ? 'nav.streak' : streak.todayDone ? 'nav.streakToday' : 'nav.streakNone'
  const state = useAccount()
  const { data: settings } = useQuery('settings', () => window.folio.settings.get())
  const name = settings?.userName || state?.account?.email?.split('@')[0]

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
      <button className="sidebar-note t-caption" onClick={() => go({ name: 'stats' })}>
        {t(note, { count: streak?.current ?? 0 })}
      </button>
      {/* A conta, no pé da barra. Enquanto a entrada não abre, o convite não aparece aqui. */}
      {state?.account ? (
        <button className="sidebar-account" aria-label={`${t('nav.account')}: ${name ?? ''}`} onClick={() => go({ name: 'settings', section: 'account' })}>
          <Avatar name={name} size={36} />
          <span className="col" style={{ minWidth: 0 }}>
            <span className="t-label ellipsis">{name ?? t('nav.account')}</span>
            <span className="t-caption c-secondary ellipsis">{t(`account.plan.${state.account.plan}`)}</span>
          </span>
        </button>
      ) : (
        state?.available && (
          <button className="sidebar-account" onClick={() => go({ name: 'signIn' })}>
            <Avatar size={36} />
            <span className="t-label">{t('nav.signIn')}</span>
          </button>
        )
      )}
    </nav>
  )
}
