import { useEffect, useState, type ReactNode } from 'react'
import { BookOpen, Check, ChevronRight, Lock } from 'lucide-react'
import { AVATAR_COUNT, type Post, type ReactionKind, type Stage } from '@shared/clubs'
import { BookCover } from './BookCover'
import { useI18n } from '../i18n'
import avatar1 from '../assets/avatars/avatar-1.webp'
import avatar2 from '../assets/avatars/avatar-2.webp'
import avatar3 from '../assets/avatars/avatar-3.webp'
import avatar4 from '../assets/avatars/avatar-4.webp'
import avatar5 from '../assets/avatars/avatar-5.webp'
import avatar6 from '../assets/avatars/avatar-6.webp'

// Peças dos clubes no Windows (Figma › WK1, WK2): retratos, capa, etapa e mensagem.

const AVATARS = [avatar1, avatar2, avatar3, avatar4, avatar5, avatar6]

export const avatarUrl = (n: number): string => AVATARS[(Math.max(1, Math.min(AVATAR_COUNT, n)) - 1) % AVATARS.length]

/** Retrato desenhado que a pessoa escolheu. O nome sempre aparece ao lado, em texto. */
export function ClubAvatar({ avatar, size }: { avatar: number; size: number }): ReactNode {
  return <img className="club-avatar" src={avatarUrl(avatar)} alt="" width={size} height={size} draggable={false} style={{ borderWidth: size >= 56 ? 3 : 2 }} />
}

/** Retratos sobrepostos e quantas pessoas são. */
export function People({ people, count, size = 28, max = 5 }: { people: { publicId: string; avatar: number }[]; count: number; size?: number; max?: number }): ReactNode {
  const { t } = useI18n()
  return (
    <span className="club-people">
      <span className="club-people-faces" aria-hidden>
        {people.slice(0, max).map((p) => (
          <ClubAvatar key={p.publicId} avatar={p.avatar} size={size} />
        ))}
      </span>
      <span className="t-caption c-secondary">{t('clubs.people', { count })}</span>
    </span>
  )
}

/** Capa do livro do clube. Sem capa (ou sem internet), a capa de papel com o título. */
export function ClubBookCover({ book, width }: { book: { title: string; author: string | null; coverUrl: string | null }; width: number }): ReactNode {
  const [cover, setCover] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    setCover(null)
    if (book.coverUrl) void window.folio.clubs.cover(book.coverUrl).then((url) => alive && setCover(url))
    return () => {
      alive = false
    }
  }, [book.coverUrl])
  return <BookCover doc={{ id: book.title, title: book.title, author: book.author, cover, missing: false }} width={width} />
}

export type StageState = 'done' | 'current' | 'upcoming'

export function stageState(stage: Stage, stages: Stage[]): StageState {
  if (stage.current) return 'current'
  const current = stages.find((s) => s.current)
  if (current) return stage.position < current.position ? 'done' : 'upcoming'
  return 'done'
}

/** Linha do cronograma (Figma › v2/Etapa): feita, atual ou à frente. */
export function StageRow({ stage, state, due, onClick, selected, locked }: { stage: Stage; state: StageState; due: string; onClick: () => void; selected?: boolean; locked?: boolean }): ReactNode {
  const { t } = useI18n()
  const label = t('clubs.stage.chapters', { from: stage.firstChapter, to: stage.lastChapter })
  return (
    <button className={`stage-row ${state} ${selected || state === 'current' ? 'strong' : ''}`} aria-current={selected ? 'true' : undefined} onClick={onClick}>
      <span className="stage-badge" aria-hidden>
        {state === 'done' ? <Check strokeWidth={2.5} /> : state === 'current' ? <BookOpen strokeWidth={2} /> : locked ? <Lock strokeWidth={2} /> : stage.position}
      </span>
      <span className="col" style={{ minWidth: 0, flex: 1 }}>
        <span className="stage-title ellipsis">{label}</span>
        <span className="t-caption c-secondary ellipsis">
          {state === 'done' ? `${t('clubs.stage.done')} · ` : state === 'current' ? `${t('clubs.stage.current')} · ` : ''}
          {t('clubs.stage.due', { due })}
        </span>
      </span>
      <ChevronRight className="stage-chevron" strokeWidth={2} aria-hidden />
    </button>
  )
}

const REACTION_ORDER: ReactionKind[] = ['agree', 'love', 'hmm']

/** Uma mensagem da conversa (Figma › v2/Mensagem). O botão direito abre as opções. */
export function MessageBubble({
  post,
  time,
  onReact,
  onOptions
}: {
  post: Post
  time: string
  onReact: (kind: ReactionKind) => void
  onOptions: (post: Post) => void
}): ReactNode {
  const { t } = useI18n()
  const name = post.mine ? t('clubs.message.you') : post.author.displayName
  const role = post.author.role === 'owner' ? t('clubs.role.owner') : post.author.role === 'moderator' ? t('clubs.role.moderator') : null
  return (
    <article
      className={`message ${post.mine ? 'mine' : ''}`}
      aria-label={post.mine ? t('clubs.message.yours') : t('clubs.message.of', { name })}
      onContextMenu={(e) => {
        e.preventDefault()
        onOptions(post)
      }}
    >
      {!post.mine && <ClubAvatar avatar={post.author.avatar} size={32} />}
      <div className="message-body">
        <header className="row" style={{ gap: 8 }}>
          <span className="t-label" style={{ fontWeight: 700 }}>
            {name}
          </span>
          {role && <span className="message-role">{role}</span>}
          <span className="t-caption c-secondary tabular">{time}</span>
        </header>
        <p className={`message-text ${post.hidden ? 'hidden' : ''}`}>
          {post.hidden ? t('clubs.message.hidden') : post.body}
        </p>
        {!post.hidden && (
          <div className="message-reactions">
            {REACTION_ORDER.map((kind) => {
              const r = post.reactions.find((x) => x.kind === kind)
              const label = t(`clubs.reaction.${kind}`)
              if (post.mine && !r?.count) return null
              return (
                <button
                  key={kind}
                  className={`reaction ${r?.mine ? 'on' : ''} ${r?.count ? '' : 'zero'}`}
                  aria-pressed={!!r?.mine}
                  aria-label={t('clubs.message.react', { label })}
                  disabled={post.mine}
                  onClick={() => onReact(kind)}
                >
                  {label}
                  {r?.count ? <span className="tabular"> {r.count}</span> : null}
                </button>
              )
            })}
            <button className="reaction more" aria-label={t('clubs.message.options')} onClick={() => onOptions(post)}>
              ···
            </button>
          </div>
        )}
      </div>
    </article>
  )
}

/** Arte, título e texto: clube vazio, fora da conta, convite. */
export function ArtHero({ art, title, text, children }: { art: string; title: string; text?: string; children?: ReactNode }): ReactNode {
  return (
    <div className="club-hero">
      <img className="art" src={art} alt="" width={220} height={220} draggable={false} />
      {title && <h2 className="t-h2">{title}</h2>}
      {text && <p className="t-body c-secondary">{text}</p>}
      {children && <div className="row" style={{ gap: 12, flexWrap: 'wrap', justifyContent: 'center' }}>{children}</div>}
    </div>
  )
}

