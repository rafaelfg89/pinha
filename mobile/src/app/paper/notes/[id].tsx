import { router, useLocalSearchParams } from 'expo-router'
import { ChevronLeft, Pencil, Trash2 } from 'lucide-react-native'
import { useState } from 'react'
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Button } from '@/components/Button'
import { useDialog } from '@/components/Dialog'
import { IconButton } from '@/components/IconButton'
import { useToast } from '@/components/Toast'
import { Card } from '@/components/ui'
import { useLive } from '@/data/live'
import { addNote, getPaperBook, listNotes, removeNote, updateNote, type BookNote } from '@/data/paperBooks'
import { useI18n } from '@/i18n'
import { relativeTime } from '@/lib/format'
import { READABLE_WIDTH, useWindowLayout } from '@/theme/layout'
import { minTouch, radius, type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

// Figma "Leitura física e cronômetro" › F08 · Notas do livro.
export default function BookNotesScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const { t, locale } = useI18n()
  const { c } = useTheme()
  const toast = useToast()
  const dialog = useDialog()
  const { gutter } = useWindowLayout()
  const book = useLive('paper', () => getPaperBook(id), id)
  const notes = useLive('paper', () => listNotes(id), id)
  const [editing, setEditing] = useState<BookNote | null>(null)
  const [text, setText] = useState('')
  const [page, setPage] = useState('')

  const reset = () => {
    setEditing(null)
    setText('')
    setPage('')
  }
  const save = () => {
    const p = parseInt(page, 10)
    const pageValue = Number.isFinite(p) ? p : null
    if (editing) updateNote(editing.id, text, pageValue)
    else addNote(id, text, pageValue ?? book?.currentPage ?? null)
    reset()
  }
  const edit = (n: BookNote) => {
    setEditing(n)
    setText(n.text)
    setPage(n.page ? String(n.page) : '')
  }
  const remove = (n: BookNote) => {
    const undo = removeNote(n.id)
    if (editing?.id === n.id) reset()
    toast({ message: t('notes.removed'), action: { label: t('common.undo'), onPress: undo } })
  }
  // Folha de opções da marca (Figma AV6).
  const options = async (n: BookNote) => {
    const choice = await dialog.options({
      title: n.page ? t('notes.optionsTitle', { page: n.page }) : t('notes.optionsTitleNoPage'),
      subtitle: n.text.length > 60 ? `"${n.text.slice(0, 60)}…"` : `"${n.text}"`,
      options: [
        { id: 'edit', label: t('notes.edit'), icon: Pencil },
        { id: 'remove', label: t('notes.remove'), icon: Trash2, destructive: true },
      ],
    })
    if (choice === 'edit') edit(n)
    if (choice === 'remove') remove(n)
  }

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={[styles.root, { backgroundColor: c.paper }]}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.root}>
        <View style={[styles.bar, { paddingHorizontal: gutter - 8 }]}>
          <IconButton accessibilityLabel={t('common.back')} icon={<ChevronLeft size={26} color={c.textPrimary} />} onPress={() => router.back()} />
          <View style={styles.flex}>
            <Text accessibilityRole="header" style={[type.title, { color: c.textPrimary }]}>
              {t('paper.notes')}
            </Text>
            {book ? (
              <Text style={[type.caption, { color: c.textSecondary }]} numberOfLines={1}>
                {book.title}
              </Text>
            ) : null}
          </View>
        </View>
        <ScrollView contentContainerStyle={[styles.content, { paddingHorizontal: gutter }]} keyboardShouldPersistTaps="handled">
          <Card>
            <Text style={[type.callout, { color: c.textPrimary }]}>{editing ? t('notes.editing') : t('notes.new')}</Text>
            <TextInput
              value={text}
              onChangeText={setText}
              placeholder={t('session.notePlaceholder')}
              placeholderTextColor={c.textSecondary}
              multiline
              accessibilityLabel={editing ? t('notes.editing') : t('notes.new')}
              style={[type.body, styles.input, { borderColor: c.lineStrong, color: c.textPrimary, backgroundColor: c.paper }]}
            />
            <View style={styles.row}>
              <Text style={[type.callout, { color: c.textPrimary }]}>{t('session.notePageLabel')}</Text>
              <TextInput
                value={page}
                onChangeText={v => setPage(v.replace(/\D/g, '').slice(0, 5))}
                placeholder={book?.currentPage ? String(book.currentPage) : '–'}
                placeholderTextColor={c.textSecondary}
                keyboardType="number-pad"
                accessibilityLabel={t('session.notePageLabel')}
                style={[type.body, styles.page, { borderColor: c.lineStrong, color: c.textPrimary }]}
              />
              <View style={styles.flex} />
              {editing ? <Button variant="ghost" arrow={false} label={t('common.cancel')} onPress={reset} /> : null}
            </View>
            <Button label={editing ? t('notes.update') : t('session.noteSave')} onPress={save} disabled={!text.trim()} />
          </Card>

          {!notes.length ? <Text style={[type.body, { color: c.textSecondary }]}>{t('paper.notesEmpty')}</Text> : null}
          {notes.map(n => (
            <Pressable
              key={n.id}
              accessibilityRole="button"
              accessibilityHint={t('notes.hint')}
              accessibilityActions={[
                { name: 'edit', label: t('notes.edit') },
                { name: 'remove', label: t('notes.remove') },
              ]}
              onAccessibilityAction={e => (e.nativeEvent.actionName === 'edit' ? edit(n) : remove(n))}
              onPress={() => void options(n)}
            >
              <Card>
                <Text style={[type.body, { color: c.textPrimary }]}>{n.text}</Text>
                <Text style={[type.caption, { color: c.textSecondary }]}>
                  {[n.page ? t('paper.notePage', { page: n.page }) : t('notes.noPage'), relativeTime(t, locale, n.createdAt)].join(' · ')}
                </Text>
              </Card>
            </Pressable>
          ))}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingBottom: 4 },
  content: { gap: 12, paddingBottom: 48, width: '100%', maxWidth: READABLE_WIDTH, alignSelf: 'center' },
  input: { minHeight: 100, borderWidth: 1.5, borderRadius: radius.sm, padding: 12, textAlignVertical: 'top' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  page: { width: 88, minHeight: minTouch, borderWidth: 1.5, borderRadius: radius.sm, paddingHorizontal: 10, textAlign: 'center' },
})
