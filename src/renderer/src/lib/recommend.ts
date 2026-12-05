import { supabase } from './supabase'
import type { Profile, Work, WorkType } from './types'

export type Recommendation = Work & { score: number; fans: number; reason: 'similar' | 'popular' }
export type SimilarWork = Work & { fans: number; in_library: boolean }
export interface FriendNow {
  user: Pick<Profile, 'id' | 'username' | 'display_name' | 'avatar_url'>
  work: Work
  progress: number | null
  updated_at: string
}

/** Senin sevdiklerini sevenlerin sevdikleri (az veri varsa son dönemin sevilenleri) */
export async function recommendForMe(kind?: WorkType, lim = 24): Promise<Recommendation[]> {
  const { data, error } = await supabase.rpc('recommend_for_me', { kind: kind ?? null, lim })
  if (error) throw error
  return (data ?? []) as Recommendation[]
}

/** "Bunu sevenler şunları da sevdi" */
export async function similarWorks(workId: string, lim = 12): Promise<SimilarWork[]> {
  const { data, error } = await supabase.rpc('similar_works', { target: workId, lim })
  if (error) throw error
  return (data ?? []) as SimilarWork[]
}

/** Takip ettiklerinin şu an okuduğu / izlediği */
export async function friendsNow(lim = 20): Promise<FriendNow[]> {
  const { data, error } = await supabase.rpc('friends_now', { lim })
  if (error) throw error
  return (data ?? []) as FriendNow[]
}
