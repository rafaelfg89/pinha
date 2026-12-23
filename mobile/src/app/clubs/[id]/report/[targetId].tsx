import { router, useLocalSearchParams } from 'expo-router'
import { Check, X } from 'lucide-react-native'
import { useEffect, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Button } from '@/components/Button'
import { IconButton } from '@/components/IconButton'
import { useToast } from '@/components/Toast'
import { Toggle } from '@/components/ui'
import { blockPerson, clubErrorKey, listPosts, reportLink, reportPost, unblockPerson, type LinkReportReason, type ReportReason } from '@/data/clubs'
import { useI18n } from '@/i18n'
import { READABLE_WIDTH, useWindowLayout } from '@/theme/layout'
import { radius, type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

const POST_REASONS: ReportReason[] = ['spoiler', 'offense', 'spam', 'inappropriate', 'other']
const LINK_REASONS: LinkReportReason[] = ['scam', 'spam', 'inappropriate', 'other']

// Figma "Clubes de leitura" › K16 Denunciar mensagem e K17 Denúncia enviada. O link de compra usa a mesma tela.
export default function ReportScreen() {
  const { id, targetId, stageId, kind } = useLocalSearchParams<{ id: string; targetId: string; stageId?: string; kind?: 'post' | 'link' }>()
  const isLink = kind === 'link'
  const postId = isLink ? null : targetId
  const REASONS: string[] = isLink ? LINK_REASONS : POST_REASONS
  const { t } = useI18n()
  const { c } = useTheme()
  const { gutter } = useWindowLayout()
  const toast = useToast()
  const [reason, setReason] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const [sent, setSent] = useState(false)
  const [blocked, setBlocked] = useState(false)
  // Quem escreveu vem do servidor, nunca do link: um link montado mostraria um nome e bloquearia outra pessoa.
  const [author, setAuthor] = useState<{ name: string; publicId: string } | null>(null)
  useEffect(() => {
    if (!stageId || !postId) return
    let alive = true
    listPosts(id, stageId, { reveal: true })
      .then(page => {
        const post = page.posts.find(p => p.id === postId)
        if (alive && post && !post.mine) setAuthor({ name: post.author.displayName, publicId: post.author.publicId })
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [id, postId, stageId])
  const name = author?.name
  const publicId = author?.publicId

  const send = async () => {
    if (!reason) return
    setSending(true)
    try {
      if (isLink) await reportLink(id, targetId, reason as LinkReportReason)
      else await reportPost(id, targetId, reason as ReportReason)
      setSent(true)
    } catch (e) {
      toast({ message: t(clubErrorKey(e)) })
    } finally {
      setSending(false)
    }
  }

  const toggleBlock = async (v: boolean) => {
    if (!publicId) return
    setBlocked(v)
    try {
      await (v ? blockPerson(publicId) : unblockPerson(publicId))
    } catch (e) {
      setBlocked(!v)
      toast({ message: t(clubErrorKey(e)) })
    }
  }

  return (
    <SafeAreaView edges={['top', 'left', 'right', 'bottom']} style={[styles.root, { backgroundColor: c.paper }]}>
      <ScrollView contentContainerStyle={[styles.content, { paddingHorizontal: gutter, maxWidth: READABLE_WIDTH }]}>
        <View style={styles.top}>
          <IconButton accessibilityLabel={t('common.close')} icon={<X size={24} color={c.textPrimary} />} onPress={() => router.back()} />
        </View>
        {sent ? (
          <>
            <View style={styles.flex} />
            <View style={[styles.seal, { backgroundColor: c.sage }]}>
              <Check size={32} color="#161513" />
            </View>
            <Text accessibilityRole="header" style={[type.largeTitle, { color: c.textPrimary }]}>
              {t('clubs.report.sentTitle')}
            </Text>
            <Text style={[type.body, { color: c.textSecondary }]}>{t('clubs.report.sentText')}</Text>
            {publicId && name ? (
              <View style={[styles.card, { backgroundColor: c.card }]}>
                <View style={styles.flex}>
                  <Text style={[type.body, { color: c.textPrimary }]}>{t('clubs.message.block', { name })}</Text>
                  <Text style={[type.caption, { color: c.textSecondary }]}>{t('clubs.report.blockNote', { name })}</Text>
                </View>
                <Toggle value={blocked} onValueChange={v => void toggleBlock(v)} label={t('clubs.message.block', { name })} />
              </View>
            ) : null}
            <View style={styles.flex} />
            <Button label={t(isLink ? 'clubs.report.backToClub' : 'clubs.report.backToTalk')} arrow={false} onPress={() => router.back()} />
          </>
        ) : (
          <>
            <Text accessibilityRole="header" style={[type.largeTitle, { color: c.textPrimary }]}>
              {t(isLink ? 'clubs.report.linkTitle' : 'clubs.report.title')}
            </Text>
            <View accessibilityRole="radiogroup" style={styles.reasons}>
              {REASONS.map(r => {
                const on = reason === r
                return (
                  <Pressable
                    key={r}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: on }}
                    onPress={() => setReason(r)}
                    style={[styles.reason, { backgroundColor: c.card, borderColor: on ? c.lineStrong : 'transparent' }]}
                  >
                    <View style={[styles.radio, { borderColor: on ? c.ember : c.lineSoft, borderWidth: on ? 7 : 2 }]} />
                    <Text style={[type.body, { color: c.textPrimary }]}>{t(`clubs.report.reason.${r}`)}</Text>
                  </Pressable>
                )
              })}
            </View>
            <View style={styles.flex} />
            <Button label={sending ? t('common.loading') : t('clubs.report.send')} arrow={false} disabled={!reason || sending} onPress={() => void send()} />
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { flexGrow: 1, gap: 14, paddingBottom: 24, width: '100%', alignSelf: 'center' },
  top: { flexDirection: 'row', marginHorizontal: -8 },
  flex: { flex: 1 },
  reasons: { gap: 10 },
  reason: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderRadius: 12, borderWidth: 1.5 },
  radio: { width: 22, height: 22, borderRadius: 11 },
  seal: { width: 72, height: 72, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center' },
  card: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderRadius: 14 },
})
