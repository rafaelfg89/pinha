import { useId, useMemo, useState, type ReactNode } from 'react'
import termsSource from '../../../../TERMOS.md?raw'
import policySource from '../../../../PRIVACIDADE.md?raw'
import { getLocale, useI18n } from '../i18n'
import { Modal } from './Dialog'

export type LegalDocument = 'terms' | 'policy'

/** Os dois arquivos do repositório têm os três idiomas, nesta ordem, separados por uma linha `---`. */
const SOURCES: Record<LegalDocument, string> = { terms: termsSource, policy: policySource }
const LOCALE_ORDER = ['pt-BR', 'en', 'es']

function sourceFor(doc: LegalDocument, locale: string): string {
  const parts = SOURCES[doc].replace(/\r\n/g, '\n').split('\n---\n')
  return (parts[LOCALE_ORDER.indexOf(locale)] ?? parts[0]).trim()
}

const INLINE = /\*\*(.+?)\*\*|\[(.+?)\]\(((?:https:\/\/|mailto:)[^)]+)\)|<(https:\/\/[^>]+)>/g

function inline(text: string): ReactNode[] {
  const out: ReactNode[] = []
  let last = 0
  for (const m of text.matchAll(INLINE)) {
    if (m.index > last) out.push(text.slice(last, m.index))
    if (m[1]) out.push(<strong key={m.index}>{m[1]}</strong>)
    else {
      out.push(
        <a key={m.index} href={m[3] ?? m[4]} target="_blank" rel="noreferrer">
          {m[2] ?? m[4]}
        </a>
      )
    }
    last = m.index + m[0].length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

/** Só o markdown que os dois documentos usam: títulos, parágrafos, listas, negrito e links. */
function render(source: string): ReactNode[] {
  return source.split(/\n{2,}/).map((block, i) => {
    if (block.startsWith('## ')) return <h3 key={i} className="t-h3">{block.slice(3)}</h3>
    if (block.startsWith('# ')) return null // o título já está no topo do cartão
    if (block.startsWith('_')) return <p key={i} className="t-caption c-secondary">{block.replace(/^_|_$/g, '')}</p>
    if (block.startsWith('- ')) {
      return (
        <ul key={i} className="t-body">
          {block.split('\n').map((line, n) => (
            <li key={n}>{inline(line.slice(2))}</li>
          ))}
        </ul>
      )
    }
    return <p key={i} className="t-body">{inline(block)}</p>
  })
}

function LegalModal({ doc, onClose }: { doc: LegalDocument; onClose: () => void }): ReactNode {
  const { t } = useI18n()
  const id = useId()
  const content = useMemo(() => render(sourceFor(doc, getLocale())), [doc])
  return (
    <Modal labelledBy={id} className="legal-card" onClose={onClose}>
      <h2 id={id} className="t-h2">
        {t(`legal.${doc}`)}
      </h2>
      {/* Área rolável alcançável pelo teclado. */}
      <div className="legal-text" tabIndex={0} role="region" aria-labelledby={id}>
        {content}
      </div>
      <button className="btn btn-primary" onClick={onClose}>
        {t('legal.close')}
      </button>
    </Modal>
  )
}

/** Abre os termos ou a política num cartão do app. */
export function useLegal(): { openLegal: (doc: LegalDocument) => void; legalModal: ReactNode } {
  const [doc, setDoc] = useState<LegalDocument | null>(null)
  return { openLegal: setDoc, legalModal: doc && <LegalModal doc={doc} onClose={() => setDoc(null)} /> }
}
