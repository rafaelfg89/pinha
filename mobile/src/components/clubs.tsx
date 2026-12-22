import { BookOpen, Check, ChevronRight, Users } from 'lucide-react-native'
import type { ReactNode } from 'react'
import { Image, Pressable, StyleSheet, Text, TextInput, View, type ImageSourcePropType, type TextInputProps } from 'react-native'
import { ART, AVATARS } from '@/brand/assets'
import { BookCover } from '@/components/BookCover'
import type { ClubSummary, Person, Post, ReactionKind, Stage } from '@/data/clubs'
import { intlLocale, useI18n } from '@/i18n'
import { fonts, minTouch, radius, type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

// Peças dos clubes (Figma "🧩 Componentes locais" › "v2 · Clubes de leitura"):
// v2/Avatar, v2/Cartão de clube, v2/Etapa e v2/Mensagem.

/** Avatar ilustrado (1 a 6). Sem foto: ninguém precisa moderar imagem. */
export function Avatar({ n, size = 40, ring }: { n: number; size?: number; ring?: string }) {
  const { c } = useTheme()
  const source = AVATARS[Math.min(Math.max(n, 1), 6) - 1] as ImageSourcePropType
  return (
    <Image
      source={source}
      accessible={false}
      style={{ width: size, height: size, borderRadius: size / 2, borderWidth: size >= 56 ? 3 : 2, borderColor: ring ?? c.card }}
    />
  )
}

/** Quem participa: até cinco avatares sobrepostos e a contagem. */
export function People({ people, label, color }: { people: Pick<Person, 'avatar' | 'publicId'>[]; label: string; color?: string }) {
  const { c } = useTheme()
  return (
    <View style={styles.people} accessible accessibilityLabel={label}>
      {people.slice(0, 5).map((p, i) => (
        <View key={p.publicId} style={{ marginLeft: i === 0 ? 0 : -8 }}>
          <Avatar n={p.avatar} size={28} />
        </View>
      ))}
      <Text style={[type.caption, { color: color ?? c.textSecondary, marginLeft: 8 }]}>{label}</Text>
    </View>
  )
}

/** A capa do livro do clube: a foto da busca de livros ou a capa gerada. */
export function ClubBookCover({ book, width, seed }: { book: { title: string; author: string | null; coverUrl: string | null } | null; width: number; seed: string }) {
  if (!book) return <BookCover title="" author={null} seed={seed} width={width} />
  return <BookCover title={book.title} author={book.author} seed={seed} width={width} imageUri={book.coverUrl} />
}

/** Um clube na lista (K01). */
export function ClubCard({ club, onPress }: { club: ClubSummary; onPress: () => void }) {
  const { t, locale } = useI18n()
  const { c } = useTheme()
  const meeting = club.nextMeetingAt
    ? new Date(club.nextMeetingAt).toLocaleString(intlLocale(locale), { weekday: 'long', hour: '2-digit', minute: '2-digit' })
    : null
  const waiting = club.membership !== 'active'
  const line = waiting
    ? t(club.membership === 'pending' ? 'clubs.card.pending' : 'clubs.card.waitlisted')
    : club.book
      ? club.stage
        ? t('clubs.card.bookStage', { title: club.book.title, from: club.stage.firstChapter, to: club.stage.lastChapter })
        : club.book.title
      : ''
  return (
    <Pressable
      accessibilityRole="button"
      onPress={waiting ? undefined : onPress}
      disabled={waiting}
      style={({ pressed }) => [styles.card, { backgroundColor: c.card, opacity: pressed ? 0.9 : 1 }]}
    >
      <ClubBookCover book={club.book} width={64} seed={club.id} />
      <View style={styles.cardInfo}>
        <Text style={[type.headline, { color: c.textPrimary }]} numberOfLines={2}>
          {club.name}
        </Text>
        {line ? <Text style={[type.caption, { color: c.textSecondary }]}>{line}</Text> : null}
        <Text style={[type.caption, { color: c.textSecondary }]}>{t('clubs.people', { count: club.members })}</Text>
        {meeting && !waiting ? (
          <View style={[styles.pill, { backgroundColor: c.emberSoft }]}>
            <Users size={14} color={c.emberText} />
            <Text style={[type.caption, { color: c.emberText }]}>{meeting.charAt(0).toUpperCase() + meeting.slice(1)}</Text>
          </View>
        ) : null}
      </View>
    </Pressable>
  )
}

/** Uma etapa do cronograma (v2/Etapa): concluída, a atual ou à frente. */
export function StageRow({ stage, done, detail, onPress }: { stage: Stage; done: boolean; detail: string; onPress: () => void }) {
  const { t } = useI18n()
  const { c } = useTheme()
  const current = stage.current
  const title = t('clubs.stage.chapters', { from: stage.firstChapter, to: stage.lastChapter })
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${detail}`}
      onPress={onPress}
      style={({ pressed }) => [
        styles.stage,
        { backgroundColor: current ? c.card : c.paper2, borderColor: current ? c.lineStrong : 'transparent', opacity: pressed ? 0.85 : 1 },
      ]}
    >
      <View style={[styles.mark, { backgroundColor: done ? c.sage : current ? c.ember : c.card, borderColor: c.lineSoft, borderWidth: done || current ? 0 : 1.5 }]}>
        {done ? <Check size={18} color={c.textPrimary} /> : current ? <BookOpen size={18} color={c.card} /> : <Text style={[type.callout, { color: c.textSecondary }]}>{stage.position}</Text>}
      </View>
      <View style={styles.stageText}>
        <Text style={[type.callout, { color: done || current ? c.textPrimary : c.textSecondary, fontFamily: fonts.uiBold }]}>{title}</Text>
        <Text style={[type.caption, { color: c.textSecondary }]}>{detail}</Text>
      </View>
      <ChevronRight size={20} color={current || done ? c.textPrimary : c.textDecorative} />
    </Pressable>
  )
}

const REACTIONS: ReactionKind[] = ['agree', 'love', 'hmm']

/** Uma mensagem da conversa (v2/Mensagem). Só texto; toque e segure abre as opções. */
export function Message({ post, onReact, onLongPress }: { post: Post; onReact: (kind: ReactionKind) => void; onLongPress: () => void }) {
  const { t, locale } = useI18n()
  const { c } = useTheme()
  const time = new Date(post.createdAt).toLocaleTimeString(intlLocale(locale), { hour: '2-digit', minute: '2-digit' })
  const mine = post.mine
  const creator = post.author.role !== 'member'
  return (
    <Pressable onLongPress={onLongPress} accessibilityHint={t('clubs.message.hint')} style={[styles.msg, mine && styles.msgMine]}>
      {!mine ? <Avatar n={post.author.avatar} size={32} /> : null}
      <View style={[styles.msgCol, mine && { alignItems: 'flex-end' }]}>
        <View style={styles.msgHead}>
          <Text style={[type.callout, { color: c.textPrimary }]}>{mine ? t('clubs.message.you') : post.author.displayName}</Text>
          {creator && !mine ? (
            <View style={[styles.badge, { backgroundColor: c.butter }]}>
              <Text style={[type.caption, { color: '#161513' }]}>{t(post.author.role === 'owner' ? 'clubs.role.owner' : 'clubs.role.moderator')}</Text>
            </View>
          ) : null}
          <Text style={[type.caption, { color: c.textDecorative }]}>{time}</Text>
        </View>
        <View
          style={[
            styles.bubble,
            { backgroundColor: mine ? c.ink : c.card, borderTopLeftRadius: mine ? 14 : 4, borderTopRightRadius: mine ? 4 : 14 },
          ]}
        >
          <Text selectable style={[type.body, { color: post.hidden ? c.textDecorative : mine ? c.onInk : c.textPrimary, fontStyle: post.hidden ? 'italic' : 'normal' }]}>
            {post.hidden ? t('clubs.message.hidden') : post.body}
          </Text>
        </View>
        {!post.hidden ? (
          <View style={styles.reactions}>
            {REACTIONS.map(kind => {
              const r = post.reactions.find(x => x.kind === kind)
              if (!r && mine) return null
              return (
                <Pressable
                  key={kind}
                  accessibilityRole="button"
                  accessibilityState={{ selected: !!r?.mine }}
                  onPress={() => onReact(kind)}
                  style={[styles.reaction, { backgroundColor: r?.mine ? c.ink : c.paper2 }]}
                >
                  <Text style={[type.caption, { color: r?.mine ? c.onInk : c.textPrimary }]}>{t(`clubs.reaction.${kind}`)}</Text>
                  {r ? <Text style={[type.caption, { color: r.mine ? c.onInk : c.textSecondary }]}>{r.count}</Text> : null}
                </Pressable>
              )
            })}
          </View>
        ) : null}
      </View>
    </Pressable>
  )
}

/** Arte com o título embaixo (clubes vazios, convite, avisos, encontro). */
export function ArtHero({ art, title, text, children }: { art: keyof typeof ART; title: string; text?: string; children?: ReactNode }) {
  const { c } = useTheme()
  return (
    <View style={styles.hero}>
      <Image source={ART[art]} accessible={false} style={[styles.heroArt, { backgroundColor: c.paper2 }]} resizeMode="cover" />
      <Text accessibilityRole="header" style={[type.title, { color: c.textPrimary }]}>
        {title}
      </Text>
      {text ? <Text style={[type.body, { color: c.textSecondary }]}>{text}</Text> : null}
      {children}
    </View>
  )
}

/** Campo de texto com rótulo e erro (mesmo desenho do cadastro de livro de papel). */
export function Field({ label, error, note, ...input }: TextInputProps & { label: string; error?: string | null; note?: string }) {
  const { c } = useTheme()
  return (
    <View style={styles.field}>
      <Text style={[type.callout, { color: c.textPrimary }]}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={c.textSecondary}
        {...input}
        style={[type.body, styles.input, input.multiline && styles.inputTall, { backgroundColor: c.card, borderColor: error ? c.danger : c.lineStrong, color: c.textPrimary }]}
      />
      {error ? <Text style={[type.caption, { color: c.danger }]}>{error}</Text> : note ? <Text style={[type.caption, { color: c.textSecondary }]}>{note}</Text> : null}
    </View>
  )
}

/** Escolha do avatar ilustrado (K14). */
export function AvatarPicker({ value, onChange, label }: { value: number; onChange: (n: number) => void; label: (n: number) => string }) {
  const { c } = useTheme()
  return (
    <View accessibilityRole="radiogroup" style={styles.avatars}>
      {AVATARS.map((_, i) => {
        const n = i + 1
        const on = n === value
        return (
          <Pressable key={n} accessibilityRole="radio" accessibilityLabel={label(n)} accessibilityState={{ checked: on }} onPress={() => onChange(n)} hitSlop={4}>
            <Avatar n={n} size={64} ring={on ? c.ember : c.paper} />
          </Pressable>
        )
      })}
    </View>
  )
}

const styles = StyleSheet.create({
  field: { gap: 6 },
  input: { minHeight: minTouch + 4, borderWidth: 1.5, borderRadius: radius.sm, paddingHorizontal: 14, paddingVertical: 10 },
  inputTall: { minHeight: 96, textAlignVertical: 'top' },
  avatars: { flexDirection: 'row', flexWrap: 'wrap', gap: 14 },
  people: { flexDirection: 'row', alignItems: 'center' },
  card: { flexDirection: 'row', gap: 14, padding: 14, borderRadius: 14 },
  cardInfo: { flex: 1, gap: 4 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.full, marginTop: 2 },
  stage: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingVertical: 14, borderRadius: 12, borderWidth: 1.5 },
  mark: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  stageText: { flex: 1, gap: 2 },
  msg: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  msgMine: { justifyContent: 'flex-end' },
  msgCol: { flexShrink: 1, maxWidth: '85%', gap: 6 },
  msgHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  badge: { paddingHorizontal: 8, paddingVertical: 1, borderRadius: radius.full },
  bubble: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 14 },
  reactions: { flexDirection: 'row', gap: 6, flexWrap: 'wrap' },
  reaction: { flexDirection: 'row', gap: 4, paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.full },
  hero: { gap: 12 },
  heroArt: { width: '100%', aspectRatio: 1.15, borderRadius: 20 },
})
