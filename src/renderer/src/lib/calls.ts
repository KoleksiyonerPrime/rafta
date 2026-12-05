import { supabase } from './supabase'

/** Sohbette süren bir arama */
export interface ActiveCall {
  id: string
  conversation_id: string
  started_by: string
  created_at: string
  participants: string[]
}

export interface CallRow {
  id: string
  conversation_id: string
  started_by: string
  created_at: string
  ended_at: string | null
}

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args)
  if (error) throw error
  return data as T
}

export const startCall = (conv: string) => rpc<string>('start_call', { conv })
export const joinCall = (c: string) => rpc<void>('join_call', { c })
export const callHeartbeat = (c: string) => rpc<string[] | null>('call_heartbeat', { c }).then((x) => x ?? [])
export const leaveCall = (c: string) => rpc<void>('leave_call', { c })
export const myActiveCalls = () => rpc<ActiveCall[] | null>('my_active_calls', {}).then((x) => x ?? [])

/** Üyesi olduğum sohbetlerde arama başlayınca / bitince (RLS yalnızca benimkileri gönderir) */
export function subscribeCalls(cb: (event: 'INSERT' | 'UPDATE', row: CallRow) => void): () => void {
  const ch = supabase
    .channel('calls:mine')
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'calls' }, (p) => cb('INSERT', p.new as CallRow))
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'calls' }, (p) => cb('UPDATE', p.new as CallRow))
    .subscribe()
  return () => { supabase.removeChannel(ch) }
}

/** Herkese açık STUN sunucuları (TURN yok: çok sıkı ağlarda bağlantı kurulamayabilir) */
export const ICE_SERVERS: RTCIceServer[] = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
  { urls: 'stun:stun.cloudflare.com:3478' }
]

export const MAX_CALL_SIZE = 8
