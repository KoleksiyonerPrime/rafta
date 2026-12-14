import { supabase } from './supabase'
import type { WorkType } from './types'

export interface MonthStat { month: string; pages: number; episodes: number; minutes: number; books: number; watched: number; hours?: number; games?: number }

export interface ReadingStats {
  can_view: boolean
  year: number | null
  streak: number
  best_streak: number
  years: number[]
  totals: {
    books: number; movies: number; series: number; pages: number; episodes: number; minutes: number
    sessions: number; book_pages: number; avg_rating: number | null; in_progress: number; planned: number
    /** Oyunlar (0043) */
    games?: number; games_full?: number; hours?: number
  }
  months: MonthStat[]
  creators: { name: string; count: number; type: WorkType }[]
  languages: { lang: string; count: number }[]
  /** Oyunların oynandığı platformlar (0043) */
  platforms?: { platform: string; count: number }[]
  ratings: { rating: number; count: number }[]
  decades: { decade: number; count: number }[]
  longest: { title: string; pages: number; work_id: string } | null
  top_rated: { work_id: string; title: string; type: WorkType; rating: number }[]
}

export async function getReadingStats(userId: string, year: number | null): Promise<ReadingStats> {
  const { data, error } = await supabase.rpc('reading_stats', { target: userId, yr: year })
  if (error) throw error
  return data as ReadingStats
}

/** Eksen için yuvarlak üst değer: 1, 2, 5 × 10^k */
export function niceMax(v: number): number {
  if (v <= 0) return 1
  const p = Math.pow(10, Math.floor(Math.log10(v)))
  for (const m of [1, 2, 5, 10]) if (m * p >= v) return m * p
  return 10 * p
}

/** 1.284 / 12,9 B / 1,2 Mn (dile göre kısaltılmış) */
export function compact(n: number, lang: string): string {
  return new Intl.NumberFormat(lang, { notation: n >= 10000 ? 'compact' : 'standard', maximumFractionDigits: 1 }).format(n)
}
