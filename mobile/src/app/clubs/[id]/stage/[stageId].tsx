import * as Clipboard from 'expo-clipboard'
import { router, useLocalSearchParams } from 'expo-router'
import { ArrowRight, Bookmark, ChevronLeft, Copy, Flag, Trash2, UserX } from 'lucide-react-native'
import { useState } from 'react'
import { ActivityIndicator, FlatList, KeyboardAvoidingView, Platform, StyleSheet, Text, TextInput, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Button } from '@/components/Button'
import { Message } from '@/components/clubs'
import { useDialog } from '@/components/Dialog'
import { IconButton } from '@/components/IconButton'
import { StateView } from '@/components/StateView'
import { useToast } from '@/components/Toast'
import { useRemote } from '@/components/useRemote'
import { blockPerson, clubErrorKey, deletePost, getClub, listPosts, sendPost, toggleReaction, type Post } from '@/data/clubs'
import { useI18n } from '@/i18n'
import { READABLE_WIDTH, useWindowLayout } from '@/theme/layout'
import { minTouch, radius, type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

// Figma "Clubes de leitura" › K07 Conversa da etapa, K08 Etapa à frente e
// K09 Opções da mensagem. A conversa de uma etapa à frente de onde a pessoa
// está volta fechada do servidor; "Ver mesmo assim" pede para abrir.
export default function StageScreen() {
  const { id, stageId } = useLocalSearchParams<{ id: string; stageId: string }>()
  const { t } = useI18n()
  const { c } = useTheme()
  const { gutter } = useWindowLayout()
  const dialog = useDialog()
  const toast = useToast()
  const [reveal, setReveal] = useState(false)
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const club = useRemote(() => getClub(id), id)
  const page = useRemote(() => listPosts(id, stageId, { reveal }), `${id}:${stageId}:${reveal}`)

  const stage = page.data?.stage ?? club.data?.book?.stages.find(s => s.id === stageId) ?? null
  const title = stage ? t('clubs.stage.chapters', { from: stage.firstChapter, to: stage.lastChapter }) : ''
  const subtitle = club.data ? `${club.data.name}${club.data.book ? ` · ${club.data.book.title}` : ''}` : ''
  const fail = (e: unknown) => toast({ message: t(clubErrorKey(e)) })

  const send = async () => {
    const body = text.trim()
    if (!body || sending) return
    setSending(true)
    try {
      await sendPost(id, stageId, body)
      setText('')
      await page.reload()
    } catch (e) {
      fail(e)
    } finally {
      setSending(false)
    }
  }

  const react = async (post: Post, kind: Parameters<typeof toggleReaction>[2]) => {
    try {
      await toggleReaction(id, post.id, kind)
      await page.reload()
    } catch (e) {
      fail(e)
    }
  }

  const options = async (post: Post) => {
    if (post.hidden) return
    const name = post.author.displayName
    const choice = await dialog.options({
      title: post.mine ? t('clubs.message.yours') : t('clubs.message.of', { name }),
      subtitle: post.body ?? undefined,
      options: post.mine
        ? [
            { id: 'copy', label: t('clubs.message.copy'), icon: Copy },
            { id: 'delete', label: t('clubs.message.delete'), icon: Trash2, destructive: true },
          ]
        : [
            { id: 'copy', label: t('clubs.message.copy'), icon: Copy },
            { id: 'block', label: t('clubs.message.block', { name }), icon: UserX },
            { id: 'report', label: t('clubs.message.report'), icon: Flag, destructive: true },
          ],
    })
    if (choice === 'copy' && post.body) {
      await Clipboard.setStringAsync(post.body)
      toast({ message: t('clubs.message.copied') })
    }
    if (choice === 'delete') {
      await deletePost(id, post.id).then(() => page.reload(), fail)
    }
    if (choice === 'block') {
      await blockPerson(post.author.publicId).then(() => {
        toast({ message: t('clubs.message.blocked', { name }) })
        return page.reload()
      }, fail)
    }
    if (choice === 'report') {
      router.push({ pathname: '/clubs/[id]/report/[postId]', params: { id, postId: post.id, name, publicId: post.author.publicId } })
    }
  }

  const header = (
    <View style={[styles.top, { paddingHorizontal: gutter }]}>
      <IconButton accessibilityLabel={t('common.back')} icon={<ChevronLeft size={26} color={c.textPrimary} />} onPress={() => router.back()} />
      <View style={styles.flex}>
        <Text accessibilityRole="header" style={[type.headline, { color: c.textPrimary }]}>
          {title}
        </Text>
        <Text numberOfLines={1} style={[type.caption, { color: c.textSecondary }]}>
          {subtitle}
        </Text>
      </View>
    </View>
  )

  if (page.data?.locked) {
    return (
      <SafeAreaView edges={['top', 'left', 'right', 'bottom']} style={[styles.root, { backgroundColor: c.paper }]}>
        {header}
        <View style={[styles.locked, { paddingHorizontal: gutter }]}>
          <View style={[styles.lockCard, { backgroundColor: c.card }]}>
            <View style={[styles.lockIcon, { backgroundColor: c.butter }]}>
              <Bookmark size={26} color="#161513" />
            </View>
            <Text style={[type.title, styles.center, { color: c.textPrimary }]}>
              {club.data?.me.progressChapter ? t('clubs.locked.title', { n: club.data.me.progressChapter }) : t('clubs.locked.titleStart')}
            </Text>
            <Text style={[type.body, styles.center, { color: c.textSecondary }]}>{t('clubs.locked.text', { to: page.data.stage.lastChapter })}</Text>
          </View>
          <View style={styles.flex} />
          <Button label={t('clubs.locked.back')} onPress={() => router.back()} arrow={false} />
          <Button label={t('clubs.locked.reveal')} variant="ghost" onPress={() => setReveal(true)} />
        </View>
      </SafeAreaView>
    )
  }

  const writable = club.data?.status === 'active'
  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={[styles.root, { backgroundColor: c.paper }]}>
      {header}
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.flex}>
        {!page.data ? (
          page.loading ? (
            <ActivityIndicator color={c.textSecondary} style={styles.loading} />
          ) : (
            <StateView pose="lantern" title={t(clubErrorKey(page.error))}>
              <Button label={t('clubs.retry')} variant="secondary" onPress={() => void page.reload()} />
            </StateView>
          )
        ) : (
          <FlatList
            inverted
            data={page.data.posts}
            keyExtractor={p => p.id}
            contentContainerStyle={[styles.list, { paddingHorizontal: gutter, maxWidth: READABLE_WIDTH }]}
            ListEmptyComponent={<Text style={[type.body, styles.empty, { color: c.textSecondary }]}>{t('clubs.stage.empty')}</Text>}
            renderItem={({ item }) => <Message post={item} onReact={kind => void react(item, kind)} onLongPress={() => void options(item)} />}
          />
        )}
        {writable ? (
          <SafeAreaView edges={['bottom']} style={[styles.composer, { backgroundColor: c.paper2, paddingHorizontal: gutter }]}>
            <TextInput
              value={text}
              onChangeText={setText}
              placeholder={t('clubs.stage.write')}
              placeholderTextColor={c.textDecorative}
              multiline
              maxLength={2000}
              accessibilityLabel={t('clubs.stage.write')}
              style={[type.body, styles.input, { backgroundColor: c.card, color: c.textPrimary }]}
            />
            <IconButton
              accessibilityLabel={t('clubs.stage.send')}
              background={c.ink}
              icon={sending ? <ActivityIndicator color={c.onInk} /> : <ArrowRight size={20} color={c.onInk} />}
              onPress={() => void send()}
              disabled={sending || !text.trim()}
            />
          </SafeAreaView>
        ) : null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  center: { textAlign: 'center' },
  top: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 6 },
  loading: { marginTop: 80 },
  list: { gap: 14, paddingVertical: 16, width: '100%', alignSelf: 'center' },
  empty: { textAlign: 'center', marginVertical: 40 },
  locked: { flex: 1, gap: 12, paddingVertical: 24 },
  lockCard: { alignItems: 'center', gap: 14, padding: 28, borderRadius: 20, marginTop: 40 },
  lockIcon: { width: 56, height: 56, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center' },
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: 10, paddingTop: 10, paddingBottom: 10 },
  input: { flex: 1, minHeight: minTouch, maxHeight: 140, borderRadius: 22, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 12 },
})
