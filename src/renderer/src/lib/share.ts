import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { useAuth } from './auth'
import { updateProfile } from './api'

/** Paylaşılan profil ve gönderi bağlantılarının açıldığı web sayfası (GitHub Pages, web/ klasörü) */
export const WEB_URL = 'https://koleksiyonerprime.github.io/rafta/'
export const webProfileUrl = (username: string) => `${WEB_URL}#/u/${encodeURIComponent(username)}`
export const webPostUrl = (id: string) => `${WEB_URL}#/p/${id}`

export type ShareResult = 'copied' | 'private' | 'cancelled' | 'failed'

/**
 * Kendi profilinin ya da gönderinin web bağlantısını kopyalar.
 * Web görünürlüğü kapalıysa önce sorar ve açar; gizli hesap paylaşamaz.
 */
export function useWebShare() {
  const { t } = useTranslation()
  const { profile, refreshProfile } = useAuth()
  return useCallback(async (url: string): Promise<ShareResult> => {
    if (!profile) return 'failed'
    if (profile.is_private) return 'private'
    if (!profile.web_visible) {
      if (!confirm(t('share.enableConfirm'))) return 'cancelled'
      try { await updateProfile(profile.id, { web_visible: true }); await refreshProfile() } catch { return 'failed' }
    }
    try { await navigator.clipboard.writeText(url); return 'copied' } catch { return 'failed' }
  }, [profile, refreshProfile, t])
}
