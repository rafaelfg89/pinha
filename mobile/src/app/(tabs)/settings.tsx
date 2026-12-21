import { router } from 'expo-router'
import { ChevronRight } from 'lucide-react-native'
import { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { Screen } from '@/components/Screen'
import { ListRow, RowGroup } from '@/components/ui'
import { useI18n } from '@/i18n'
import { ProfileCard } from '@/settings/ProfileCard'
import { SECTIONS, type SectionId } from '@/settings/sections'
import { READABLE_WIDTH, useWindowLayout } from '@/theme/layout'
import { minTouch, radius, type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

// Ajustes por categoria, com o perfil no topo (o mesmo desenho do desktop). No
// celular cada categoria abre a própria tela; em janela larga, lista e conteúdo
// ficam lado a lado.
export default function SettingsScreen() {
  const { t } = useI18n()
  const { c } = useTheme()
  const { twoPane } = useWindowLayout()
  const [selected, setSelected] = useState<SectionId>('account')

  if (!twoPane) {
    return (
      <Screen title={t('settings.title')} tagline={t('settings.subtitle')} maxWidth={READABLE_WIDTH}>
        <ProfileCard />
        <RowGroup>
          {SECTIONS.map(({ id, icon: Icon }) => (
            <ListRow
              key={id}
              title={t(`settings.section.${id}`)}
              left={<Icon size={20} color={c.textPrimary} strokeWidth={2} />}
              right={<ChevronRight size={20} color={c.textSecondary} />}
              onPress={() => router.push({ pathname: '/settings/[section]', params: { section: id } })}
            />
          ))}
        </RowGroup>
      </Screen>
    )
  }

  const { Content } = SECTIONS.find(s => s.id === selected)!
  return (
    <Screen title={t('settings.title')} tagline={t('settings.subtitle')} maxWidth={1080}>
      <ProfileCard />
      <View style={styles.split}>
        <View style={styles.nav} accessibilityRole="tablist">
          {SECTIONS.map(({ id, icon: Icon }) => {
            const on = id === selected
            return (
              <Pressable
                key={id}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
                onPress={() => setSelected(id)}
                style={[styles.navItem, { backgroundColor: on ? c.paper2 : 'transparent', borderLeftColor: on ? c.ember : 'transparent' }]}
              >
                <Icon size={20} color={on ? c.textPrimary : c.textSecondary} strokeWidth={2} />
                <Text style={[on ? type.button : type.body, styles.flex, { color: on ? c.textPrimary : c.textSecondary }]}>{t(`settings.section.${id}`)}</Text>
              </Pressable>
            )
          })}
        </View>
        <View style={styles.panel}>
          <Text accessibilityRole="header" style={[type.title, { color: c.textPrimary }]}>
            {t(`settings.section.${selected}`)}
          </Text>
          <Content />
        </View>
      </View>
    </Screen>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  split: { flexDirection: 'row', gap: 32, paddingTop: 8 },
  nav: { width: 260, gap: 4 },
  navItem: { minHeight: minTouch, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, borderRadius: radius.sm, borderLeftWidth: 3 },
  panel: { flex: 1, gap: 24 },
})
