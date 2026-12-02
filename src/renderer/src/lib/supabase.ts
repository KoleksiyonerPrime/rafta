import { createClient, type SupabaseClient } from '@supabase/supabase-js'

const url = ((import.meta.env.VITE_SUPABASE_URL as string | undefined) ?? '').trim()
const anonKey = ((import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) ?? '').trim()

/** Ayar sorunu varsa neden (kurulum ekranında gösterilir); yoksa null */
export const configProblem: 'missing' | 'bad_url' | 'bad_key' | null =
  !url || !anonKey ? 'missing'
  : !/^https?:\/\/[^\s/]+\.[^\s/]+/.test(url) ? 'bad_url'
  // eski anahtarlar JWT (eyJ...), yeniler "sb_publishable_..."; gizli (secret/service_role) anahtarlar asla kullanılmaz
  : !/^(eyJ[\w-]+\.[\w-]+\.[\w-]+|sb_publishable_[\w-]+)$/.test(anonKey) ? 'bad_key'
  : null

export const isSupabaseConfigured = configProblem === null

/** Google girişi, e-posta doğrulama ve şifre sıfırlama linkleri uygulamaya buradan döner */
export const AUTH_REDIRECT = 'rafta://auth-callback'

// Ayar geçersizken istemci oluşturulmaz (geçersiz adres kütüphanede hata fırlatıp uygulamayı boş bırakıyordu)
export const supabase: SupabaseClient = isSupabaseConfigured
  ? createClient(url, anonKey, {
      auth: {
        flowType: 'pkce',
        persistSession: true, // otomatik giriş: oturum Electron'un yerel deposunda saklanır
        autoRefreshToken: true,
        detectSessionInUrl: false
      }
    })
  : (null as unknown as SupabaseClient)

/** Supabase panelinde açık olan giriş yöntemleri (kapalı olanın düğmesi gösterilmez) */
export async function enabledProviders(): Promise<{ google: boolean }> {
  if (!isSupabaseConfigured) return { google: false }
  try {
    const res = await fetch(`${url.replace(/\/$/, '')}/auth/v1/settings`, { headers: { apikey: anonKey } })
    if (!res.ok) return { google: false }
    const s = (await res.json()) as { external?: Record<string, boolean> }
    return { google: s.external?.google === true }
  } catch {
    return { google: false }
  }
}
