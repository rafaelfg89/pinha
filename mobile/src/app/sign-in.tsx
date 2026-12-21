import { router } from 'expo-router'
import { X } from 'lucide-react-native'
import { useState } from 'react'
import { Image, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { ART, ART_RATIO } from '@/brand/assets'
import { SafeAreaView } from 'react-native-safe-area-context'
import Svg, { Path } from 'react-native-svg'
import { IconButton } from '@/components/IconButton'
import { useDialog } from '@/components/Dialog'
import { useToast } from '@/components/Toast'
import { accountState, signIn, signInProviders, type SignInProvider } from '@/data/account'
import { useI18n } from '@/i18n'
import { SHEET_MAX_WIDTH, useWindowLayout } from '@/theme/layout'
import { radius, type } from '@/theme/tokens'
import { useTheme } from '@/theme/useTheme'

// Figma M18 · Entrar (opcional) — só Google ou Apple, sem cadastro por e-mail.
// Regras seguidas: App Store 4.8 (Sign in with Apple junto do Google, mesmo
// tamanho, visíveis sem rolar), HIG do botão da Apple (preto, título "Continuar
// com a Apple", ≥ 44 pt) e a marca do Google (branco, contorno #747775, texto
// #1F1F1F, o "G" sem alteração). A conta é opcional: sem ela o app é completo.
// No Android só aparece o Google (signInProviders em data/account.ts). Termos e
// privacidade não aparecem aqui: o aceite tem tela própria, logo depois da entrada.
export default function SignInScreen() {
  const { t } = useI18n()
  const { c } = useTheme()
  const toast = useToast()
  const { width } = useWindowLayout()
  const artW = Math.min(SHEET_MAX_WIDTH, width) - 40
  const dialog = useDialog()
  const [busy, setBusy] = useState(false)
  // Deu certo: a conta muda e a pilha (_layout.tsx) leva para os termos ou de volta ao app.
  const enter = async (provider: SignInProvider) => {
    if (busy) return
    setBusy(true)
    const result = await signIn(provider)
    setBusy(false)
    if (result.ok) {
      if (accountState().termsAccepted) router.back()
    } else if (result.reason === 'unavailable') toast({ message: t('signin.soon') })
    else if (result.reason !== 'cancelled') await dialog.info({ title: t(`signin.${result.reason}.title`), message: t(`signin.${result.reason}.body`) })
  }
  return (
    <SafeAreaView style={[styles.root, { backgroundColor: c.paper }]}>
      <View style={styles.bar}>
        <Text accessibilityRole="header" style={[type.headline, styles.flex, { color: c.textPrimary }]}>
          {t('signin.bar')}
        </Text>
        <IconButton accessibilityLabel={t('common.close')} variant="tonal" icon={<X size={22} color={c.textPrimary} />} onPress={() => router.back()} />
      </View>
      <ScrollView contentContainerStyle={styles.content}>
        {/* Figma "Mobile v2 · Telas" › V03: leitores de todo tipo, título grande e os botões oficiais */}
        <Image source={ART.readerAvatars} style={[styles.art, { width: artW, height: artW / ART_RATIO.readerAvatars, backgroundColor: c.paper2 }]} resizeMode="cover" accessible={false} />
        <Text style={[type.largeTitle, { color: c.textPrimary }]}>{t('signin.title')}</Text>

        {signInProviders.includes('apple') && (
          <Pressable accessibilityRole="button" disabled={busy} accessibilityState={{ busy }} onPress={() => void enter('apple')} style={({ pressed }) => [styles.social, styles.apple, { opacity: busy ? 0.6 : pressed ? 0.85 : 1 }]}>
            <Svg width={18} height={22} viewBox="0 0 814 1000" accessibilityElementsHidden importantForAccessibility="no">
              <Path
                fill="#FFFFFF"
                d="M788.1 340.9c-5.8 4.5-108.2 62.2-108.2 190.5 0 148.4 130.3 200.9 134.2 202.2-.6 3.2-20.7 71.9-68.7 141.9-42.8 61.6-87.5 123.1-155.5 123.1s-85.5-39.5-164-39.5c-76.5 0-103.7 40.8-165.9 40.8s-105.6-57-155.5-127C46.7 790.7 0 663 0 541.8c0-194.4 126.4-297.5 250.8-297.5 66.1 0 121.2 43.4 162.7 43.4 39.5 0 101.1-46 176.3-46 28.5 0 130.9 2.6 198.3 99.2zm-234-181.5c31.1-36.9 53.1-88.1 53.1-139.3 0-7.1-.6-14.3-1.9-20.1-50.6 1.9-110.8 33.7-147.1 75.8-28.5 32.4-55.1 83.6-55.1 135.5 0 7.8 1.3 15.6 1.9 18.1 3.2.6 8.4 1.3 13.6 1.3 45.4 0 102.5-30.4 135.5-71.3z"
              />
            </Svg>
            <Text style={[styles.socialText, { color: '#FFFFFF' }]}>{t('signin.apple')}</Text>
          </Pressable>
        )}

        <Pressable accessibilityRole="button" disabled={busy} accessibilityState={{ busy }} onPress={() => void enter('google')} style={({ pressed }) => [styles.social, styles.google, { opacity: busy ? 0.6 : pressed ? 0.85 : 1 }]}>
          <Svg width={20} height={20} viewBox="0 0 48 48" accessibilityElementsHidden importantForAccessibility="no">
            <Path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
            <Path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
            <Path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
            <Path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
          </Svg>
          <Text style={[styles.socialText, { color: '#1F1F1F' }]}>{t('signin.google')}</Text>
        </Pressable>

      </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  bar: { flexDirection: 'row', alignItems: 'center', paddingLeft: 20, paddingRight: 8, minHeight: 56 },
  content: { flexGrow: 1, gap: 16, paddingHorizontal: 20, paddingBottom: 24, width: '100%', maxWidth: SHEET_MAX_WIDTH, alignSelf: 'center' },
  art: { borderRadius: radius.sm },
  social: { minHeight: 52, borderRadius: radius.sm, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 16 },
  apple: { backgroundColor: '#000000' },
  google: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#747775' },
  socialText: { fontSize: 17, fontWeight: '500', fontFamily: Platform.OS === 'android' ? 'sans-serif-medium' : undefined },
})
