import { supabase } from './supabase'

/** Parça: YouTube (tam çalar) veya Spotify (önizleme / Spotify'da aç) — veritabanı biçimiyle aynı */
export type Track =
  | { s: 'yt'; id: string; t: string; a?: string; d?: number }
  | { s: 'sp'; k: SpotifyKind; id: string; t: string; a?: string; d?: number }
export type SpotifyKind = 'track' | 'album' | 'playlist' | 'episode' | 'show' | 'artist'

export const trackKey = (x: Track) => `${x.s}:${x.id}`
export const sameTrack = (a: Track | null | undefined, b: Track | null | undefined) => !!a && !!b && trackKey(a) === trackKey(b)

export const thumbOf = (x: Track): string | null => (x.s === 'yt' ? `https://i.ytimg.com/vi/${x.id}/mqdefault.jpg` : null)
export const externalUrl = (x: Track) =>
  x.s === 'yt' ? `https://music.youtube.com/watch?v=${x.id}` : `https://open.spotify.com/${x.k}/${x.id}`
export const spotifyEmbed = (x: Extract<Track, { s: 'sp' }>) => `https://open.spotify.com/embed/${x.k}/${x.id}?utm_source=rafta&theme=0`

export function formatTime(sec: number | undefined): string {
  if (sec === undefined || !isFinite(sec) || sec < 0) return '–:––'
  const s = Math.floor(sec)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const r = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`
}

/** Yapıştırılan metin desteklenen bir müzik linki mi? (sunucu da ayrıca doğrular) */
export function looksLikeLink(text: string): boolean {
  return /^(https?:\/\/)?(www\.|m\.|music\.)?(youtube\.com|youtu\.be|open\.spotify\.com)\//i.test(text.trim())
}

/** Veritabanının kabul ettiği biçime indir (fazla alan / uzun metin olmasın) */
export function cleanTrack(x: Track): Track {
  const t = (x.t || '').slice(0, 200) || (x.s === 'yt' ? 'YouTube' : 'Spotify')
  const a = x.a ? x.a.slice(0, 200) : undefined
  const d = x.d !== undefined && isFinite(x.d) ? Math.max(0, Math.min(86400, Math.round(x.d))) : undefined
  const base = { t, ...(a ? { a } : {}), ...(d !== undefined ? { d } : {}) }
  return x.s === 'yt' ? { s: 'yt', id: x.id, ...base } : { s: 'sp', k: x.k, id: x.id, ...base }
}

type FnResult<T> = T & { error?: string }

async function callMusic<T>(body: Record<string, unknown>): Promise<FnResult<T>> {
  const { data, error } = await supabase.functions.invoke('music', { body })
  if (error) {
    // Fonksiyonun döndürdüğü hata kodunu oku (ör. quota_exhausted)
    const ctx = (error as { context?: Response }).context
    if (ctx && typeof ctx.json === 'function') {
      try { const j = await ctx.json(); if (j?.error) return { error: String(j.error) } as FnResult<T> } catch { /* yok say */ }
    }
    return { error: 'network' } as FnResult<T>
  }
  return data as FnResult<T>
}

export async function resolveLink(url: string): Promise<{ track?: Track; error?: string }> {
  const r = await callMusic<{ track?: Track }>({ action: 'resolve', url: url.trim() })
  return r.track ? { track: cleanTrack(r.track) } : { error: r.error ?? 'unsupported_link' }
}

export async function searchMusic(q: string): Promise<{ items: Track[]; error?: string }> {
  const r = await callMusic<{ items?: Track[] }>({ action: 'search', q })
  return { items: (r.items ?? []).map(cleanTrack), error: r.error }
}

// ------------------------------------------------------------ Şu an dinliyor
export interface NowPlaying { track: Track; until: string; updated_at: string }

export async function setNowPlaying(track: Track, seconds: number): Promise<void> {
  const { data } = await supabase.auth.getSession()
  const uid = data.session?.user.id
  if (!uid) return
  const until = new Date(Date.now() + Math.max(60, seconds) * 1000).toISOString()
  await supabase.from('now_playing').upsert({ user_id: uid, track: cleanTrack(track), until }, { onConflict: 'user_id' })
}

export async function clearNowPlaying(): Promise<void> {
  const { data } = await supabase.auth.getSession()
  const uid = data.session?.user.id
  if (uid) await supabase.from('now_playing').delete().eq('user_id', uid)
}

export async function getNowPlaying(userId: string): Promise<NowPlaying | null> {
  const { data } = await supabase.from('now_playing').select('track, until, updated_at').eq('user_id', userId).maybeSingle()
  if (!data || new Date(data.until).getTime() < Date.now()) return null
  return data as NowPlaying
}

/** Profilde "şu an dinliyor" paylaşımı (cihaz tercihi) */
export function shareNowPlaying(): boolean {
  try { return localStorage.getItem('shareNowPlaying') !== '0' } catch { return true }
}
export function setShareNowPlaying(v: boolean): void {
  try { localStorage.setItem('shareNowPlaying', v ? '1' : '0') } catch { /* yok say */ }
  if (!v) clearNowPlaying().catch(() => {})
}
