import { Minus, Plus } from 'lucide-react-native'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { IconButton } from '@/components/IconButton'
import { Card, Chip, ListRow, RowGroup, Toggle } from '@/components/ui'
import { useI18n } from '@/i18n'
import { minTouch, radius, type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'
import {
  effectiveSize,
  effectiveTheme,
  READER_COLORS,
  setAppearance,
  SIZE_MAX,
  SIZE_MIN,
  SIZE_STEP,
  useAppearance,
  type LineSpacing,
  type ReaderFont,
  type ReaderTheme,
} from './appearance'
import { Sheet } from './Sheet'

const FONTS: { id: ReaderFont; label?: string }[] = [
  { id: 'literata', label: 'Literata' },
  { id: 'inter', label: 'Inter' },
  { id: 'atkinson', label: 'Atkinson Hyperlegible' },
  { id: 'original' },
]
const SPACING: LineSpacing[] = ['compact', 'normal', 'wide']
const THEMES: ReaderTheme[] = ['light', 'sepia', 'dark', 'contrast']

/** Aparência do texto (Figma M10). No PDF, só o tema. */
export function AppearanceSheet({ visible, reflowable, onClose }: { visible: boolean; reflowable: boolean; onClose: () => void }) {
  const { t } = useI18n()
  const { c, scheme } = useTheme()
  const a = useAppearance()
  const size = effectiveSize(a)
  const theme = effectiveTheme(a, scheme)

  const step = (dir: 1 | -1) => setAppearance({ useSystemSize: false, size: Math.min(SIZE_MAX, Math.max(SIZE_MIN, size + dir * SIZE_STEP)) })

  return (
    <Sheet visible={visible} title={t('reader.appearance')} onClose={onClose}>
      {reflowable ? (
        <>
          <Card style={styles.sizeCard}>
            <IconButton variant="tonal" accessibilityLabel={t('appearance.smaller')} disabled={size <= SIZE_MIN} icon={<Minus size={20} color={c.textPrimary} />} onPress={() => step(-1)} />
            <View style={styles.sizeText} accessibilityLiveRegion="polite">
              <Text style={[type.headline, { color: c.textPrimary }]}>{t('appearance.size', { percent: size })}</Text>
              <Text style={[type.caption, { color: c.textSecondary }]}>{a.useSystemSize ? t('appearance.size.system') : t('appearance.size.custom')}</Text>
            </View>
            <IconButton variant="tonal" accessibilityLabel={t('appearance.larger')} disabled={size >= SIZE_MAX} icon={<Plus size={20} color={c.textPrimary} />} onPress={() => step(1)} />
          </Card>

          <Group title={t('appearance.font')}>
            <View style={styles.wrap}>
              {FONTS.map(f => (
                <Chip key={f.id} label={f.label ?? t('appearance.font.original')} selected={a.font === f.id} onPress={() => setAppearance({ font: f.id })} />
              ))}
            </View>
          </Group>

          <Group title={t('appearance.spacing')}>
            <View accessibilityRole="radiogroup" style={[styles.segment, { backgroundColor: c.bgSubtle }]}>
              {SPACING.map(s => {
                const on = a.lineHeight === s
                return (
                  <Pressable
                    key={s}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: on }}
                    onPress={() => setAppearance({ lineHeight: s })}
                    style={[styles.segItem, on && [styles.segOn, { backgroundColor: c.bgSurface }]]}
                  >
                    <Text style={[type.callout, { color: on ? c.textPrimary : c.textSecondary }]}>{t(`appearance.spacing.${s}`)}</Text>
                  </Pressable>
                )
              })}
            </View>
          </Group>
        </>
      ) : (
        <Text style={[type.body, { color: c.textSecondary }]}>{t('appearance.pdfNote')}</Text>
      )}

      <Group title={t('appearance.theme')}>
        <View accessibilityRole="radiogroup" style={styles.themes}>
          {THEMES.map(id => {
            const col = READER_COLORS[id]
            const on = theme === id
            return (
              <Pressable
                key={id}
                accessibilityRole="radio"
                accessibilityLabel={t(`appearance.theme.${id}`)}
                accessibilityState={{ checked: on }}
                onPress={() => setAppearance({ theme: id })}
                style={styles.themeItem}
              >
                <View style={[styles.swatch, { backgroundColor: col.bg, borderColor: on ? c.brandAraucaria : c.borderDefault, borderWidth: on ? 3 : 1 }]}>
                  <Text style={[styles.swatchText, { color: col.fg }]}>Aa</Text>
                </View>
                <Text style={[type.caption, { color: on ? c.textPrimary : c.textSecondary }]} numberOfLines={1}>
                  {t(`appearance.theme.${id}`)}
                </Text>
              </Pressable>
            )
          })}
        </View>
      </Group>

      {reflowable ? (
        <RowGroup>
          <ListRow title={t('appearance.systemSize')} right={<Toggle label={t('appearance.systemSize')} value={a.useSystemSize} onValueChange={v => setAppearance({ useSystemSize: v, size })} />} />
          <ListRow title={t('appearance.justify')} right={<Toggle label={t('appearance.justify')} value={a.justify} onValueChange={v => setAppearance({ justify: v })} />} />
        </RowGroup>
      ) : null}
    </Sheet>
  )
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  const { c } = useTheme()
  return (
    <View style={styles.group}>
      <Text accessibilityRole="header" style={[type.headline, { color: c.textPrimary }]}>{title}</Text>
      {children}
    </View>
  )
}

const styles = StyleSheet.create({
  sizeCard: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8, paddingHorizontal: 8 },
  sizeText: { flex: 1, alignItems: 'center' },
  group: { gap: 10 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  segment: { flexDirection: 'row', borderRadius: radius.md, padding: 4 },
  segItem: { flex: 1, minHeight: minTouch - 4, alignItems: 'center', justifyContent: 'center', borderRadius: radius.sm },
  segOn: { shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 3, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  themes: { flexDirection: 'row', gap: 10 },
  themeItem: { flex: 1, alignItems: 'center', gap: 6, minHeight: minTouch },
  swatch: { width: '100%', height: 52, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  swatchText: { fontFamily: 'Literata-Regular', fontSize: 20 },
})
