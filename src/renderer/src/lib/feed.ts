import { supabase } from './supabase'
import { emitFeedChanged } from './events'
import { onUserEvent } from './userChannel'
import type { EntryStatus, Profile, Work } from './types'

export const REACTIONS = ['❤️', '😂', '😮', '😢', '🔥', '👏'] as const
export type Reaction = (typeof REACTIONS)[number]

export type MiniProfile = Pick<Profile, 'id' | 'username' | 'display_name' | 'avatar_url'> & { is_private?: boolean }

export interface Poll {
  ends_at: string | null
  my_vote: string | null
  options: { id: string; label: string; votes: number }[]
}

export interface FeedPost {
  id: string
  body: string | null
  created_at: string
  quote_text: string | null
  quote_page: number | null
  repost_of: string | null
  author: MiniProfile & { is_private: boolean }
  work: Work | null
  entry: { status: EntryStatus; rating: number | null; review?: string | null; review_spoiler?: boolean } | null
  reactions: Partial<Record<Reaction, number>>
  my_reaction: Reaction | null
  comment_count: number
  repost_count: number
  reposted_by_me: boolean
  /** Bu gönderiyi ben yeniden paylaştıysam paylaşımım ve yorumum */
  my_repost?: { id: string; body: string | null } | null
  poll: Poll | null
  achievement: { id: string; tier: 'bronze' | 'silver' | 'gold' | 'legendary'; icon: string; category: string; rarity: number } | null
  /** yeniden paylaşılan orijinal (görülemiyorsa null) */
  repost?: FeedPost | null
}

export type FeedMode = 'following' | 'explore' | 'user' | 'post' | 'quotes' | 'work_quotes'

async function myId(): Promise<string> {
  const { data } = await supabase.auth.getSession()
  return data.session!.user.id
}

export async function getPosts(mode: FeedMode, opts: { target?: string; before?: string; off?: number; lim?: number } = {}): Promise<FeedPost[]> {
  const { data, error } = await supabase.rpc('get_posts', {
    mode,
    target: opts.target ?? null,
    before: opts.before ?? null,
    off: opts.off ?? 0,
    lim: opts.lim ?? 20
  })
  if (error) throw error
  return (data ?? []) as FeedPost[]
}

export interface NewPost {
  body?: string
  work_id?: string
  quote_text?: string
  quote_page?: number
  repost_of?: string
  poll_options?: string[]
  poll_hours?: number
  achievement_id?: string
}

export async function createPost(p: NewPost): Promise<string> {
  const { data, error } = await supabase.rpc('create_post', {
    body: p.body ?? null,
    work_id: p.work_id ?? null,
    quote_text: p.quote_text ?? null,
    quote_page: p.quote_page ?? null,
    repost_of: p.repost_of ?? null,
    poll_options: p.poll_options?.length ? p.poll_options : null,
    poll_hours: p.poll_hours ?? null,
    achievement_id: p.achievement_id ?? null
  })
  if (error) throw error
  emitFeedChanged()
  return data as string
}

export async function deletePost(id: string): Promise<void> {
  const { error } = await supabase.from('posts').delete().eq('id', id)
  if (error) throw error
  emitFeedChanged()
}

/** Yeniden paylaşımın yorumunu ekle / düzenle / kaldır (null: düz paylaşıma döner) */
export async function setRepostComment(id: string, body: string | null): Promise<void> {
  const { error } = await supabase.from('posts').update({ body: body?.trim() || null }).eq('id', id)
  if (error) throw error
  emitFeedChanged()
}

/** Düz yeniden paylaşımı geri al */
export async function undoRepost(originalId: string): Promise<void> {
  const { error } = await supabase.from('posts').delete().eq('repost_of', originalId).eq('author_id', await myId()).is('body', null)
  if (error) throw error
  emitFeedChanged()
}

export async function react(postId: string, emoji: Reaction | null): Promise<void> {
  const uid = await myId()
  const { error } = emoji
    ? await supabase.from('post_reactions').upsert({ post_id: postId, user_id: uid, emoji }, { onConflict: 'post_id,user_id' })
    : await supabase.from('post_reactions').delete().match({ post_id: postId, user_id: uid })
  if (error) throw error
}

export async function vote(postId: string, optionId: string | null): Promise<void> {
  const uid = await myId()
  const { error } = optionId
    ? await supabase.from('poll_votes').upsert({ post_id: postId, user_id: uid, option_id: optionId }, { onConflict: 'post_id,user_id' })
    : await supabase.from('poll_votes').delete().match({ post_id: postId, user_id: uid })
  if (error) throw error
}

// ------------------------------------------------------------------ Yorumlar
export interface Comment {
  id: string
  post_id: string
  parent_id: string | null
  body: string
  created_at: string
  author: MiniProfile
}

export async function getComments(postId: string): Promise<Comment[]> {
  const { data, error } = await supabase
    .from('post_comments')
    .select('id, post_id, parent_id, body, created_at, author:profiles!post_comments_author_id_fkey(id, username, display_name, avatar_url)')
    .eq('post_id', postId)
    .order('created_at')
  if (error) throw error
  return (data ?? []) as unknown as Comment[]
}

export async function addComment(postId: string, body: string, parentId?: string | null): Promise<void> {
  const { error } = await supabase.from('post_comments').insert({ post_id: postId, body: body.trim(), parent_id: parentId ?? null })
  if (error) throw error
}

export async function deleteComment(id: string): Promise<void> {
  const { error } = await supabase.from('post_comments').delete().eq('id', id)
  if (error) throw error
}

// ------------------------------------------------------------------ Bildirimler
export type NotificationKind = 'reaction' | 'comment' | 'reply' | 'mention' | 'repost' | 'follow' | 'follow_request' | 'follow_accepted' | 'achievement' | 'writing_like' | 'writing_comment' | 'new_chapter'
  | 'challenge_invite' | 'challenge_joined' | 'challenge_won' | 'loan_added' | 'loan_return_claimed' | 'loan_returned' | 'loan_due'
  | 'readalong_started' | 'readalong_stop_open' | 'readalong_nudge' | 'readalong_live' | 'readalong_due' | 'readalong_finished' | 'readalong_declined'

export interface AppNotification {
  id: string
  kind: NotificationKind
  emoji: string | null
  post_id: string | null
  comment_id: string | null
  read_at: string | null
  created_at: string
  achievement_id: string | null
  actor: MiniProfile
  post: { id: string; body: string | null; quote_text: string | null; work: { title: string } | null } | null
  writing_id: string | null
  chapter_id: string | null
  writing: { id: string; title: string } | null
  challenge_id?: string | null
  challenge?: { id: string; title: string } | null
  loan_id?: string | null
  loan?: { id: string; work: { title: string } | null } | null
  readalong_id?: string | null
  readalong?: { id: string; conversation_id: string | null; club_id: string | null; work: { title: string } | null } | null
}

const NOTIFICATION_COLUMNS = 'id, kind, emoji, post_id, comment_id, read_at, created_at, achievement_id, actor:profiles!notifications_actor_id_fkey(id, username, display_name, avatar_url), post:posts(id, body, quote_text, work:works(title)), writing_id, chapter_id, writing:writings(id, title), challenge_id, challenge:challenges(id, title), loan_id, loan:loans(id, work:works(title)), readalong_id, readalong:readalongs(id, conversation_id, club_id, work:works(title))'

export async function getNotifications(): Promise<AppNotification[]> {
  const { data, error } = await supabase
    .from('notifications')
    .select(NOTIFICATION_COLUMNS)
    .order('created_at', { ascending: false })
    .limit(60)
  if (error) throw error
  return (data ?? []) as unknown as AppNotification[]
}

export async function unreadCount(): Promise<number> {
  const { count, error } = await supabase.from('notifications').select('id', { count: 'exact', head: true }).is('read_at', null)
  if (error) throw error
  return count ?? 0
}

export async function markAllRead(): Promise<void> {
  const { error } = await supabase.from('notifications').update({ read_at: new Date().toISOString() }).is('read_at', null)
  if (error) throw error
  window.dispatchEvent(new Event(NOTIFICATIONS_READ))
}

/** Okundu sayılınca zil sayacı tazelensin */
export const NOTIFICATIONS_READ = 'rafta:notifications-read'

export async function markNotificationRead(id: string): Promise<void> {
  const { error } = await supabase.from('notifications').update({ read_at: new Date().toISOString() }).eq('id', id).is('read_at', null)
  if (error) throw error
  window.dispatchEvent(new Event(NOTIFICATIONS_READ))
}

/** Tek bildirim (sağ alttaki kutu için) */
export async function getNotification(id: string): Promise<AppNotification | null> {
  const { data, error } = await supabase
    .from('notifications')
    .select(NOTIFICATION_COLUMNS)
    .eq('id', id)
    .maybeSingle()
  if (error) throw error
  return (data ?? null) as unknown as AppNotification | null
}

/** Yeni bildirim gelince çağrılır (kişiye özel kanal) */
export function subscribeNotifications(userId: string, cb: (n: { id?: string; kind?: string }) => void): () => void {
  return onUserEvent(userId, 'notification', (p) => cb({ id: typeof p.id === 'string' ? p.id : undefined, kind: typeof p.kind === 'string' ? p.kind : undefined }))
}

// ------------------------------------------------------------------ Kişiler
export interface Suggestion {
  profile: MiniProfile & { bio: string | null }
  shared: number
  shared_titles: string[]
  followers: number
}

export async function suggestUsers(lim = 5): Promise<Suggestion[]> {
  const { data, error } = await supabase.rpc('suggest_users', { lim })
  if (error) throw error
  return (data ?? []) as Suggestion[]
}

/** @bahsetme otomatik tamamlama */
export async function searchUsers(prefix: string): Promise<MiniProfile[]> {
  const safe = prefix.replace(/[%_\\]/g, '\\$&')
  const { data, error } = await supabase
    .from('profiles')
    .select('id, username, display_name, avatar_url')
    .or(`username.ilike.${safe}%,display_name.ilike.${safe}%`)
    .eq('onboarded', true)
    .limit(6)
  if (error) throw error
  return data ?? []
}
