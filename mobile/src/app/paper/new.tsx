import { router } from 'expo-router'
import { Camera, Check, Images, Trash2, X } from 'lucide-react-native'
import { useEffect, useRef, useState } from 'react'
import { KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { BookCover } from '@/components/BookCover'
import { BookSearch } from '@/components/BookSearch'
import { useDialog } from '@/components/Dialog'
import { deleteCover, downloadCover, pickCover, type CoverSource } from '@/data/coverImage'
import { Button } from '@/components/Button'
import { IconButton } from '@/components/IconButton'
import { Chip } from '@/components/ui'
import { addPaperBook, COVER_COLORS, getPaperBook, updatePaperBook, type CoverColor, type PaperStatus } from '@/data/paperBooks'
import { useI18n } from '@/i18n'
import { coverUrl, editionPages, GENRES, type BookMatch, type Genre } from '@/lib/bookLookup'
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
  const [photo, setPhoto] = useState<string | null>(null)
  const dialog = useDialog()
  // Fechou a folha sem salvar (botão, gesto ou voltar): a foto escolhida não fica solta no aparelho.
  const unsavedPhoto = useRef<string | null>(null)
  const changePhoto = (uri: string | null) => {
    deleteCover(unsavedPhoto.current)
    unsavedPhoto.current = uri
    setPhoto(uri)
  }
  const [genre, setGenre] = useState<Genre | null>(null)
  const [genreOpen, setGenreOpen] = useState(false)
  const [isbn, setIsbn] = useState<string | null>(null)
  /** Miniatura da busca, na tela enquanto a capa em tamanho bom é baixada. */
  const [preview, setPreview] = useState<string | null>(null)
  // Livro escolhido na busca: páginas e capa chegam depois, em segundo plano.
  const pickSeq = useRef(0)
  const ownPhoto = useRef(false)
  const savedId = useRef<string | null>(null)
  const closed = useRef(false)
  useEffect(() => {
    closed.current = false
    return () => {
      closed.current = true
      deleteCover(unsavedPhoto.current)
    }
  }, [])

  const fill = async (m: BookMatch) => {
    const seq = ++pickSeq.current
    setTitle(m.title)
    setAuthor(m.author ?? '')
    setPages('')
    setGenre(m.genre)
    setIsbn(m.isbn)
    setError(false)
    if (!ownPhoto.current) changePhoto(null)
    setPreview(m.coverId && !ownPhoto.current ? coverUrl(m.coverId, 'M') : null)
    const withPages = editionPages(m).then(n => {
      if (!n || seq !== pickSeq.current) return
      const saved = savedId.current ? getPaperBook(savedId.current) : null
      if (saved && !saved.pageCount) updatePaperBook(saved.id, { pageCount: n })
      else if (!savedId.current) setPages(cur => cur || String(n)) // a pessoa pode ter digitado antes
    })
    const withCover = async () => {
      if (!m.coverId || ownPhoto.current) return
      const uri = (await downloadCover(coverUrl(m.coverId, 'L'))) ?? (await downloadCover(coverUrl(m.coverId, 'M')))
      if (seq === pickSeq.current && !closed.current) setPreview(null)
      if (!uri) return
      // Salvou antes de a capa chegar: ela entra no livro já guardado.
      const wanted = seq === pickSeq.current && !ownPhoto.current
      const saved = savedId.current ? getPaperBook(savedId.current) : null
      if (wanted && saved && !saved.coverUri) updatePaperBook(saved.id, { coverUri: uri })
      else if (wanted && !savedId.current && !closed.current) changePhoto(uri)
      else deleteCover(uri)
    }
    await Promise.all([withPages, withCover()])
  }

  const choosePhoto = async () => {
    const choice = await dialog.options({
      title: t('cover.title'),
      options: [
        { id: 'camera', label: t('cover.camera'), icon: Camera },
        { id: 'library', label: t('cover.library'), icon: Images },
        ...(photo ? [{ id: 'remove', label: t('cover.remove'), icon: Trash2, destructive: true }] : []),
      ],
    })
    if (choice === 'remove') {
      ownPhoto.current = false
      changePhoto(null)
      return
    }
    if (choice !== 'camera' && choice !== 'library') return
    const r = await pickCover(choice as CoverSource)
    // Depois da recusa o sistema não pergunta de novo: o caminho é abrir os ajustes.
    if (r.status === 'denied' && (await dialog.confirm({ title: t('cover.deniedTitle'), message: t('cover.deniedCamera'), confirm: t('cover.openSettings'), icon: Camera }))) await Linking.openSettings()
    if (r.status === 'ok') {
      ownPhoto.current = true
      setPreview(null)
      changePhoto(r.uri)
    }
  }

  const save = () => {
    if (!title.trim()) {
      setError(true)
      return
    }
    const id = addPaperBook({ title, author: author || null, pageCount: parseInt(pages, 10) || null, coverColor: color, coverUri: photo, genre, isbn, status })
    savedId.current = id
    unsavedPhoto.current = null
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

        <BookSearch onPick={m => void fill(m)} />

        <View style={styles.coverRow}>
          <Pressable accessibilityRole="button" accessibilityLabel={photo || preview ? t('cover.change') : t('cover.add')} onPress={() => void choosePhoto()}>
            <BookCover title={title.trim() || t('paper.new.coverPlaceholder')} author={author || null} seed="new" color={color} imageUri={photo ?? preview} width={76} />
            <View style={[styles.photoBadge, { backgroundColor: c.ink }]}>
              <Camera size={14} color={c.onInk} />
            </View>
          </Pressable>
          <View style={styles.coverPick}>
            <Pressable accessibilityRole="button" onPress={() => void choosePhoto()} style={[styles.photoButton, { borderColor: c.lineStrong }]}>
              <Camera size={18} color={c.textPrimary} />
              <Text style={[type.callout, { color: c.textPrimary, fontFamily: 'Shantell-Bold' }]}>{photo || preview ? t('cover.change') : t('cover.add')}</Text>
            </Pressable>
            {/* A cor só vale para livro sem imagem na capa. */}
            {photo || preview ? null : (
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
            )}
          </View>
        </View>

        {field(t('paper.field.title'), title, setTitle, { required: true, placeholder: t('paper.field.titlePlaceholder') })}
        {field(t('paper.field.author'), author, setAuthor)}
        {field(t('paper.field.pages'), pages, setPages, { numeric: true, placeholder: '256' })}

        <View style={styles.field}>
          <Text style={[type.callout, { color: c.textPrimary }]}>{t('paper.field.genre')}</Text>
          <View style={styles.chips}>
            {(genreOpen ? GENRES : GENRES.filter(g => g === genre)).map(g => (
              <Chip
                key={g}
                label={t(`genre.${g}`)}
                selected={genre === g}
                onPress={() => {
                  setGenre(genreOpen && genre === g ? null : g)
                  setGenreOpen(!genreOpen)
                }}
              />
            ))}
            {genreOpen ? null : <Chip label={genre ? t('paper.genre.change') : t('paper.genre.choose')} onPress={() => setGenreOpen(true)} />}
          </View>
        </View>

        <View style={styles.field}>
          <Text style={[type.callout, { color: c.textPrimary }]}>{t('paper.field.status')}</Text>
          <View style={styles.chips} accessibilityRole="radiogroup">
            {STATUSES.map(s => (
              <Chip key={s} label={t(`paper.status.${s}`)} selected={status === s} onPress={() => setStatus(s)} />
            ))}
          </View>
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
  photoBadge: { position: 'absolute', right: -6, bottom: -6, width: 28, height: 28, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center' },
  photoButton: { flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start', minHeight: minTouch, paddingHorizontal: 14, borderWidth: 1.5, borderRadius: radius.sm },
  swatchTarget: { width: minTouch, height: minTouch, alignItems: 'center', justifyContent: 'center' },
  swatch: { width: 34, height: 34, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center' },
  field: { gap: 6 },
  input: { minHeight: minTouch, borderWidth: 1.5, borderRadius: radius.sm, paddingHorizontal: 14, paddingVertical: 10 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
})
