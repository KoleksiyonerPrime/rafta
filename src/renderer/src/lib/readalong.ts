import { supabase } from './supabase'
import type { WorkType } from './types'

/** Durak birimi: kitap sayfası, bölüm (Rafta yazısı ya da kitap bölümü), dizi bölümü, film dakikası */
export type RaUnit = 'page' | 'chapter' | 'episode' | 'minute'

export interface RaStop {
  idx: number
  label: string
  end_at: number
  due_on: string | null
  opened_at: string | null
}

export interface RaMember {
  id: string
  username: string
  display_name: string | null
  avatar_url: string | null
  status: 'invited' | 'joined'
  done_upto: number
  live: boolean
  nudged_at: string | null
  updated_at: string
}

export interface ReadAlong {
  id: string
  creator_id: string
  conversation_id: string | null
  club_id: string | null
  unit: RaUnit
  current_stop: number
  stop_opened_at: string
  status: 'active' | 'finished' | 'cancelled'
  created_at: string
  finished_at: string | null
  live: { started_at: string; by: string; minutes: number } | null
  can_manage: boolean
  work: {
    id: string; type: WorkType; title: string; creators: string[]; cover_url: string | null
    page_count: number | null; episode_count: number | null; writing_id: string | null
  }
  stops: RaStop[]
  members: RaMember[]
}

export interface RaPost {
  id: string
  stop: number
  body: string
  created_at: string
  author: { id: string; username: string; display_name: string | null; avatar_url: string | null }
}

export interface RaContext { conversationId?: string | null; clubId?: string | null }
export interface StopDraft { label: string; end_at: number; due_on?: string | null }

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args)
  if (error) throw error
  return data as T
}

export const readAlongFor = (c: RaContext) => rpc<ReadAlong | null>('readalong_for', { p_conv: c.conversationId ?? null, p_club: c.clubId ?? null })
export const getReadAlong = (id: string) => rpc<ReadAlong | null>('readalong_get', { ra: id })
export const createReadAlong = (c: RaContext, workId: string, unit: RaUnit, stops: StopDraft[]) =>
  rpc<string>('create_readalong', { p_conv: c.conversationId ?? null, p_club: c.clubId ?? null, p_work: workId, p_unit: unit, p_stops: stops })
export const joinReadAlong = (id: string) => rpc<void>('readalong_join', { ra: id })
export const leaveReadAlong = (id: string) => rpc<void>('readalong_leave', { ra: id })
/** Daveti reddet: başlatana haber gider; davetli kimse kalmazsa okuma iptal olur */
export const declineReadAlong = (id: string) => rpc<void>('readalong_decline', { ra: id })
/** Başlatan dışında kimse katılmadı mı (davet yanıt bekliyor; duraklar ilerlemez) */
export const raPending = (ra: ReadAlong) => ra.status === 'active' && ra.members.filter((m) => m.status === 'joined').length < 2
export const markStops = (id: string, upto: number) => rpc<{ advanced: boolean }>('readalong_mark', { ra: id, p_upto: upto })
export const forceAdvance = (id: string) => rpc<void>('readalong_force_advance', { ra: id })
export const nudge = (id: string, target: string) => rpc<void>('readalong_nudge', { ra: id, target })
export const setStops = (id: string, stops: StopDraft[]) => rpc<void>('readalong_set_stops', { ra: id, p_stops: stops })
export const cancelReadAlong = (id: string) => rpc<void>('readalong_cancel', { ra: id })
export const startLive = (id: string, minutes: number) => rpc<void>('readalong_live_start', { ra: id, p_minutes: minutes })
export const joinLive = (id: string, join: boolean) => rpc<void>('readalong_live_join', { ra: id, p_join: join })
export const endLive = (id: string) => rpc<void>('readalong_live_end', { ra: id })
export const postToStop = (id: string, stop: number, body: string) => rpc<string>('readalong_post', { ra: id, p_stop: stop, p_body: body })
export const deleteRaPost = (postId: string) => rpc<void>('readalong_delete_post', { p_id: postId })
export const raPosts = (id: string) => rpc<{ posts: RaPost[]; locked: Record<string, number> } | null>('readalong_posts_for', { ra: id })
export const readAlongDueCheck = () => rpc<number>('readalong_due_check', {})

// ---------------------------------------------------------------------
// Yardımcılar
// ---------------------------------------------------------------------

/** Eser türüne göre varsayılan durak birimi */
export function defaultUnit(type: WorkType, isWriting: boolean): RaUnit {
  if (isWriting) return 'chapter'
  if (type === 'series') return 'episode'
  if (type === 'movie') return 'minute'
  return 'page'
}

/** Toplam uzunluk (sayfa / bölüm / dakika) için eşit duraklar */
export function evenStops(total: number, step: number, unit: RaUnit, labelFor: (from: number, to: number, n: number) => string): StopDraft[] {
  const out: StopDraft[] = []
  const s = Math.max(1, Math.round(step))
  for (let from = 1, n = 1; from <= total && out.length < 200; from += s, n++) {
    const to = Math.min(total, from + s - 1)
    out.push({ label: labelFor(from, to, n), end_at: unit === 'minute' ? to : to })
  }
  return out
}

/** Duraklara tarih ata: ilk durak `start` gününden itibaren her biri `days` gün */
export function scheduleStops(stops: StopDraft[], start: Date, days: number): StopDraft[] {
  return stops.map((s, i) => {
    const d = new Date(start)
    d.setDate(d.getDate() + days * (i + 1) - 1)
    return { ...s, due_on: localDate(d) }
  })
}

export const localDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

export function myMember(ra: ReadAlong, me: string): RaMember | undefined {
  return ra.members.find((m) => m.id === me)
}

/** Açık durakta bekleyenler (katılıp bitirmeyenler) */
export function waitingFor(ra: ReadAlong): RaMember[] {
  return ra.members.filter((m) => m.status === 'joined' && m.done_upto < ra.current_stop)
}

/** Durak 3+ gündür açık mı (yönetici beklemeden açabilir) */
export const canForce = (ra: ReadAlong) => Date.now() - new Date(ra.stop_opened_at).getTime() >= 3 * 86400_000

/**
 * Tempo tahmini: tamamlanan durakların ortalama süresiyle kalan durakların biteceği gün.
 * Henüz durak bitmediyse null.
 */
export function finishEstimate(ra: ReadAlong): Date | null {
  const opened = ra.stops.filter((s) => s.opened_at).map((s) => new Date(s.opened_at!).getTime())
  if (opened.length < 2) return null
  const per = (opened[opened.length - 1] - opened[0]) / (opened.length - 1)
  const remaining = ra.stops.length - ra.current_stop + 1
  return new Date(new Date(ra.stop_opened_at).getTime() + per * remaining)
}

export function liveEndsAt(ra: ReadAlong): number | null {
  return ra.live ? new Date(ra.live.started_at).getTime() + ra.live.minutes * 60_000 : null
}

export function raErrorKey(e: unknown): string {
  const msg = (e as { message?: string })?.message ?? ''
  for (const k of ['already active', 'not a member', 'stop not open', 'nudged recently', 'too early', 'finish first', 'finish stop first',
    'live already', 'not allowed', 'stops out of order', 'readalong closed', 'rate limit']) {
    if (msg.includes(k)) return `readalong.errors.${k.replace(/ (\w)/g, (_, c: string) => c.toUpperCase())}`
  }
  return 'readalong.errors.generic'
}
