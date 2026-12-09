import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import i18n from 'i18next'
import { supabase } from './supabase'
import { getProfileById, updateProfile } from './api'
import { applyAppearance, autoOf } from './theme'
import type { Profile } from './types'
import { onNativeAuthUrl } from './native'

interface AuthState {
  session: Session | null
  profile: Profile | null
  loading: boolean
  /** Şifre sıfırlama linkinden gelindi: yeni şifre ekranı gösterilir */
  recovery: boolean
  callbackError: string | null
  refreshProfile: () => Promise<void>
  finishRecovery: () => void
  signOut: () => Promise<void>
}

const AuthContext = createContext<AuthState | null>(null)
const handledCodes = new Set<string>()

/** rafta://auth-callback?code=... linkini oturuma çevirir */
async function handleCallbackUrl(raw: string): Promise<string | null> {
  const url = new URL(raw)
  const params = new URLSearchParams(url.search || url.hash.replace(/^#/, ''))
  const errDesc = params.get('error_description')
  if (errDesc) return errDesc
  const code = params.get('code')
  if (!code || handledCodes.has(code)) return null
  handledCodes.add(code)
  const { error } = await supabase.auth.exchangeCodeForSession(code)
  return error ? error.message : null
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [loading, setLoading] = useState(true)
  const [recovery, setRecovery] = useState(false)
  const [callbackError, setCallbackError] = useState<string | null>(null)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      if (!data.session) setLoading(false)
    })
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s)
      if (event === 'PASSWORD_RECOVERY') setRecovery(true)
      if (!s) { setProfile(null); setLoading(false) }
    })

    // Tarayıcıdan dönüş linkleri (Google, e-posta doğrulama, şifre sıfırlama)
    const onUrl = (u: string) => handleCallbackUrl(u).then(setCallbackError).catch((e) => setCallbackError(String(e)))
    window.desktop?.takePendingAuthUrl().then((u) => { if (u) onUrl(u) })
    const off = window.desktop?.onAuthCallback(onUrl)
    const offNative = onNativeAuthUrl(onUrl) // Android
    return () => { sub.subscription.unsubscribe(); off?.(); offNative() }
  }, [])

  const userId = session?.user.id
  const refreshProfile = useCallback(async () => {
    if (!userId) return
    const p = await getProfileById(userId)
    setProfile(p)
    if (p && p.locale !== i18n.language) i18n.changeLanguage(p.locale)
    if (p) applyAppearance(p.ui_theme ?? 'night', p.ui_scale ?? 'md', autoOf(p))
    // Saate bağlı başarımlar (Gece Kuşu vb.) için bilgisayarın saat dilimini kaydet
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
    if (p && tz && p.timezone !== tz) updateProfile(p.id, { timezone: tz }).catch(() => {})
    setLoading(false)
  }, [userId])

  useEffect(() => { refreshProfile().catch(() => setLoading(false)) }, [refreshProfile])

  const value: AuthState = {
    session,
    profile,
    loading,
    recovery,
    callbackError,
    refreshProfile,
    finishRecovery: () => setRecovery(false),
    signOut: async () => {
      // Çevrimiçi durumunu hemen kapat
      await supabase.rpc('presence_ping', { active: false }).then(() => {}, () => {})
      await supabase.auth.signOut()
    }
  }
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth outside AuthProvider')
  return ctx
}
