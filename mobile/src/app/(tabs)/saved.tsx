import { router, useLocalSearchParams } from 'expo-router'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { ScrollView, StyleSheet, Text, View } from 'react-native'
import { Button } from '@/components/Button'
import { Screen } from '@/components/Screen'
import { SavedQuotes } from '@/components/SavedQuotes'
import { SearchField } from '@/components/SearchField'
import { StateView } from '@/components/StateView'
import { Chip } from '@/components/ui'
import { WordCard } from '@/components/WordCard'
import { WordDetail } from '@/components/WordDetail'
import { useLive } from '@/data/live'
import { getWord, listWords, type SavedWord } from '@/data/vocabulary'
import { useI18n } from '@/i18n'
import { pronounce } from '@/lib/speech'
import { useWindowLayout } from '@/theme/layout'
import { type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

type Tab = 'words' | 'quotes'
type Filter = 'all' | 'learning' | 'known'
const DAY = 86_400_000

// Figma M14 · Salvos (celular) e T05 · Salvos lista + detalhe (janela larga).
// Mesmo comportamento do desktop: busca na palavra e na tradução, filtros
// Todas / Aprendendo / Dominadas, grupos por data e ▶ para ouvir.
export default function SavedScreen() {
  const { t } = useI18n()
  const [tab, setTab] = useState<Tab>('words')
  const params = useLocalSearchParams<{ term?: string }>()
  // "Ver em Salvos", no dicionário, sempre leva às palavras.
  const shown = params.term ? 'words' : tab
  const tabs = (
    <View style={styles.chips} accessibilityRole="tablist" accessibilityLabel={t('saved.tabs.label')}>
      {(['words', 'quotes'] as const).map(id => (
        <Chip
          key={id}
          label={t(`saved.tab.${id}`)}
          selected={shown === id}
          onPress={() => {
            router.setParams({ term: undefined })
            setTab(id)
          }}
        />
      ))}
    </View>
  )
  return shown === 'words' ? <SavedWords tabs={tabs} /> : <SavedQuotes tabs={tabs} />
}

function SavedWords({ tabs }: { tabs: ReactNode }) {
  const { t } = useI18n()
  const { c } = useTheme()
  const { twoPane } = useWindowLayout()
  const params = useLocalSearchParams<{ term?: string }>()
  const words = useLive('vocab', listWords)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  // Escolha feita na lista; vale enquanto o parâmetro `term` ("Ver em Salvos") for o mesmo.
  const [picked, setPicked] = useState<{ param?: string; term: string | null } | null>(null)
  const selected = picked && picked.param === params.term ? picked.term : (params.term ?? null)
  const setSelected = (term: string | null) => setPicked({ param: params.term, term })
  const [now] = useState(() => Date.now())

  // Vindo de "Ver em Salvos": no celular abre o detalhe; no tablet, seleciona.
  useEffect(() => {
    if (!params.term || twoPane) return
    router.push({ pathname: '/word/[term]', params: { term: params.term } })
    router.setParams({ term: undefined })
  }, [params.term, twoPane])

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    return words.filter(
      w =>
        (filter === 'all' || w.status === filter) &&
        (!q || w.term.includes(q) || (w.translation ?? '').toLowerCase().includes(q)),
    )
  }, [words, query, filter])

  const groups = useMemo(() => {
    const g: { key: string; items: SavedWord[] }[] = []
    for (const w of shown) {
      const age = now - w.createdAt
      const key = age < 7 * DAY ? 'thisWeek' : age < 14 * DAY ? 'lastWeek' : age < 31 * DAY ? 'thisMonth' : 'older'
      const last = g[g.length - 1]
      if (last?.key === key) last.items.push(w)
      else g.push({ key, items: [w] })
    }
    return g
  }, [shown, now])

  if (!words.length) {
    return (
      <Screen title={t('saved.title')}>
        {tabs}
        <StateView art="personShelf" title={t('saved.words.emptyTitle')} text={t('saved.words.emptyBody')}>
          <Button label={t('saved.empty.open')} onPress={() => router.push('/library')} />
        </StateView>
      </Screen>
    )
  }

  const current = twoPane ? (selected && words.some(w => w.term === selected) ? selected : (shown[0]?.term ?? null)) : null
  const open = (term: string) => (twoPane ? setSelected(term) : router.push({ pathname: '/word/[term]', params: { term } }))

  const list = (
    <>
      {tabs}
      <SearchField value={query} onChangeText={setQuery} placeholder={t('saved.searchPlaceholder')} />
      <View style={styles.chips}>
        {(['all', 'learning', 'known'] as const).map(f => (
          <Chip key={f} label={t(`saved.filter.${f}`)} selected={filter === f} onPress={() => setFilter(f)} />
        ))}
      </View>
      {!shown.length ? <Text style={[type.body, { color: c.textSecondary }]}>{t('saved.words.noMatch')}</Text> : null}
      {groups.map(g => (
        <View key={g.key} style={styles.group}>
          <Text accessibilityRole="header" style={[type.caption, styles.groupTitle, { color: c.textSecondary }]}>
            {t(`saved.group.${g.key}`).toUpperCase()}
          </Text>
          {g.items.map(w => (
            <WordCard
              key={w.id}
              term={w.term}
              ipa={w.ipa}
              translation={w.translation ?? w.firstMeaning}
              source={w.bookTitle ? t('saved.words.bookPage', { title: w.bookTitle, page: w.page ?? '—' }) : null}
              selected={current === w.term}
              listenLabel={t('saved.words.listen', { term: w.term })}
              onListen={() => pronounce(getWord(w.term)?.entry ?? null, w.term, 'us')}
              onPress={() => open(w.term)}
            />
          ))}
        </View>
      ))}
    </>
  )

  if (!twoPane) {
    return (
      <Screen title={t('saved.title')} tagline={t('saved.hand', { count: words.length })}>
        {list}
      </Screen>
    )
  }
  return (
    <Screen title={t('saved.title')} tagline={t('saved.hand', { count: words.length })} fixed>
      <View style={styles.split}>
        <ScrollView style={[styles.listPane, { borderRightColor: c.lineSoft }]} contentContainerStyle={styles.listContent}>
          {list}
        </ScrollView>
        <ScrollView style={styles.detailPane} contentContainerStyle={styles.detailContent}>
          {current ? (
            <WordDetail term={current} onRemoved={() => setSelected(null)} />
          ) : (
            <Text style={[type.body, { color: c.textSecondary }]}>{t('saved.selectWord')}</Text>
          )}
        </ScrollView>
      </View>
    </Screen>
  )
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  group: { gap: 8 },
  groupTitle: { letterSpacing: 0.6, marginTop: 4 },
  split: { flex: 1, flexDirection: 'row' },
  listPane: { width: 380, flexGrow: 0, borderRightWidth: StyleSheet.hairlineWidth },
  listContent: { gap: 12, paddingRight: 20, paddingBottom: 32 },
  detailPane: { flex: 1 },
  detailContent: { paddingHorizontal: 32, paddingBottom: 40, maxWidth: 760 },
})
