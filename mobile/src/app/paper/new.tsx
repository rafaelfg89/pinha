import { router } from 'expo-router'
import { Check, X } from 'lucide-react-native'
import { useState } from 'react'
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { BookCover } from '@/components/BookCover'
import { Button } from '@/components/Button'
import { IconButton } from '@/components/IconButton'
import { Chip } from '@/components/ui'
import { addPaperBook, COVER_COLORS, type CoverColor, type PaperStatus } from '@/data/paperBooks'
import { useI18n } from '@/i18n'
import { SHEET_MAX_WIDTH } from '@/theme/layout'
import { minTouch, radius, type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

const SWATCH: Record<CoverColor, string> = { sage: '#9AAE8E', blush: '#F4B3B6', butter: '#F3C969', ember: '#E25A10', forest: '#223D31', ink: '#161513' }
const STATUSES: PaperStatus[] = ['reading', 'want', 'done']

// Figma "Leitura física e cronômetro" › F02 · Adicionar livro de papel (folha).
export default function NewPaperBookScreen() {
  const { t } = useI18n()
  const { c } = useTheme()
  const [title, setTitle] = useState('')
  const [author, setAuthor] = useState('')
  const [pages, setPages] = useState('')
  const [color, setColor] = useState<CoverColor>('sage')
  const [status, setStatus] = useState<PaperStatus>('reading')
  const [error, setError] = useState(false)

  const save = () => {
    if (!title.trim()) {
      setError(true)
      return
    }
    const id = addPaperBook({ title, author: author || null, pageCount: parseInt(pages, 10) || null, coverColor: color, status })
    router.dismiss()
    if (status !== 'done') router.push({ pathname: '/paper/[id]', params: { id } })
  }

  const field = (label: string, value: string, onChange: (v: string) => void, opts: { numeric?: boolean; required?: boolean; placeholder?: string } = {}) => (
    <View style={styles.field}>
      <Text style={[type.callout, { color: c.textPrimary }]}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={v => {
          onChange(opts.numeric ? v.replace(/\D/g, '').slice(0, 5) : v)
          if (opts.required) setError(false)
        }}
        placeholder={opts.placeholder}
        placeholderTextColor={c.textSecondary}
        keyboardType={opts.numeric ? 'number-pad' : 'default'}
        accessibilityLabel={label}
        style={[type.body, styles.input, { backgroundColor: c.card, borderColor: opts.required && error ? c.danger : c.lineStrong, color: c.textPrimary }]}
      />
      {opts.required && error ? <Text style={[type.caption, { color: c.danger }]}>{t('paper.titleRequired')}</Text> : null}
    </View>
  )

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: c.card }}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.head}>
          <View style={styles.headText}>
            <Text accessibilityRole="header" style={[type.title, { color: c.textPrimary }]}>
              {t('paper.new.title')}
            </Text>
            <Text style={[type.handSmall, { color: c.emberText }]}>{t('paper.new.hand')}</Text>
          </View>
          <IconButton accessibilityLabel={t('common.close')} variant="tonal" icon={<X size={20} color={c.textPrimary} />} onPress={() => router.back()} />
        </View>

        <View style={styles.coverRow}>
          <BookCover title={title.trim() || t('paper.new.coverPlaceholder')} author={author || null} seed="new" color={color} width={76} />
          <View style={styles.coverPick}>
            <Text style={[type.caption, { color: c.textSecondary }]}>{t('paper.new.colorHint')}</Text>
            <View style={styles.swatches} accessibilityRole="radiogroup" accessibilityLabel={t('paper.new.color')}>
              {COVER_COLORS.map(col => (
                <Pressable
                  key={col}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: color === col }}
                  accessibilityLabel={t(`paper.color.${col}`)}
                  onPress={() => setColor(col)}
                  style={styles.swatchTarget}
                >
                  <View style={[styles.swatch, { backgroundColor: SWATCH[col], borderColor: color === col ? c.lineStrong : c.lineSoft, borderWidth: color === col ? 2.5 : 1 }]}>
                    {color === col ? <Check size={16} color={col === 'ink' || col === 'forest' ? '#F6EEE3' : '#161513'} strokeWidth={3} /> : null}
                  </View>
                </Pressable>
              ))}
            </View>
          </View>
        </View>

        {field(t('paper.field.title'), title, setTitle, { required: true, placeholder: t('paper.field.titlePlaceholder') })}
        {field(t('paper.field.author'), author, setAuthor)}
        {field(t('paper.field.pages'), pages, setPages, { numeric: true, placeholder: '256' })}

        <View style={styles.field}>
          <Text style={[type.callout, { color: c.textPrimary }]}>{t('paper.field.status')}</Text>
          <View style={styles.chips} accessibilityRole="radiogroup">
            {STATUSES.map(s => (
              <Chip key={s} label={t(`paper.status.${s}`)} selected={status === s} onPress={() => setStatus(s)} />
            ))}
          </View>
          <Text style={[type.caption, { color: c.textSecondary }]}>{t(`paper.statusHint.${status}`)}</Text>
        </View>

        <Button label={t('paper.new.save')} onPress={save} />
      </ScrollView>
    </KeyboardAvoidingView>
  )
}

const styles = StyleSheet.create({
  content: { padding: 20, paddingBottom: 40, gap: 16, width: '100%', maxWidth: SHEET_MAX_WIDTH, alignSelf: 'center' },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  headText: { flex: 1, gap: 2 },
  coverRow: { flexDirection: 'row', gap: 16, alignItems: 'center' },
  coverPick: { flex: 1, gap: 8 },
  swatches: { flexDirection: 'row', flexWrap: 'wrap', gap: 2 },
  swatchTarget: { width: minTouch, height: minTouch, alignItems: 'center', justifyContent: 'center' },
  swatch: { width: 34, height: 34, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center' },
  field: { gap: 6 },
  input: { minHeight: minTouch, borderWidth: 1.5, borderRadius: radius.sm, paddingHorizontal: 14, paddingVertical: 10 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
})
