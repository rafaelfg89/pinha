import { Volume2 } from 'lucide-react'
import type { VocabItem } from '@shared/types'
import { pronounce } from '../lib/speech'
import { useI18n } from '../i18n'

interface Props {
  item: VocabItem
  selected?: boolean
  onSelect: () => void
}

/** Palavra salva (Figma › v2/Cartão de palavra): termo, IPA, tradução e origem, com botão de ouvir. */
export function WordCard({ item, selected = false, onSelect }: Props): React.ReactNode {
  const { t } = useI18n()
  const origin = item.occurrences[0]
  const meaning = item.translation ?? item.entry?.meanings[0]?.definitions[0]?.definition ?? '—'
  return (
    <div
      role="button"
      tabIndex={0}
      aria-pressed={selected || undefined}
      className={`word-card ${selected ? 'sel' : ''}`}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onSelect()
        }
      }}
    >
      <div className="text">
        <span className="head">
          <span className="term">{item.term}</span>
          {item.ipa && <span className="t-caption c-secondary">{item.ipa}</span>}
        </span>
        <span className="t-body">{meaning}</span>
        {origin?.title && (
          <span className="t-caption c-secondary">
            {origin.page ? t('saved.words.bookPage', { title: origin.title, page: origin.page }) : origin.title}
          </span>
        )}
      </div>
      <button
        className="play"
        aria-label={t('saved.words.listen', { term: item.term })}
        onClick={(e) => {
          e.stopPropagation()
          pronounce(item.entry, item.term, 'us')
        }}
      >
        <Volume2 strokeWidth={2} />
      </button>
    </div>
  )
}
