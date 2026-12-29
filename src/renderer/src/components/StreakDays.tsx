import { Check } from 'lucide-react'
import type { Streak } from '@shared/streak'
import { getIntlLocale } from '../i18n'

/** Dias com leitura, de segunda a domingo: a semana no Início, cinco semanas nas Estatísticas. */
export function StreakDays({ streak, weeks, label }: { streak: Streak; weeks: number; label: string }): React.ReactNode {
  const days = streak.calendar.slice(-weeks * 7)
  const todayIndex = days.length - 7 + ((new Date().getDay() + 6) % 7)
  return (
    <span className="streak-days" role="img" aria-label={label}>
      {days.slice(0, 7).map(({ day }) => (
        <span key={day} className="name">
          {new Date(`${day}T12:00:00`).toLocaleDateString(getIntlLocale(), { weekday: 'narrow' })}
        </span>
      ))}
      {days.map(({ day, read }, i) => (
        <span key={day} className={`day ${read ? 'read' : ''} ${i === todayIndex ? 'today' : ''} ${i > todayIndex ? 'ahead' : ''}`}>
          {read && <Check strokeWidth={3} aria-hidden />}
        </span>
      ))}
    </span>
  )
}
