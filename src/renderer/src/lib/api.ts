import { supabase } from './supabase'
import { prepareImage } from './image'
import { checkAchievements } from './achievements'
import type { Favorite, Profile, ProfileStats, Work, WorkType, YearlyGoal } from './types'

export const USERNAME_RE = /^[A-Za-z0-9_.]{3,30}$/

export async function isUsernameAvailable(name: string): Promise<boolean> {
  if (!USERNAME_RE.test(name)) return false
  const { data, error } = await supabase.rpc('is_username_available', { name })
  if (error) throw error
  return Boolean(data)
}

export async function getProfileById(id: string): Promise<Profile | null> {
  const { data, error } = await supabase.from('profiles').select('*').eq('id', id).maybeSingle()
  if (error) throw error
  return data
}

export async function getProfileByUsername(username: string): Promise<Profile | null> {
  // kullanıcı adları büyük/küçük harf duyarsız
  const { data, error } = await supabase.from('profiles').select('*').ilike('username', username.replace(/[%_\\]/g, '\\$&')).maybeSingle()
  if (error) throw error
  return data
}

export async function updateProfile(id: string, patch: Partial<Profile>): Promise<void> {
  const { error } = await supabase.from('profiles').update(patch).eq('id', id)
  if (error) throw error
}

export async function getStats(userId: string): Promise<ProfileStats> {
  const { data, error } = await supabase.rpc('profile_stats', { target: userId })
  if (error) throw error
  return data as ProfileStats
}

export async function getFavorites(userId: string): Promise<Favorite[]> {
  const { data, error } = await supabase
    .from('profile_favorites')
    .select('position, work:works(*)')
    .eq('user_id', userId)
    .order('position')
  if (error) throw error
  return (data ?? []) as unknown as Favorite[]
}

export async function setFavorite(position: number, workId: string | null): Promise<void> {
  const uid = (await supabase.auth.getUser()).data.user!.id
  // Aynı eser başka bir yuvadaysa oradan kaldır, sonra bu yuvayı değiştir
  if (workId) await supabase.from('profile_favorites').delete().eq('user_id', uid).eq('work_id', workId)
  await supabase.from('profile_favorites').delete().eq('user_id', uid).eq('position', position)
  if (workId) {
    const { error } = await supabase.from('profile_favorites').insert({ position, work_id: workId })
    if (error) throw error
    checkAchievements()
  }
}

export async function getGoals(userId: string, year: number): Promise<YearlyGoal[]> {
  const { data, error } = await supabase.from('yearly_goals').select('year, work_type, target').eq('user_id', userId).eq('year', year)
  if (error) throw error
  return data ?? []
}

export async function setGoal(year: number, workType: WorkType, target: number | null): Promise<void> {
  const uid = (await supabase.auth.getUser()).data.user!.id
  if (!target) {
    const { error } = await supabase.from('yearly_goals').delete().match({ user_id: uid, year, work_type: workType })
    if (error) throw error
    return
  }
  const { error } = await supabase.from('yearly_goals').upsert({ user_id: uid, year, work_type: workType, target })
  if (error) throw error
  checkAchievements()
}

export async function searchWorks(q: string, kind?: WorkType): Promise<Work[]> {
  const { data, error } = await supabase.rpc('search_works', { q, kind: kind ?? null, lim: 20 })
  if (error) throw error
  return data ?? []
}

/** Profil (512x512) veya kapak (1500x500) fotoğrafı yükler, public URL döner */
export async function uploadProfileImage(userId: string, file: File, kind: 'avatar' | 'cover'): Promise<string> {
  const blob = kind === 'avatar' ? await prepareImage(file, 512, 512) : await prepareImage(file, 1500, 500)
  const bucket = kind === 'avatar' ? 'avatars' : 'covers'
  const path = `${userId}/${kind}.webp`
  const { error } = await supabase.storage.from(bucket).upload(path, blob, { upsert: true, contentType: 'image/webp' })
  if (error) throw error
  const { data } = supabase.storage.from(bucket).getPublicUrl(path)
  return `${data.publicUrl}?v=${Date.now()}` // önbelleği atlat
}

export async function follow(targetId: string): Promise<void> {
  const uid = (await supabase.auth.getUser()).data.user!.id
  const { error } = await supabase.from('follows').insert({ follower_id: uid, following_id: targetId })
  if (error) throw error
  checkAchievements()
}

export async function unfollow(targetId: string): Promise<void> {
  const uid = (await supabase.auth.getUser()).data.user!.id
  const { error } = await supabase.from('follows').delete().match({ follower_id: uid, following_id: targetId })
  if (error) throw error
}

export async function getFollowRequests(): Promise<Profile[]> {
  const uid = (await supabase.auth.getUser()).data.user!.id
  const { data, error } = await supabase
    .from('follows')
    .select('follower:profiles!follows_follower_id_fkey(*)')
    .eq('following_id', uid)
    .eq('status', 'pending')
    .order('created_at', { ascending: false })
  if (error) throw error
  return (data ?? []).map((r) => r.follower as unknown as Profile)
}

export async function answerFollowRequest(followerId: string, accept: boolean): Promise<void> {
  const uid = (await supabase.auth.getUser()).data.user!.id
  const q = supabase.from('follows')
  const { error } = accept
    ? await q.update({ status: 'accepted' }).match({ follower_id: followerId, following_id: uid })
    : await q.delete().match({ follower_id: followerId, following_id: uid })
  if (error) throw error
}

/** Karşılıklı takipleştiğim kişiler (yarışma daveti, ödünç kaydı için) */
export async function getMutualFriends(): Promise<Pick<Profile, 'id' | 'username' | 'display_name' | 'avatar_url'>[]> {
  const uid = (await supabase.auth.getUser()).data.user!.id
  const [a, b] = await Promise.all([
    supabase.from('follows').select('following:profiles!follows_following_id_fkey(id, username, display_name, avatar_url)')
      .eq('follower_id', uid).eq('status', 'accepted').limit(2000),
    supabase.from('follows').select('follower_id').eq('following_id', uid).eq('status', 'accepted').limit(5000)
  ])
  if (a.error) throw a.error
  if (b.error) throw b.error
  const back = new Set((b.data ?? []).map((r) => r.follower_id as string))
  return (a.data ?? []).map((r) => r.following as unknown as Pick<Profile, 'id' | 'username' | 'display_name' | 'avatar_url'>)
    .filter((p) => p && back.has(p.id))
    .sort((x, y) => (x.display_name ?? x.username).localeCompare(y.display_name ?? y.username))
}

/** Supabase hatalarını kullanıcı dostu çeviri anahtarına dönüştürür */
export function errorKey(e: unknown): string {
  const err = e as { code?: string; message?: string; status?: number }
  const msg = err?.message ?? ''
  if (err?.code === '23505' && msg.includes('username')) return 'errors.usernameTaken'
  if (msg.includes('Invalid login credentials')) return 'errors.invalidLogin'
  if (/token has expired or is invalid|otp.*(expired|invalid)/i.test(msg)) return 'errors.badCode'
  if (/flow state/i.test(msg)) return 'errors.linkExpired'
  if (msg.includes('Email not confirmed')) return 'errors.emailNotConfirmed'
  if (msg.includes('User already registered')) return 'errors.emailTaken'
  if (msg.toLowerCase().includes('password')) return 'errors.weakPassword'
  if (msg.includes('rate limit') || err?.status === 429) return 'errors.rateLimit'
  if (msg.includes('Failed to fetch')) return 'errors.network'
  if (msg.includes('blocked user')) return 'safety.errors.blocked'
  if (msg.includes('cannot call')) return 'call.errors.cannotCall'
  if (msg.includes('call is full')) return 'call.errors.full'
  if (msg.includes('call ended')) return 'call.errors.ended'
  if (msg.includes('cannot report yourself')) return 'safety.errors.self'
  if (msg.includes('report target not found')) return 'safety.errors.notFound'
  if (err?.code === '23505' && msg.includes('reports_once')) return 'safety.errors.alreadyReported'
  if (msg.includes('empty writing')) return 'writing.errors.empty'
  if (msg.includes('no published chapter')) return 'writing.errors.noChapter'
  if (msg.includes('too many chapters')) return 'writing.errors.tooMany'
  return 'errors.generic'
}
