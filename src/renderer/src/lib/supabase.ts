import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export const isSupabaseConfigured = Boolean(url && anonKey)

/** Google girişi, e-posta doğrulama ve şifre sıfırlama linkleri uygulamaya buradan döner */
export const AUTH_REDIRECT = 'rafta://auth-callback'

export const supabase = createClient(url ?? 'http://localhost', anonKey ?? 'missing', {
  auth: {
    flowType: 'pkce',
    persistSession: true, // otomatik giriş: oturum Electron'un yerel deposunda saklanır
    autoRefreshToken: true,
    detectSessionInUrl: false
  }
})
