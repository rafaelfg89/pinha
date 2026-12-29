import { Check } from 'lucide-react'
import { HIGHLIGHT_COLORS, type HighlightColor } from '@shared/types'
import { useI18n } from '../i18n'

/** Papéis para marcar um trecho; `selected` é a cor da marca que já existe. */
export function HighlightSwatches({ selected, onPick }: { selected?: HighlightColor; onPick: (color: HighlightColor) => void }): React.ReactNode {
  const { t } = useI18n()
  return (
    <div className="swatches" role="group" aria-label={t('mark.colors')}>
      {HIGHLIGHT_COLORS.map((color) => (
        <button
          key={color}
          className="swatch"
          data-color={color}
          aria-label={t(`mark.color.${color}`)}
          title={t(`mark.color.${color}`)}
          aria-pressed={selected ? selected === color : undefined}
          onClick={() => onPick(color)}
        >
          {selected === color && <Check aria-hidden />}
        </button>
      ))}
    </div>
  )
}
