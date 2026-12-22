import * as Notifications from 'expo-notifications'
import { useEffect } from 'react'
import { useAccount } from '@/data/account'
import { ensureClubChannels, registerDevice } from '@/data/clubNotices'
import { useI18n } from '@/i18n'

/**
 * Com conta e com a permissão já dada, mantém este aparelho registrado para os
 * avisos dos clubes (o token do Firebase pode mudar). Não pede permissão: isso
 * só acontece quando o aviso é útil, ao confirmar presença num encontro.
 */
export function ClubNoticesBridge() {
  const { account } = useAccount()
  const { t, locale } = useI18n()
  const accountId = account?.id ?? null

  useEffect(() => {
    if (!accountId) return
    void ensureClubChannels(t).catch(() => undefined)
    void registerDevice(locale)
    const sub = Notifications.addPushTokenListener(token => {
      if (typeof token.data === 'string') void registerDevice(locale, token.data)
    })
    return () => sub.remove()
    // O nome do canal acompanha o idioma; o registro, a conta e o idioma.
  }, [accountId, locale]) // eslint-disable-line react-hooks/exhaustive-deps

  return null
}
