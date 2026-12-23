import { Check, ChevronDown, ChevronUp, Globe, KeyRound, Minus, Plus, ShoppingBag, Trash2, UserCheck, UserRound, type LucideIcon } from 'lucide-react-native'
import { useMemo, useState, type ReactNode } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { BookSearch } from '@/components/BookSearch'
import { Button } from '@/components/Button'
import { ClubBookCover, Field } from '@/components/clubs'
import { IconButton } from '@/components/IconButton'
import { Chip, Toggle } from '@/components/ui'
import { safeExternalUrl, splitSchedule, type BookChoice, type JoinPolicy, type LinkInput } from '@/data/clubs'
import { displayHost, storeOf } from '@/lib/bookStores'
import { coverUrl, type BookMatch } from '@/lib/bookLookup'
import { intlLocale, useI18n } from '@/i18n'
import { minTouch, radius, type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

// Peças das telas de quem cria e cuida do clube (Figma "Clubes de leitura" › K20 a K27):
// quem participa, interruptor com explicação, livros da fila, cronograma e onde comprar.

/** O livro escolhido na busca, no formato que o clube guarda. */
export const choiceOf = (m: BookMatch): BookChoice => ({
  title: m.title,
  author: m.author,
  isbn: m.isbn,
  coverUrl: m.coverId ? coverUrl(m.coverId, 'M') : null,
})

// ---------- Quem participa ----------

const ACCESS: { id: JoinPolicy; icon: LucideIcon }[] = [
  { id: 'open', icon: Globe },
  { id: 'invite', icon: KeyRound },
  { id: 'approval', icon: UserCheck },
]

/** Aberto, Por convite ou Com aprovação (v2/Opção de acesso). */
export function AccessPicker({ value, onChange }: { value: JoinPolicy; onChange: (v: JoinPolicy) => void }) {
  const { t } = useI18n()
  const { c } = useTheme()
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={t('clubs.access.title')} style={styles.stack}>
      {ACCESS.map(({ id, icon: Icon }) => {
        const on = value === id
        return (
          <Pressable
            key={id}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            accessibilityLabel={`${t(`clubs.access.${id}`)}. ${t(`clubs.access.${id}.detail`)}`}
            onPress={() => onChange(id)}
            style={[styles.option, { backgroundColor: c.card, borderColor: on ? c.lineStrong : 'transparent' }]}
          >
            <Icon size={22} color={c.textPrimary} />
            <View style={styles.flex}>
              <Text style={[type.headline, { color: c.textPrimary }]}>{t(`clubs.access.${id}`)}</Text>
              <Text style={[type.caption, { color: c.textSecondary }]}>{t(`clubs.access.${id}.detail`)}</Text>
            </View>
            <View style={[styles.radio, { borderColor: on ? c.ember : c.lineSoft, borderWidth: on ? 7 : 2 }]} />
          </Pressable>
        )
      })}
    </View>
  )
}

/** Ajuste ligado ou desligado com uma explicação curta (v2/Linha com interruptor). */
export function SwitchRow({ title, detail, value, onValueChange }: { title: string; detail?: string; value: boolean; onValueChange: (v: boolean) => void }) {
  const { c } = useTheme()
  return (
    <View style={[styles.switchRow, { backgroundColor: c.card }]}>
      <View style={styles.flex}>
        <Text style={[type.headline, { color: c.textPrimary }]}>{title}</Text>
        {detail ? <Text style={[type.caption, { color: c.textSecondary }]}>{detail}</Text> : null}
      </View>
      <Toggle value={value} onValueChange={onValueChange} label={title} />
    </View>
  )
}

/** Caixa de "combinei as regras", com o texto inteiro tocável. */
export function CheckRow({ label, value, onValueChange }: { label: string; value: boolean; onValueChange: (v: boolean) => void }) {
  const { c } = useTheme()
  return (
    <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: value }} accessibilityLabel={label} onPress={() => onValueChange(!value)} style={styles.check}>
      <View style={[styles.box, { borderColor: c.lineStrong, backgroundColor: value ? c.ink : 'transparent' }]}>{value ? <Check size={16} color={c.onInk} /> : null}</View>
      <Text style={[type.body, styles.flex, { color: c.textPrimary }]}>{label}</Text>
    </Pressable>
  )
}

// ---------- Livros ----------

/** Um livro numa linha (v2/Linha de livro): capa, título, detalhe e o que vier à direita. */
export function BookRow({ book, seed, detail, right }: { book: BookChoice; seed: string; detail?: string | null; right?: ReactNode }) {
  const { c } = useTheme()
  return (
    <View style={[styles.bookRow, { backgroundColor: c.card }]}>
      <ClubBookCover book={{ title: book.title, author: book.author ?? null, coverUrl: book.coverUrl ?? null }} width={44} seed={seed} />
      <View style={styles.flex}>
        <Text style={[type.headline, { color: c.textPrimary }]}>{book.title}</Text>
        {detail ?? book.author ? <Text style={[type.caption, { color: c.textSecondary }]}>{detail ?? book.author}</Text> : null}
      </View>
      {right}
    </View>
  )
}

/**
 * A fila dos próximos livros: subir, descer, tirar e acrescentar pela mesma
 * busca do livro atual. Quem chama decide quando salvar.
 */
export function UpcomingEditor({ books, onChange, max = 10 }: { books: BookChoice[]; onChange: (books: BookChoice[]) => void; max?: number }) {
  const { t } = useI18n()
  const { c } = useTheme()
  const [adding, setAdding] = useState(false)
  const move = (i: number, by: -1 | 1) => {
    const next = [...books]
    const [b] = next.splice(i, 1)
    next.splice(i + by, 0, b)
    onChange(next)
  }
  return (
    <View style={styles.stack}>
      {books.map((b, i) => (
        <BookRow
          key={`${b.title}-${i}`}
          book={b}
          seed={`${b.title}-${i}`}
          right={
            <View style={styles.actions}>
              {i > 0 ? <IconButton accessibilityLabel={t('clubs.books.up', { title: b.title })} icon={<ChevronUp size={20} color={c.textPrimary} />} onPress={() => move(i, -1)} /> : null}
              {i < books.length - 1 ? <IconButton accessibilityLabel={t('clubs.books.down', { title: b.title })} icon={<ChevronDown size={20} color={c.textPrimary} />} onPress={() => move(i, 1)} /> : null}
              <IconButton accessibilityLabel={t('clubs.books.remove', { title: b.title })} icon={<Trash2 size={20} color={c.textPrimary} />} onPress={() => onChange(books.filter((_, j) => j !== i))} />
            </View>
          }
        />
      ))}
      {adding ? (
        <>
          <BookSearch
            onPick={m => {
              onChange([...books, choiceOf(m)])
              setAdding(false)
            }}
          />
          <Button label={t('common.notNow')} variant="ghost" arrow={false} onPress={() => setAdding(false)} />
        </>
      ) : books.length < max ? (
        <AddRow label={t('clubs.books.add')} onPress={() => setAdding(true)} />
      ) : null}
    </View>
  )
}

/** "+ Adicionar ..." em laranja, como "Adicionar etapa" no Figma. */
export function AddRow({ label, onPress }: { label: string; onPress: () => void }) {
  const { c } = useTheme()
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={styles.add}>
      <Plus size={20} color={c.emberText} />
      <Text style={[type.button, { color: c.emberText }]}>{label}</Text>
    </Pressable>
  )
}

// ---------- Cronograma ----------

const CADENCES = [7, 14] as const

/** O ritmo combinado: quantas etapas e de quanto em quanto tempo. */
export function useSchedule(total: number) {
  const [stages, setStages] = useState(4)
  const [every, setEvery] = useState<(typeof CADENCES)[number]>(7)
  const plan = useMemo(() => (total ? splitSchedule(total, stages, new Date(), every) : []), [total, stages, every])
  return { plan, stages: Math.min(stages, Math.max(1, total)), setStages, every, setEvery }
}

export function ScheduleEditor({ total, schedule }: { total: number; schedule: ReturnType<typeof useSchedule> }) {
  const { t, locale } = useI18n()
  const { c } = useTheme()
  const { plan, stages, setStages, every, setEvery } = schedule
  const fmtDay = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(intlLocale(locale), { day: 'numeric', month: 'short' })
  return (
    <View style={styles.stack}>
      <View style={[styles.counter, { backgroundColor: c.card }]}>
        <Text style={[type.body, styles.flex, { color: c.textPrimary }]}>{t('clubs.new.stages', { count: stages })}</Text>
        <Stepper label={t('clubs.new.fewer')} onPress={() => setStages(Math.max(1, stages - 1))} icon={<Minus size={18} color={c.textPrimary} />} />
        <Stepper label={t('clubs.new.more')} onPress={() => setStages(Math.min(30, total, stages + 1))} icon={<Plus size={18} color={c.textPrimary} />} />
      </View>
      <View style={styles.chips}>
        {CADENCES.map(d => (
          <Chip key={d} label={t(`clubs.new.every${d}`)} selected={every === d} onPress={() => setEvery(d)} />
        ))}
      </View>
      {plan.map((s, i) => (
        <View key={s.firstChapter} style={[styles.stage, { backgroundColor: c.card }]}>
          <Text style={[type.hand, styles.n, { color: c.emberText }]}>{i + 1}</Text>
          <Text style={[type.body, styles.flex, { color: c.textPrimary }]}>{t('clubs.stage.chapters', { from: s.firstChapter, to: s.lastChapter })}</Text>
          <Text style={[type.caption, { color: c.textSecondary }]}>{fmtDay(s.dueOn)}</Text>
        </View>
      ))}
    </View>
  )
}

function Stepper({ label, onPress, icon }: { label: string; onPress: () => void; icon: ReactNode }) {
  const { c } = useTheme()
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={6} style={[styles.step, { backgroundColor: c.paper2 }]}>
      {icon}
    </Pressable>
  )
}

/** Capítulos digitados, só números, até 500. */
export const chaptersOf = (text: string) => parseInt(text, 10) || 0

// ---------- Onde comprar ----------

/**
 * O título do botão como quem participa vai ver: o nome da livraria conhecida
 * ou o de quem criou o clube. O rótulo digitado nunca vai para o botão.
 */
export function useBuyTitle() {
  const { t } = useI18n()
  return (url: string, ownerName: string | null, store?: string | null) => {
    const name = store === undefined ? storeOf(url) : store
    if (name) return t('clubs.buy.store', { store: name })
    return ownerName ? t('clubs.buy.creator', { name: ownerName }) : t('clubs.buy.page')
  }
}

/** A prévia do botão de compra (v2/Link de compra): nome, endereço e a ação à direita. */
export function LinkRow({ url, partnership, ownerName, right }: { url: string; partnership: boolean; ownerName: string | null; right?: ReactNode }) {
  const { t } = useI18n()
  const { c } = useTheme()
  const title = useBuyTitle()(url, ownerName)
  const host = displayHost(url)
  const Icon = storeOf(url) ? ShoppingBag : UserRound
  return (
    <View style={[styles.linkRow, { backgroundColor: c.card }]}>
      <Icon size={22} color={c.textPrimary} />
      <View style={styles.flex}>
        <Text style={[type.headline, { color: c.textPrimary }]}>{title}</Text>
        <Text numberOfLines={1} style={[type.caption, { color: c.textSecondary }]}>
          {partnership ? `${host} · ${t('clubs.buy.partner')}` : host}
        </Text>
      </View>
      {right}
    </View>
  )
}

/**
 * Até três lugares para comprar o livro atual. O endereço passa pela mesma
 * conferência de quando o link abre (https de domínio de verdade); o servidor
 * confere de novo e recusa encurtador.
 */
export function LinksEditor({ links, onChange, ownerName }: { links: LinkInput[]; onChange: (links: LinkInput[]) => void; ownerName: string | null }) {
  const { t } = useI18n()
  const { c } = useTheme()
  const [url, setUrl] = useState('')
  const [partnership, setPartnership] = useState(false)
  const [error, setError] = useState(false)
  const full = links.length >= 3
  const add = () => {
    const clean = safeExternalUrl(url.trim())
    if (!clean) return setError(true)
    onChange([...links, { url: clean, partnership }])
    setUrl('')
    setPartnership(false)
  }
  return (
    <View style={styles.stack}>
      {links.map((l, i) => (
        <LinkRow
          key={`${l.url}-${i}`}
          url={l.url}
          partnership={l.partnership}
          ownerName={ownerName}
          right={
            <IconButton
              accessibilityLabel={t('clubs.links.remove', { host: displayHost(l.url) })}
              icon={<Trash2 size={20} color={c.textPrimary} />}
              onPress={() => onChange(links.filter((_, j) => j !== i))}
            />
          }
        />
      ))}
      {full ? (
        <Text style={[type.caption, { color: c.textSecondary }]}>{t('clubs.links.full')}</Text>
      ) : (
        <>
          <Field
            label={t('clubs.links.address')}
            value={url}
            onChangeText={v => {
              setUrl(v)
              setError(false)
            }}
            placeholder="https://"
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            error={error ? t('clubs.links.invalid') : null}
            note={t('clubs.links.addressNote')}
          />
          <SwitchRow title={t('clubs.links.partner')} detail={t('clubs.links.partnerNote')} value={partnership} onValueChange={setPartnership} />
          <AddRow label={t('clubs.links.add')} onPress={add} />
        </>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  stack: { gap: 10 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 14, borderRadius: 12, borderWidth: 1.5, minHeight: minTouch },
  radio: { width: 22, height: 22, borderRadius: 11 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 14, borderRadius: 12, minHeight: minTouch },
  check: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: minTouch },
  box: { width: 24, height: 24, borderRadius: 4, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  bookRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 12 },
  actions: { flexDirection: 'row', alignItems: 'center' },
  add: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: minTouch, alignSelf: 'flex-start' },
  counter: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 14, borderRadius: 14 },
  step: { width: 40, height: 40, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center' },
  chips: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  stage: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12, borderRadius: 12 },
  n: { width: 22, textAlign: 'center' },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 16, paddingRight: 4, paddingVertical: 12, borderRadius: 12, minHeight: minTouch },
})
