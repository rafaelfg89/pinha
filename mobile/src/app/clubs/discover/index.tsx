import { router } from 'expo-router'
import { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native'
import { ClubBookCover } from '@/components/clubs'
import { SearchField } from '@/components/SearchField'
import { SetupScreen } from '@/components/SetupScreen'
import { Chip } from '@/components/ui'
import { clubErrorKey, discoverClubs, type DiscoverAccess, type PublicClub } from '@/data/clubs'
import { useI18n } from '@/i18n'
import { type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

const WAIT = 400
const FILTERS: DiscoverAccess[] = ['all', 'open', 'approval']

// Figma "Clubes de leitura" › K28 Descobrir clubes: só os clubes aprovados na
// revisão, com nome, livro e quantas pessoas. A conversa nunca aparece aqui.
export default function DiscoverScreen() {
  const { t } = useI18n()
  const { c } = useTheme()
  const [q, setQ] = useState('')
  const [access, setAccess] = useState<DiscoverAccess>('all')
  const [clubs, setClubs] = useState<PublicClub[] | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [loading, setLoading] = useState(true)
  const asked = useRef(0)

  // Espera um instante depois da última letra, e só a resposta mais nova vale.
  useEffect(() => {
    const n = ++asked.current
    const timer = setTimeout(() => {
      discoverClubs(q, access).then(
        list => {
          if (n !== asked.current) return
          setClubs(list)
          setError(null)
          setLoading(false)
        },
        e => {
          if (n !== asked.current) return
          setError(e)
          setLoading(false)
        },
      )
    }, q ? WAIT : 0)
    return () => clearTimeout(timer)
  }, [q, access])

  return (
    <SetupScreen title={t('clubs.discover.title')}>
      <SearchField
        value={q}
        onChangeText={v => {
          setQ(v)
          setLoading(true)
        }}
        placeholder={t('clubs.discover.search')}
      />
      <View style={styles.chips}>
        {FILTERS.map(f => (
          <Chip
            key={f}
            label={t(`clubs.discover.filter.${f}`)}
            selected={access === f}
            onPress={() => {
              setAccess(f)
              setLoading(true)
            }}
          />
        ))}
      </View>
      {loading && !clubs ? <ActivityIndicator color={c.textSecondary} style={styles.loading} /> : null}
      {error && !loading ? <Text style={[type.body, { color: c.textSecondary }]}>{t(clubErrorKey(error))}</Text> : null}
      {clubs && !error && clubs.length === 0 && !loading ? (
        <Text style={[type.body, { color: c.textSecondary }]}>{t(q.trim() ? 'clubs.discover.none' : 'clubs.discover.empty')}</Text>
      ) : null}
      {(clubs ?? []).map(club => (
        <Pressable
          key={club.id}
          accessibilityRole="button"
          onPress={() => router.push({ pathname: '/clubs/discover/[id]', params: { id: club.id } })}
          style={({ pressed }) => [styles.card, { backgroundColor: c.card, opacity: pressed ? 0.9 : 1 }]}
        >
          <ClubBookCover book={club.book} width={64} seed={club.id} />
          <View style={styles.info}>
            <Text style={[type.headline, { color: c.textPrimary }]} numberOfLines={2}>
              {club.name}
            </Text>
            {club.book ? <Text style={[type.caption, { color: c.textSecondary }]}>{club.book.title}</Text> : null}
            <Text style={[type.caption, { color: c.textSecondary }]}>
              {t('clubs.people', { count: club.members })} · {t(club.joinPolicy === 'open' ? 'clubs.discover.openTag' : 'clubs.discover.approvalTag')}
            </Text>
          </View>
        </Pressable>
      ))}
    </SetupScreen>
  )
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  loading: { marginTop: 40 },
  card: { flexDirection: 'row', gap: 14, padding: 14, borderRadius: 14 },
  info: { flex: 1, gap: 4 },
})
