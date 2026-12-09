import type { RealtimeChannel } from '@supabase/supabase-js'
import { supabase } from './supabase'
import { onUserEvent, onUserEvents } from './userChannel'
import type { MiniProfile } from './feed'
import type { Work, WorkType } from './types'
import type { Attachment } from './chatFiles'

export const MESSAGE_REACTIONS = ['❤️', '😂', '😮', '😢', '🔥', '👍'] as const
export type MessageReaction = (typeof MESSAGE_REACTIONS)[number]

export type ConversationKind = 'direct' | 'group' | 'room'

export interface ChatMember extends MiniProfile {
  role: 'owner' | 'admin' | 'member'
  status: 'active' | 'request'
  last_read_at: string | null
}

export interface Conversation {
  id: string
  kind: ConversationKind
  title: string | null
  created_at: string
  last_message_at: string | null
  my_status: 'active' | 'request'
  my_role: 'owner' | 'admin' | 'member'
  muted: boolean
  last_read_at: string | null
  work: { id: string; title: string; type: WorkType; cover_url: string | null; creators: string[]; year: number | null } | null
  member_count: number
  members: ChatMember[]
  last_message: {
    id: string; body: string | null; sender_id: string | null; created_at: string
    deleted: boolean; work_title: string | null; has_post: boolean; call?: 'missed' | 'answered' | null
  } | null
  unread: number
}

export interface Message {
  id: string
  conversation_id: string
  sender_id: string | null
  body: string | null
  reply_to: string | null
  work_id: string | null
  post_id: string | null
  created_at: string
  edited_at: string | null
  deleted_at: string | null
  call_id?: string | null
  attachment?: Attachment | null
  /** Birlikte okuma: bu durağı bitirmeyen bulanık görür */
  ra_stop?: number | null
  call?: { created_at: string; answered_at: string | null; ended_at: string | null; started_by: string } | null
  work?: Work | null
  reactions?: { user_id: string; emoji: MessageReaction }[]
}

const MESSAGE_SELECT = '*, work:works(*), reactions:message_reactions(user_id, emoji), call:calls(created_at, answered_at, ended_at, started_by)'

async function myId(): Promise<string> {
  const { data } = await supabase.auth.getSession()
  return data.session!.user.id
}

export async function myConversations(): Promise<Conversation[]> {
  const { data, error } = await supabase.rpc('my_conversations')
  if (error) throw error
  return (data ?? []) as Conversation[]
}

export async function getMessages(conversationId: string, before?: string, limit = 50): Promise<Message[]> {
  let q = supabase.from('messages').select(MESSAGE_SELECT).eq('conversation_id', conversationId).order('created_at', { ascending: false }).limit(limit)
  if (before) q = q.lt('created_at', before)
  const { data, error } = await q
  if (error) throw error
  return ((data ?? []) as Message[]).reverse()
}

export async function getMessage(id: string): Promise<Message | null> {
  const { data } = await supabase.from('messages').select(MESSAGE_SELECT).eq('id', id).maybeSingle()
  return data as Message | null
}

export async function sendMessage(m: { conversation_id: string; body?: string; reply_to?: string | null; work_id?: string; post_id?: string; attachment?: Attachment | null; ra_stop?: number | null }): Promise<Message> {
  const row: Record<string, unknown> = { conversation_id: m.conversation_id, body: m.body?.trim() || null, reply_to: m.reply_to ?? null, work_id: m.work_id ?? null, post_id: m.post_id ?? null, sender_id: await myId() }
  if (m.attachment) row.attachment = m.attachment
  if (m.ra_stop) row.ra_stop = m.ra_stop
  const { data, error } = await supabase
    .from('messages')
    .insert(row)
    .select(MESSAGE_SELECT)
    .single()
  if (error) throw error
  return data as Message
}

export async function editMessage(id: string, body: string): Promise<void> {
  const { error } = await supabase.from('messages').update({ body }).eq('id', id)
  if (error) throw error
}

export async function unsendMessage(id: string): Promise<void> {
  const { error } = await supabase.from('messages').update({ deleted_at: new Date().toISOString() }).eq('id', id)
  if (error) throw error
}

export async function reactToMessage(messageId: string, emoji: MessageReaction | null): Promise<void> {
  const uid = await myId()
  const { error } = emoji
    ? await supabase.from('message_reactions').upsert({ message_id: messageId, user_id: uid, emoji }, { onConflict: 'message_id,user_id' })
    : await supabase.from('message_reactions').delete().match({ message_id: messageId, user_id: uid })
  if (error) throw error
}

export async function markRead(conversationId: string): Promise<void> {
  const uid = await myId()
  await supabase.from('conversation_members').update({ last_read_at: new Date().toISOString() }).match({ conversation_id: conversationId, user_id: uid })
}

export async function setMuted(conversationId: string, muted: boolean): Promise<void> {
  const uid = await myId()
  const { error } = await supabase.from('conversation_members').update({ muted }).match({ conversation_id: conversationId, user_id: uid })
  if (error) throw error
}

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args)
  if (error) throw error
  return data as T
}

export const startDirect = (other: string) => rpc<string>('start_direct_conversation', { other })
export const answerRequest = (conv: string, accept: boolean) => rpc<void>('answer_conversation_request', { conv, accept })
export const createGroup = (title: string, members: string[]) => rpc<string>('create_group', { title, members })
export const addGroupMembers = (conv: string, members: string[]) => rpc<void>('add_group_members', { conv, members })
export const removeGroupMember = (conv: string, member: string) => rpc<void>('remove_group_member', { conv, member })
export const renameGroup = (conv: string, title: string) => rpc<void>('rename_group', { conv, title })
export const setGroupAdmin = (conv: string, member: string, makeAdmin: boolean) => rpc<void>('set_group_admin', { conv, member, make_admin: makeAdmin })
export const openWorkRoom = (work: string) => rpc<string>('open_work_room', { work })
export const leaveRoom = (conv: string) => rpc<void>('leave_room', { conv })
export const workRoomInfo = (work: string) =>
  rpc<{ conversation_id: string; members: number; joined: boolean } | null>('work_room_info', { work })

// ------------------------------------------------------------------ Anlık bağlantılar

/** Üye olduğum tüm sohbetlerdeki mesaj değişiklikleri (kişiye özel kanaldan; yalnızca üyesi olduklarım gelir) */
export function subscribeAllMessages(userId: string, cb: (event: 'INSERT' | 'UPDATE', m: Message) => void): () => void {
  return onUserEvents(userId, ['message', 'message_update'], (ev, p) => cb(ev === 'message' ? 'INSERT' : 'UPDATE', p as unknown as Message))
}

/** Tepkiler ve okundu bilgisi değişince sohbet ekranını tazele */
export function subscribeConversationExtras(userId: string, conversationId: string, onReaction: () => void, onReadState: () => void): () => void {
  return onUserEvents(userId, ['reaction', 'read'], (ev, p) => {
    if (p.conversation_id !== conversationId) return
    if (ev === 'reaction') onReaction()
    else onReadState()
  })
}

/** Üyelik değişince (yeni istek, gruba eklenme) listeyi tazele */
export function subscribeMemberships(userId: string, cb: () => void): () => void {
  return onUserEvent(userId, 'membership', () => cb())
}

/**
 * Çevrimiçi kişiler: 45 saniyede bir sinyal gönderilir, yanıtta yalnızca görmeye izin olan
 * (karşılıklı takipleşilen ya da sohbet edilen) çevrimiçi kişiler gelir.
 */
export const PRESENCE_REFRESH = 'rafta:presence-refresh'
export function joinPresence(_userId: string, onChange: (online: Set<string>) => void): () => void {
  let stopped = false
  let inflight = false
  const tick = async () => {
    if (inflight || stopped) return
    inflight = true
    try {
      const ids = await rpc<string[] | null>('presence_ping', { active: true })
      if (!stopped) onChange(new Set(ids ?? []))
    } catch { /* çevrimdışı: sonraki turda tekrar */ } finally { inflight = false }
  }
  tick()
  const timer = setInterval(tick, 45_000)
  window.addEventListener('focus', tick)
  window.addEventListener('online', tick)
  window.addEventListener(PRESENCE_REFRESH, tick)
  return () => {
    stopped = true
    clearInterval(timer)
    window.removeEventListener('focus', tick)
    window.removeEventListener('online', tick)
    window.removeEventListener(PRESENCE_REFRESH, tick)
    // Çıkış yapılmadıysa sinyal kesilince 90 saniyede çevrimdışı görünür (çıkışta hemen: auth.signOut)
  }
}

/** "Çevrimiçi durumumu gizle" (karşılıklı: gizleyen kimseyi görmez) */
export async function getPresenceHidden(): Promise<boolean> {
  const { data } = await supabase.from('user_presence').select('hidden').maybeSingle()
  return !!data?.hidden
}
export async function setPresenceHidden(hidden: boolean): Promise<void> {
  await rpc<void>('set_presence_hidden', { h: hidden })
  window.dispatchEvent(new Event(PRESENCE_REFRESH))
}

/** "yazıyor…" göstergesi (yayın kanalı, veritabanına yazılmaz) */
export function typingChannel(conversationId: string, me: MiniProfile, onTyping: (user: MiniProfile) => void) {
  const ch: RealtimeChannel = supabase.channel(`typing:${conversationId}`, { config: { broadcast: { self: false } } })
  ch.on('broadcast', { event: 'typing' }, ({ payload }) => { if (payload?.id !== me.id) onTyping(payload as MiniProfile) }).subscribe()
  let last = 0
  return {
    ping() {
      // en fazla 2 saniyede bir gönder
      if (Date.now() - last < 2000) return
      last = Date.now()
      ch.send({ type: 'broadcast', event: 'typing', payload: { id: me.id, username: me.username, display_name: me.display_name, avatar_url: me.avatar_url } })
    },
    close() { supabase.removeChannel(ch) }
  }
}

/** Sohbet listesinde gösterilecek ad ve görsel */
export function conversationDisplay(c: Conversation, myId: string): { title: string; avatar: MiniProfile | null; other: ChatMember | null } {
  if (c.kind === 'direct') {
    const other = c.members.find((m) => m.id !== myId) ?? null
    return { title: other?.display_name ?? other?.username ?? '?', avatar: other, other }
  }
  if (c.kind === 'room') return { title: c.work?.title ?? '#', avatar: null, other: null }
  return { title: c.title ?? c.members.filter((m) => m.id !== myId).map((m) => m.display_name).join(', '), avatar: null, other: null }
}
