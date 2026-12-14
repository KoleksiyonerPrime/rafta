import { supabase } from './supabase'

export type ChallengeMetric = 'pages' | 'books' | 'watched' | 'episodes' | 'minutes' | 'hours'
export const CHALLENGE_METRICS: ChallengeMetric[] = ['pages', 'books', 'minutes', 'watched', 'episodes', 'hours']

export interface Challenge {
  id: string
  creator_id: string
  title: string
  metric: ChallengeMetric
  starts_at: string
  ends_at: string
  created_at: string
  finalized_at: string | null
  winner_ids: string[] | null
}

export interface MyChallenge {
  id: string
  title: string
  metric: ChallengeMetric
  starts_at: string
  ends_at: string
  finalized_at: string | null
  my_status: 'invited' | 'joined'
  creator_id: string
  i_won: boolean
  members: number
  my_score: number
  my_rank: number
}

export interface BoardMember {
  id: string
  username: string
  display_name: string | null
  avatar_url: string | null
  status: 'invited' | 'joined'
  joined: boolean
  score: number
  winner: boolean
}

export interface ChallengeBoard {
  challenge: Challenge
  my_status: 'invited' | 'joined' | 'declined' | null
  members: BoardMember[]
}

export interface LeaderRow {
  id: string
  username: string
  display_name: string | null
  avatar_url: string | null
  me: boolean
  score: number
}

export async function myChallenges(): Promise<MyChallenge[]> {
  const { data, error } = await supabase.rpc('my_challenges')
  if (error) throw error
  return (data ?? []) as MyChallenge[]
}

export async function challengeBoard(id: string): Promise<ChallengeBoard | null> {
  const { data, error } = await supabase.rpc('challenge_board', { p_challenge: id })
  if (error) throw error
  return (data ?? null) as ChallengeBoard | null
}

export async function createChallenge(title: string, metric: ChallengeMetric, starts: Date, ends: Date, invitees: string[]): Promise<string> {
  const { data, error } = await supabase.rpc('create_challenge', {
    p_title: title.trim(), p_metric: metric, p_starts: starts.toISOString(), p_ends: ends.toISOString(), p_invitees: invitees
  })
  if (error) throw error
  return data as string
}

export async function inviteToChallenge(id: string, invitees: string[]): Promise<void> {
  const { error } = await supabase.rpc('invite_to_challenge', { p_challenge: id, p_invitees: invitees })
  if (error) throw error
}

export async function answerChallenge(id: string, accept: boolean): Promise<void> {
  const { error } = await supabase.rpc('answer_challenge', { p_challenge: id, p_accept: accept })
  if (error) throw error
}

export async function leaveChallenge(id: string): Promise<void> {
  const { error } = await supabase.rpc('leave_challenge', { p_challenge: id })
  if (error) throw error
}

export async function monthlyLeaderboard(metric: ChallengeMetric, month: Date | null): Promise<LeaderRow[]> {
  const p = (n: number) => String(n).padStart(2, '0')
  const { data, error } = await supabase.rpc('monthly_leaderboard', {
    p_metric: metric, p_month: month ? `${month.getFullYear()}-${p(month.getMonth() + 1)}-01` : null
  })
  if (error) throw error
  return (data ?? []) as LeaderRow[]
}

export type ChallengePhase = 'upcoming' | 'running' | 'ended'
export function phaseOf(c: { starts_at: string; ends_at: string }, now = Date.now()): ChallengePhase {
  if (now < new Date(c.starts_at).getTime()) return 'upcoming'
  if (now < new Date(c.ends_at).getTime()) return 'running'
  return 'ended'
}

/** Kalan süre: "3 gün", "5 saat", "12 dk" */
export function remainingText(to: string, lang: string, now = Date.now()): string {
  const ms = Math.max(0, new Date(to).getTime() - now)
  const rtf = new Intl.RelativeTimeFormat(lang, { numeric: 'always', style: 'long' })
  const strip = (s: string) => s.replace(/^(in |within )/i, '').replace(/ sonra$/, '')
  const d = Math.floor(ms / 86400_000)
  if (d >= 1) return strip(rtf.format(d, 'day'))
  const h = Math.floor(ms / 3600_000)
  if (h >= 1) return strip(rtf.format(h, 'hour'))
  return strip(rtf.format(Math.max(1, Math.floor(ms / 60000)), 'minute'))
}
