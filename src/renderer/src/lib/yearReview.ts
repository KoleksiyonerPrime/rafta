import { supabase } from './supabase'
import type { WorkType } from './types'

export interface ReviewWork {
  id: string
  title: string
  type: WorkType
  cover_url: string | null
  creators: string[]
  rating: number | null
  finished_at: string
  page_count: number | null
}

export interface YearReview {
  year: number
  can_view: boolean
  counts: Record<WorkType, number>
  pages: number
  episodes: number
  /** Oyunlar (0043): o yıl oynanan saat ve %100 bitirilen oyun */
  hours?: number
  full_completions?: number
  avg_rating: number | null
  top_rated: ReviewWork[]
  top_creator: { name: string; count: number } | null
  languages: { lang: string; count: number }[]
  language_count: number
  months: number[]
  longest_book: ReviewWork | null
  first: ReviewWork | null
  last: ReviewWork | null
  reviews: number
  rewatches: number
  quotes: number
  posts: number
  achievements: number
}

export async function getYearReview(userId: string, year?: number): Promise<YearReview> {
  const { data, error } = await supabase.rpc('year_in_review', { target: userId, yr: year ?? null })
  if (error) throw error
  return data as YearReview
}

export const totalDone = (r: YearReview) => r.counts.book + r.counts.movie + r.counts.series + (r.counts.game ?? 0)

/** Yılın kişiliği: en baskın özellikten bir etiket (çeviri anahtarı) */
export function persona(r: YearReview): string {
  const { book, movie, series } = r.counts
  if (totalDone(r) === 0) return 'none'
  if (r.language_count >= 5) return 'globetrotter'
  if (book > 0 && movie > 0 && series > 0 && Math.max(book, movie, series) < 2 * Math.min(book, movie, series) + 2) return 'omnivore'
  const game = r.counts.game ?? 0
  if (game > book + movie + series) return 'gamer'
  if (book >= movie + series) return r.pages >= 5000 ? 'bookworm' : 'reader'
  if (series > movie) return r.episodes >= 100 ? 'binger' : 'serieslover'
  return movie >= 50 ? 'cinephile' : 'moviegoer'
}

/** Bayram/hafta sonu değil: en çok bitirdiğin ay (0-11), yoksa -1 */
export function busiestMonth(r: YearReview): number {
  const max = Math.max(...r.months)
  return max > 0 ? r.months.indexOf(max) : -1
}

/** Aralık ve Ocak'ta özet akışta öne çıkar (Ocak'ta geçen yılın özeti) */
export function seasonalReviewYear(now = new Date()): number | null {
  if (now.getMonth() === 11) return now.getFullYear()
  if (now.getMonth() === 0) return now.getFullYear() - 1
  return null
}
