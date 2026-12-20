import shelfArt from '../assets/illustrations/person-shelf.webp'
import { useI18n } from '../i18n'

/**
 * Abertura do app (Figma › DK4): pessoa arrumando a estante, nome e barra de progresso.
 * O index.html desenha a mesma composição antes do React carregar, então a troca não pula.
 */
export function Splash(): React.ReactNode {
  const { t } = useI18n()
  return (
    <div className="splash" role="status" aria-live="polite">
      <img src={shelfArt} alt="" width={260} height={260} draggable={false} />
      <h1 className="t-h1">Pinha Book</h1>
      <p className="t-hand c-ember">{t('splash.loading')}</p>
      <div className="progress indeterminate" style={{ width: 240 }} aria-hidden>
        <div />
      </div>
    </div>
  )
}
