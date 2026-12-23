import { router } from 'expo-router'
import { ChevronLeft, X } from 'lucide-react-native'
import { useEffect, useState } from 'react'
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { BookSearch } from '@/components/BookSearch'
import { Button } from '@/components/Button'
import { AccessPicker, BookRow, chaptersOf, CheckRow, choiceOf, LinksEditor, ScheduleEditor, SwitchRow, UpcomingEditor, useSchedule } from '@/components/clubSetup'
import { Field } from '@/components/clubs'
import { IconButton } from '@/components/IconButton'
import { useToast } from '@/components/Toast'
import { useAccount } from '@/data/account'
import { clubErrorKey, createClub, getProfile, type BookChoice, type JoinPolicy, type LinkInput } from '@/data/clubs'
import { useI18n } from '@/i18n'
import { READABLE_WIDTH, useWindowLayout } from '@/theme/layout'
import { type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

type Step = 1 | 2 | 3 | 4 | 5

// Figma "Clubes de leitura" › K20 a K24: nome e sobre, livros (o atual e a fila),
// cronograma, quem participa (e a busca) e onde comprar. Tudo vai ao servidor de uma vez.
// Só quem assina a Pinha Cloud chega aqui (o botão só aparece para quem tem).
export default function NewClubScreen() {
  const { t } = useI18n()
  const { c } = useTheme()
  const { gutter } = useWindowLayout()
  const toast = useToast()
  const { account } = useAccount()
  const [step, setStep] = useState<Step>(1)
  const [name, setName] = useState('')
  const [about, setAbout] = useState('')
  const [book, setBook] = useState<BookChoice | null>(null)
  const [chapters, setChapters] = useState('')
  const [upcoming, setUpcoming] = useState<BookChoice[]>([])
  const [policy, setPolicy] = useState<JoinPolicy>('invite')
  const [listed, setListed] = useState(false)
  const [agreed, setAgreed] = useState(false)
  const [links, setLinks] = useState<LinkInput[]>([])
  const [ownerName, setOwnerName] = useState<string | null>(null)
  const [errors, setErrors] = useState<{ name?: boolean; book?: boolean; chapters?: boolean; rules?: boolean }>({})
  const [saving, setSaving] = useState(false)
  const total = chaptersOf(chapters)
  const schedule = useSchedule(total)

  // Sem perfil nos clubes, primeiro o perfil e os combinados; depois volta para cá.
  useEffect(() => {
    getProfile()
      .then(p => {
        if (!p) router.replace({ pathname: '/clubs/profile', params: { next: '/clubs/new' } })
        else setOwnerName(p.displayName)
      })
      .catch(() => undefined)
  }, [])

  if (account && account.cloud.mode !== 'full') {
    // Chegou aqui por um link antigo: sem a assinatura, só volta.
    return null
  }

  const next = () => {
    if (step === 1) {
      const bad = name.trim().length < 3
      setErrors({ name: bad })
      if (!bad) setStep(2)
    } else if (step === 2) {
      const e = { book: !book, chapters: total < 1 || total > 500 }
      setErrors(e)
      if (!e.book && !e.chapters) setStep(3)
    } else if (step === 3) setStep(4)
    else if (step === 4) {
      setErrors({ rules: !agreed })
      if (agreed) setStep(5)
    }
  }

  const back = () => (step === 1 ? router.back() : setStep((step - 1) as Step))

  const create = async (withLinks: boolean) => {
    if (!book) return
    setSaving(true)
    try {
      const { clubId } = await createClub({
        name: name.trim(),
        about: about.trim() || null,
        joinPolicy: policy,
        listed,
        book: { ...book, chapters: total },
        stages: schedule.plan,
        upcoming,
        links: withLinks ? links : [],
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
            <IconButton
              accessibilityLabel={step === 1 ? t('common.close') : t('common.back')}
              icon={step === 1 ? <X size={24} color={c.textPrimary} /> : <ChevronLeft size={26} color={c.textPrimary} />}
              onPress={back}
            />
            <Text style={[type.caption, { color: c.textSecondary }]}>{t('clubs.new.step', { n: step })}</Text>
          </View>

          {step === 1 ? (
            <>
              <Title text={t('clubs.new.title')} />
              <Field
                label={t('clubs.new.name')}
                value={name}
                onChangeText={v => {
                  setName(v)
                  setErrors({})
                }}
                maxLength={60}
                placeholder={t('clubs.new.namePlaceholder')}
                error={errors.name ? t('clubs.new.nameError') : null}
                note={t('clubs.new.nameNote')}
              />
              <Field label={t('clubs.new.about')} value={about} onChangeText={setAbout} maxLength={280} multiline placeholder={t('clubs.new.aboutPlaceholder')} />
              <View style={styles.flex} />
              <Button label={t('clubs.continue')} onPress={next} />
            </>
          ) : null}

          {step === 2 ? (
            <>
              <Title text={t('clubs.new.booksTitle')} />
              <Text style={[type.callout, { color: c.textPrimary }]}>{t('clubs.books.now')}</Text>
              {book ? (
                <BookRow book={book} seed="current" right={<Button label={t('clubs.new.change')} variant="ghost" arrow={false} onPress={() => setBook(null)} />} />
              ) : (
                <>
                  <BookSearch
                    onPick={m => {
                      setBook(choiceOf(m))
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
              <Text style={[type.callout, { color: c.textPrimary }]}>{t('clubs.books.next')}</Text>
              <Text style={[type.caption, { color: c.textSecondary }]}>{t('clubs.books.nextNote')}</Text>
              <UpcomingEditor books={upcoming} onChange={setUpcoming} />
              <Button label={t('clubs.continue')} onPress={next} />
            </>
          ) : null}

          {step === 3 && book ? (
            <>
              <Title text={t('clubs.new.scheduleFor', { title: book.title })} />
              <Text style={[type.body, { color: c.textSecondary }]}>{t('clubs.new.scheduleText', { count: total })}</Text>
              <ScheduleEditor total={total} schedule={schedule} />
              <Button label={t('clubs.continue')} onPress={next} />
            </>
          ) : null}

          {step === 4 ? (
            <>
              <Title text={t('clubs.access.title')} />
              <AccessPicker value={policy} onChange={setPolicy} />
              <SwitchRow title={t('clubs.listing.toggle')} detail={t('clubs.listing.toggleNote')} value={listed} onValueChange={setListed} />
              <View style={styles.flex} />
              <CheckRow
                label={t('clubs.new.rulesAgreed')}
                value={agreed}
                onValueChange={v => {
                  setAgreed(v)
                  setErrors({})
                }}
              />
              {errors.rules ? <Text style={[type.caption, { color: c.danger }]}>{t('clubs.new.rulesError')}</Text> : null}
              <Button label={t('clubs.continue')} onPress={next} />
            </>
          ) : null}

          {step === 5 ? (
            <>
              <Title text={t('clubs.links.title')} />
              <Text style={[type.caption, { color: c.textSecondary }]}>{t('clubs.links.text')}</Text>
              <LinksEditor links={links} onChange={setLinks} ownerName={ownerName} />
              <View style={styles.flex} />
              <Button label={saving ? t('common.loading') : t('clubs.new.create')} disabled={saving} onPress={() => void create(true)} />
              <Button label={t('clubs.links.skip')} variant="ghost" arrow={false} disabled={saving} onPress={() => void create(false)} />
            </>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}

function Title({ text }: { text: string }) {
  const { c } = useTheme()
  return (
    <Text accessibilityRole="header" style={[type.largeTitle, { color: c.textPrimary }]}>
      {text}
    </Text>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  content: { flexGrow: 1, gap: 14, paddingBottom: 32, width: '100%', alignSelf: 'center' },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginHorizontal: -8, paddingRight: 8 },
})
