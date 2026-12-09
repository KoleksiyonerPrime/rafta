import { supabase } from './supabase'

/** Okuma oturumu (sayaç ya da elle eklenmiş) */
export interface ReadingSession {
  id: string
  user_id: string
  work_id: string
  started_at: string
  ended_at: string | null
  minutes: number | null
  day: string
  manual: boolean
  created_at: string
}

/** Çalışan sayaç (yoksa null) */
export async function getRunningSession(userId: string): Promise<ReadingSession | null> {
  const { data, error } = await supabase.from('reading_sessions').select('*')
    .eq('user_id', userId).is('ended_at', null).maybeSingle()
  if (error) throw error
  return data as ReadingSession | null
}

/** Sayacı başlat (çalışan varsa sunucu önce onu bitirir) */
export async function startReadingSession(workId: string): Promise<ReadingSession> {
  const { data, error } = await supabase.rpc('start_reading_session', { p_work: workId })
  if (error) throw error
  return data as ReadingSession
}

/** Sayacı durdur; süre sunucu saatiyle hesaplanır. 1 dakikadan kısaysa kaydedilmez (null) */
export async function stopReadingSession(): Promise<ReadingSession | null> {
  const { data, error } = await supabase.rpc('stop_reading_session')
  if (error) throw error
  const s = data as ReadingSession | null
  return s && s.id ? s : null
}

/** Elle süre ekle: son 30 gün, 1-600 dakika */
export async function addReadingSession(workId: string, day: string, minutes: number): Promise<ReadingSession> {
  const { data, error } = await supabase.rpc('add_reading_session', { p_work: workId, p_day: day, p_minutes: minutes })
  if (error) throw error
  return data as ReadingSession
}

export async function deleteReadingSession(id: string): Promise<void> {
  const { error } = await supabase.from('reading_sessions').delete().eq('id', id)
  if (error) throw error
}

/** Bir eserdeki oturumlarım (en yeni önce) */
export async function sessionsForWork(userId: string, workId: string, limit = 30): Promise<ReadingSession[]> {
  const { data, error } = await supabase.from('reading_sessions').select('*')
    .eq('user_id', userId).eq('work_id', workId).not('ended_at', 'is', null)
    .order('day', { ascending: false }).order('created_at', { ascending: false }).limit(limit)
  if (error) throw error
  return (data ?? []) as ReadingSession[]
}

/** 0:07 / 1:23:05 */
export function clockText(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(s / 3600)
  const mm = String(Math.floor((s % 3600) / 60)).padStart(h ? 2 : 1, '0')
  return `${h ? `${h}:` : ''}${mm}:${String(s % 60).padStart(2, '0')}`
}

/** 45 dk / 2 sa 10 dk */
export function minutesText(min: number, lang: string): string {
  const h = Math.floor(min / 60)
  const m = min % 60
  const tr = lang.startsWith('tr')
  if (!h) return tr ? `${m} dk` : `${m} min`
  if (!m) return tr ? `${h} sa` : `${h} h`
  return tr ? `${h} sa ${m} dk` : `${h} h ${m} min`
}

/** Yerel tarih (YYYY-MM-DD) */
export function localDay(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}
