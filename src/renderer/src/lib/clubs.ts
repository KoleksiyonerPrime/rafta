import { supabase } from './supabase'
import type { Profile, Work } from './types'

type MiniProfile = Pick<Profile, 'id' | 'username' | 'display_name' | 'avatar_url'>

export interface Club {
  id: string
  name: string
  description: string | null
  is_public: boolean
  owner_id: string
  created_at: string
  work: Work
  member_count: number
  me: { role: 'owner' | 'member'; progress: number; finished: boolean } | null
  last_post_at: string | null
}

export interface ClubMember {
  user: MiniProfile
  role: 'owner' | 'member'
  progress: number
  finished: boolean
  updated_at: string
}

export type ClubDetail = Club & { invite_code: string | null; members: ClubMember[] }

export interface ClubPost {
  id: string
  body: string
  at_progress: number
  created_at: string
  author: MiniProfile
}

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args)
  if (error) throw error
  return data as T
}

export const listClubs = (mode: 'mine' | 'discover' | 'work', target?: string) =>
  rpc<Club[]>('list_clubs', { mode, target: target ?? null, lim: 40 }).then((r) => r ?? [])
export const getClub = (id: string) => rpc<ClubDetail | null>('get_club', { club: id })
export const getClubPosts = (id: string, before?: string) =>
  rpc<ClubPost[]>('get_club_posts', { club: id, before: before ?? null, lim: 50 }).then((r) => r ?? [])
export const clubByCode = (code: string) => rpc<Club | null>('club_by_code', { code })

export const createClub = (name: string, description: string, workId: string, isPublic: boolean) =>
  rpc<string>('create_club', { name, description, work: workId, is_public: isPublic })
export const updateClub = (id: string, name: string, description: string, workId: string, isPublic: boolean) =>
  rpc<void>('update_club', { club: id, name, description, work: workId, is_public: isPublic })
export const joinClub = (id: string, code?: string) => rpc<void>('join_club', { club: id, code: code ?? null })
export const resetInvite = (id: string) => rpc<string>('reset_club_invite', { club: id })
export const setClubProgress = (id: string, progress: number, finished = false) =>
  rpc<void>('set_club_progress', { club: id, progress, finished })
export const postClubMessage = (id: string, body: string) => rpc<string>('post_club_message', { club: id, body })

export async function leaveClub(id: string, userId: string): Promise<void> {
  const { error } = await supabase.from('club_members').delete().eq('club_id', id).eq('user_id', userId)
  if (error) throw error
}
export async function deleteClub(id: string): Promise<void> {
  const { error } = await supabase.from('clubs').delete().eq('id', id)
  if (error) throw error
}
export async function deleteClubPost(id: string): Promise<void> {
  const { error } = await supabase.from('club_posts').delete().eq('id', id)
  if (error) throw error
}

/** Eserin toplam sayfa/bölüm sayısı (bilinmiyorsa null) */
export const workTotal = (w: Work) => (w.type === 'book' ? w.page_count : w.type === 'series' ? w.episode_count : null)

/** Kulüp davet bağlantısı yerine kısa kod paylaşılır */
export const formatCode = (c: string) => c.toUpperCase().replace(/(.{4})(?=.)/g, '$1-')
export const parseCode = (c: string) => c.trim().toLowerCase().replace(/[^a-z0-9]/g, '')
