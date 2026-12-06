import type { RealtimeChannel } from '@supabase/supabase-js'
import { supabase } from './supabase'

/**
 * Kişiye özel anlık kanal (user:<id>): veritabanı tetikleyicileri yalnızca ilgili kişilere yayın yapar.
 * Tüm abonelikler tek bir bağlantı kanalını paylaşır; son dinleyici gidince kanal kapanır.
 */
export type UserEvent =
  | 'message' | 'message_update' | 'notification' | 'membership' | 'read' | 'reaction' | 'call_insert' | 'call_update'

const EVENTS: UserEvent[] = ['message', 'message_update', 'notification', 'membership', 'read', 'reaction', 'call_insert', 'call_update']

type Handler = (payload: Record<string, unknown>) => void

let channel: RealtimeChannel | null = null
let owner: string | null = null
const handlers = new Map<UserEvent, Set<Handler>>()

function open(userId: string) {
  if (channel && owner === userId) return
  if (channel) supabase.removeChannel(channel)
  owner = userId
  const ch = supabase.channel(`user:${userId}`, { config: { private: true } })
  for (const ev of EVENTS) {
    ch.on('broadcast', { event: ev }, (msg) => {
      for (const h of handlers.get(ev) ?? []) {
        try { h((msg.payload ?? {}) as Record<string, unknown>) } catch (e) { console.error(e) }
      }
    })
  }
  ch.subscribe()
  channel = ch
}

function closeIfIdle() {
  for (const set of handlers.values()) if (set.size) return
  if (channel) supabase.removeChannel(channel)
  channel = null
  owner = null
}

export function onUserEvent(userId: string, event: UserEvent, h: Handler): () => void {
  if (!handlers.has(event)) handlers.set(event, new Set())
  handlers.get(event)!.add(h)
  open(userId)
  return () => {
    handlers.get(event)?.delete(h)
    // Aynı karede yeniden abone olan bileşenler için kapatmayı ertele
    setTimeout(closeIfIdle, 0)
  }
}

/** Birden çok olayı tek seferde dinle */
export function onUserEvents(userId: string, events: UserEvent[], h: (event: UserEvent, payload: Record<string, unknown>) => void): () => void {
  const offs = events.map((ev) => onUserEvent(userId, ev, (p) => h(ev, p)))
  return () => offs.forEach((off) => off())
}
