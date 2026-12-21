import { useEffect, useRef, useState } from 'react'
import { BookOpen, ChartColumn, MousePointerClick } from 'lucide-react'
import art from '../assets/illustrations/person-opening-book.webp'
import { useDialog } from '../components/Dialog'
import { useLegal } from '../components/Legal'
import { PrimaryButton } from '../components/PrimaryButton'
import { useI18n } from '../i18n'
import { useQuery } from '../lib/store'

const GROUPS = [
  { id: 'books', setting: 'shareBooks', icon: <BookOpen aria-hidden /> },
  { id: 'habits', setting: 'shareHabits', icon: <ChartColumn aria-hidden /> },
  { id: 'usage', setting: 'shareUsage', icon: <MousePointerClick aria-hidden /> }
] as const

/**
 * Aceite dos termos, logo depois da primeira entrada (e de novo quando os termos mudam).
 * Enquanto não há resposta, o app mostra só esta tela e nada é enviado.
 */
export function TermsPage(): React.ReactNode {
  const { t } = useI18n()
  const dialog = useDialog()
  const { openLegal, legalModal } = useLegal()
  const [busy, setBusy] = useState(false)
  // Quem já tinha desligado algo antes de entrar não pode ler aqui que está ligado.
  const { data: settings } = useQuery('settings', () => window.folio.settings.get())
  const on = GROUPS.filter((g) => settings?.[g.setting] !== false)
  const headingRef = useRef<HTMLHeadingElement>(null)
  useEffect(() => headingRef.current?.focus(), [])

  const decline = async (): Promise<void> => {
    const leave = await dialog.confirm({
      title: t('terms.decline.title'),
      message: t('terms.decline.body'),
      confirm: t('terms.decline.confirm'),
      cancel: t('terms.decline.cancel')
    })
    if (!leave) return
    setBusy(true)
    await window.folio.account.declineTerms()
  }

  return (
    <main className="terms">
      <div className="terms-inner">
        <img src={art} alt="" width={320} height={320} draggable={false} />
        <div className="terms-body">
          <p className="t-hand-l c-ember">{t('terms.kicker')}</p>
          <h1 className="t-h1" tabIndex={-1} ref={headingRef}>
            {t('terms.title')}
          </h1>
          <p className="t-body">{t('terms.body')}</p>
          <h2 className="t-body-strong">{t(on.length ? 'terms.shared' : 'terms.sharedOff')}</h2>
          <ul className="terms-list">
            {(on.length ? on : GROUPS).map((g) => (
              <li key={g.id}>
                {g.icon}
                <span className="col">
                  <span className="t-body-strong">{t(`terms.${g.id}`)}</span>
                  <span className="t-caption c-secondary">{t(`terms.${g.id}.desc`)}</span>
                </span>
              </li>
            ))}
          </ul>
          {on.length > 0 && <p className="t-body">{t('terms.control')}</p>}
          <p className="t-body">
            {t('terms.consent.before')}
            <button className="link inline" onClick={() => openLegal('terms')}>
              {t('terms.consent.terms')}
            </button>
            {t('terms.consent.and')}
            <button className="link inline" onClick={() => openLegal('policy')}>
              {t('terms.consent.policy')}
            </button>
            {t('terms.consent.after')}
          </p>
          <div className="row terms-actions">
            <PrimaryButton disabled={busy} onClick={() => void window.folio.account.acceptTerms()}>
              {t('terms.accept')}
            </PrimaryButton>
            <button className="btn btn-secondary" disabled={busy} onClick={() => void decline()}>
              {t('terms.decline')}
            </button>
          </div>
        </div>
      </div>
      {legalModal}
    </main>
  )
}
