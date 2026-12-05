import { useSyncExternalStore } from 'react'
import { supabase } from './supabase'
import type { MiniProfile } from './feed'

export type ReportKind = 'user' | 'post' | 'comment' | 'writing' | 'writing_comment' | 'message'
export const REPORT_REASONS = ['spam', 'harassment', 'hate', 'sexual', 'violence', 'self_harm', 'impersonation', 'copyright', 'other'] as const
export type ReportReason = (typeof REPORT_REASONS)[number]

async function myId(): Promise<string> {
  const { data } = await supabase.auth.getSession()
  return data.session!.user.id
}

// ------------------------------------------------------------ Engellediklerim (uygulama genelinde önbellek)
let blocked = new Set<string>()
let loaded = false
const listeners = new Set<() => void>()
const emit = () => { for (const l of listeners) l() }

export async function loadBlocks(): Promise<void> {
  const { data } = await supabase.from('user_blocks').select('blocked_id')
  blocked = new Set((data ?? []).map((r) => r.blocked_id as string))
  loaded = true
  emit()
}

/** Engellediğim kişilerin kimlikleri (grup sohbetinde mesajlarını gizlemek için) */
export function useBlockedIds(): Set<string> {
  return useSyncExternalStore(
    (cb) => { listeners.add(cb); if (!loaded) { loaded = true; loadBlocks().catch(() => {}) } return () => listeners.delete(cb) },
    () => blocked
  )
}
export const isBlockedLocally = (id: string | null | undefined) => !!id && blocked.has(id)

export async function blockUser(id: string): Promise<void> {
  const { error } = await supabase.from('user_blocks').insert({ blocker_id: await myId(), blocked_id: id })
  if (error && error.code !== '23505') throw error
  blocked = new Set(blocked).add(id); emit()
}

export async function unblockUser(id: string): Promise<void> {
  const { error } = await supabase.from('user_blocks').delete().eq('blocked_id', id)
  if (error) throw error
  const next = new Set(blocked); next.delete(id); blocked = next; emit()
}

export async function muteUser(id: string, mute: boolean): Promise<void> {
  const { error } = mute
    ? await supabase.from('user_mutes').insert({ muter_id: await myId(), muted_id: id })
    : await supabase.from('user_mutes').delete().eq('muted_id', id)
  if (error && error.code !== '23505') throw error
}

export interface ListedUser { created_at: string; user: MiniProfile }

export async function listBlocked(): Promise<ListedUser[]> {
  const { data, error } = await supabase.from('user_blocks')
    .select('created_at, user:profiles!user_blocks_blocked_id_fkey(id, username, display_name, avatar_url)')
    .order('created_at', { ascending: false })
  if (error) throw error
  return data as unknown as ListedUser[]
}

export async function listMuted(): Promise<ListedUser[]> {
  const { data, error } = await supabase.from('user_mutes')
    .select('created_at, user:profiles!user_mutes_muted_id_fkey(id, username, display_name, avatar_url)')
    .order('created_at', { ascending: false })
  if (error) throw error
  return data as unknown as ListedUser[]
}

/** Birebir sohbette karşı tarafla aramızda engel var mı? */
export async function dmBlocked(conversationId: string): Promise<boolean> {
  const { data } = await supabase.rpc('dm_blocked', { conv: conversationId })
  return !!data
}

export async function report(kind: ReportKind, id: string, reason: ReportReason, details: string): Promise<void> {
  const { error } = await supabase.from('reports').insert({ target_kind: kind, target_id: id, reason, details: details.trim() || null })
  if (error) throw error
}

// ------------------------------------------------------------ Yönetici
export interface AdminReport {
  id: string
  target_kind: ReportKind
  target_id: string
  reason: ReportReason
  details: string | null
  snapshot: string | null
  status: 'open' | 'resolved' | 'dismissed'
  created_at: string
  handled_at: string | null
  same_target: number
  reporter: MiniProfile | null
  target_user: MiniProfile | null
  post_id: string | null
  writing_id: string | null
  chapter_id: string | null
  exists: boolean
}

export async function adminReports(status: 'open' | 'all' = 'open'): Promise<AdminReport[]> {
  const { data, error } = await supabase.rpc('admin_reports', { status_filter: status, lim: 100, off: 0 })
  if (error) throw error
  return data as AdminReport[]
}

export async function handleReport(id: string, action: 'dismiss' | 'resolve' | 'remove'): Promise<void> {
  const { error } = await supabase.rpc('admin_handle_report', { report: id, action })
  if (error) throw error
}
