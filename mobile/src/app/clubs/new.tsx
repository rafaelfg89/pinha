import { router } from 'expo-router'
import { Minus, Plus, X } from 'lucide-react-native'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { BookSearch } from '@/components/BookSearch'
import { BookCover } from '@/components/BookCover'
import { Button } from '@/components/Button'
import { Field } from '@/components/clubs'
import { IconButton } from '@/components/IconButton'
import { OptionGroup } from '@/components/OptionGroup'
import { useToast } from '@/components/Toast'
import { Chip } from '@/components/ui'
import { useAccount } from '@/data/account'
import { clubErrorKey, createClub, getProfile, splitSchedule } from '@/data/clubs'
import { coverUrl, type BookMatch } from '@/lib/bookLookup'
import { intlLocale, useI18n } from '@/i18n'
import { READABLE_WIDTH, useWindowLayout } from '@/theme/layout'
import { radius, type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

const CADENCES = [7, 14] as const

// Figma "Clubes de leitura" › K04 Novo clube e K05 Cronograma.
// Só quem assina a Pinha Cloud chega aqui (o botão só aparece para quem tem).
export default function NewClubScreen() {
  const { t, locale } = useI18n()
  const { c } = useTheme()
  const { gutter } = useWindowLayout()
  const toast = useToast()
  const { account } = useAccount()
  const [step, setStep] = useState<'book' | 'schedule'>('book')
  const [name, setName] = useState('')
  const [about, setAbout] = useState('')
  const [policy, setPolicy] = useState<'invite' | 'approval'>('invite')
  const [book, setBook] = useState<BookMatch | null>(null)
  const [chapters, setChapters] = useState('')
  const [stages, setStages] = useState(4)
  const [every, setEvery] = useState<(typeof CADENCES)[number]>(7)
  const [errors, setErrors] = useState<{ name?: boolean; book?: boolean; chapters?: boolean }>({})
  const [saving, setSaving] = useState(false)

  // Sem perfil nos clubes, primeiro o perfil e os combinados; depois volta para cá.
  useEffect(() => {
    getProfile()
      .then(p => {
        if (!p) router.replace({ pathname: '/clubs/profile', params: { next: '/clubs/new' } })
      })
      .catch(() => undefined)
  }, [])

  const total = parseInt(chapters, 10) || 0
  const plan = useMemo(() => (total ? splitSchedule(total, stages, new Date(), every) : []), [total, stages, every])
  const fmtDay = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(intlLocale(locale), { day: 'numeric', month: 'short' })

  if (account && account.cloud.mode !== 'full') {
    // Chegou aqui por um link antigo: sem a assinatura, só volta.
    return null
  }

  const next = () => {
    const e = { name: name.trim().length < 3, book: !book, chapters: total < 1 || total > 500 }
    setErrors(e)
    if (!e.name && !e.book && !e.chapters) {
      setStages(s => Math.min(s, total))
      setStep('schedule')
    }
  }

  const create = async () => {
    if (!book) return
    setSaving(true)
    try {
      const { clubId } = await createClub({
        name: name.trim(),
        about: about.trim() || null,
        joinPolicy: policy,
        book: { title: book.title, author: book.author, isbn: book.isbn, coverUrl: book.coverId ? coverUrl(book.coverId, 'M') : null, chapters: total },
        stages: plan,
      })
      router.replace({ pathname: '/clubs/[id]', params: { id: clubId } })
    } catch (e) {
      toast({ message: t(clubErrorKey(e)) })
    } finally {
      setSaving(false)
    }
  }

  return (
    <SafeAreaView edges={['top', 'left', 'right', 'bottom']} style={[styles.root, { backgroundColor: c.paper }]}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.root}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.content, { paddingHorizontal: gutter, maxWidth: READABLE_WIDTH }]}>
          <View style={styles.top}>
            <IconButton accessibilityLabel={t('common.close')} icon={<X size={24} color={c.textPrimary} />} onPress={() => (step === 'schedule' ? setStep('book') : router.back())} />
            <Text style={[type.caption, { color: c.textSecondary }]}>{t('clubs.new.step', { n: step === 'book' ? 1 : 2 })}</Text>
          </View>

          {step === 'book' ? (
            <>
              <Text accessibilityRole="header" style={[type.largeTitle, { color: c.textPrimary }]}>
                {t('clubs.new.title')}
              </Text>
              <Field
                label={t('clubs.new.name')}
                value={name}
                onChangeText={v => {
                  setName(v)
                  setErrors(x => ({ ...x, name: false }))
                }}
                maxLength={60}
                placeholder={t('clubs.new.namePlaceholder')}
                error={errors.name ? t('clubs.new.nameError') : null}
              />
              <Field label={t('clubs.new.about')} value={about} onChangeText={setAbout} maxLength={280} multiline placeholder={t('clubs.new.aboutPlaceholder')} />

              <Text style={[type.callout, { color: c.textPrimary }]}>{t('clubs.new.book')}</Text>
              {book ? (
                <View style={[styles.picked, { backgroundColor: c.card }]}>
                  <BookCover title={book.title} author={book.author} seed={book.id} width={56} imageUri={book.coverId ? coverUrl(book.coverId, 'M') : null} />
                  <View style={styles.flex}>
                    <Text style={[type.headline, { color: c.textPrimary }]}>{book.title}</Text>
                    {book.author ? <Text style={[type.caption, { color: c.textSecondary }]}>{book.author}</Text> : null}
                  </View>
                  <Button label={t('clubs.new.change')} variant="ghost" arrow={false} onPress={() => setBook(null)} />
                </View>
              ) : (
                <>
                  <BookSearch
                    onPick={m => {
                      setBook(m)
                      setErrors(x => ({ ...x, book: false }))
                    }}
                  />
                  {errors.book ? <Text style={[type.caption, { color: c.danger }]}>{t('clubs.new.bookError')}</Text> : null}
                </>
              )}
              <Field
                label={t('clubs.new.chapters')}
                value={chapters}
                onChangeText={v => {
                  setChapters(v.replace(/\D/g, '').slice(0, 3))
                  setErrors(x => ({ ...x, chapters: false }))
                }}
                keyboardType="number-pad"
                placeholder="24"
                error={errors.chapters ? t('clubs.new.chaptersError') : null}
                note={t('clubs.new.chaptersNote')}
              />
              <OptionGroup
                label={t('clubs.new.policy')}
                value={policy}
                onChange={setPolicy}
                options={[
                  { id: 'invite', label: t('clubs.new.policy.invite') },
                  { id: 'approval', label: t('clubs.new.policy.approval') },
                ]}
              />
              <Button label={t('clubs.continue')} onPress={next} />
            </>
          ) : (
            <>
              <Text accessibilityRole="header" style={[type.largeTitle, { color: c.textPrimary }]}>
                {t('clubs.new.scheduleTitle')}
              </Text>
              <Text style={[type.body, { color: c.textSecondary }]}>{t('clubs.new.scheduleText', { count: total })}</Text>
              <View style={[styles.row, { backgroundColor: c.card }]}>
                <Text style={[type.body, styles.flex, { color: c.textPrimary }]}>{t('clubs.new.stages', { count: stages })}</Text>
                <Step label={t('clubs.new.fewer')} onPress={() => setStages(s => Math.max(1, s - 1))} icon={<Minus size={18} color={c.textPrimary} />} />
                <Step label={t('clubs.new.more')} onPress={() => setStages(s => Math.min(30, total, s + 1))} icon={<Plus size={18} color={c.textPrimary} />} />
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
              <Button label={saving ? t('common.loading') : t('clubs.new.create')} disabled={saving} onPress={() => void create()} />
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}

function Step({ label, onPress, icon }: { label: string; onPress: () => void; icon: ReactNode }) {
  const { c } = useTheme()
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={6} style={[styles.step, { backgroundColor: c.paper2 }]}>
      {icon}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  content: { flexGrow: 1, gap: 14, paddingBottom: 32, width: '100%', alignSelf: 'center' },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginHorizontal: -8, paddingRight: 8 },
  picked: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 14, borderRadius: 14 },
  step: { width: 40, height: 40, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center' },
  chips: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  stage: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12, borderRadius: 12 },
  n: { width: 22, textAlign: 'center' },
})
