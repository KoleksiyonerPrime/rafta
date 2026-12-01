import { parseCsv } from './csv'
import { normalizeIsbn } from './isbn'
import type { EntryStatus, WorkType } from './types'

export interface ImportRow {
  key: string
  type: WorkType
  title: string
  creator?: string
  year?: number
  isbn13?: string
  pages?: number
  status: EntryStatus
  rating?: number // 1-10
  started_at?: string
  finished_at?: string
  review?: string
  review_spoiler?: boolean
  times_completed?: number
  shelves: string[]
}

export const norm = (s: string) =>
  s.toLocaleLowerCase('tr').normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/\(.*?\)/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

const toDate = (s?: string) => {
  const m = s?.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})/)
  return m ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : undefined
}
const toInt = (s?: string) => {
  const n = parseInt(s ?? '', 10)
  return Number.isFinite(n) && n > 0 ? n : undefined
}

// ------------------------------------------------------------------ Goodreads
const GR_STATUS: Record<string, EntryStatus> = { read: 'completed', 'currently-reading': 'in_progress', 'to-read': 'planned' }

export function parseGoodreads(text: string): ImportRow[] {
  return parseCsv(text)
    .filter((r) => r['Title'])
    .map((r) => {
      const shelf = (r['Exclusive Shelf'] || 'read').toLowerCase()
      const status: EntryStatus = GR_STATUS[shelf] ?? (/(dnf|not-finish|abandon|yarim)/.test(shelf) ? 'dropped' : 'planned')
      const stars = toInt(r['My Rating'])
      const custom = (r['Bookshelves'] || '')
        .split(',')
        .map((s) => s.trim())
        .filter((s) => s && !GR_STATUS[s] && s !== shelf)
      return {
        key: r['Book Id'] || r['Title'],
        type: 'book' as const,
        title: r['Title'],
        creator: r['Author'] || undefined,
        year: toInt(r['Original Publication Year']) ?? toInt(r['Year Published']),
        isbn13: normalizeIsbn(r['ISBN13'].replace(/[="]/g, '')) ?? normalizeIsbn(r['ISBN'].replace(/[="]/g, '')) ?? undefined,
        pages: toInt(r['Number of Pages']),
        status,
        rating: stars ? stars * 2 : undefined, // 5 yıldız -> 10 üzerinden
        finished_at: status === 'completed' ? toDate(r['Date Read']) : undefined,
        review: r['My Review'] ? r['My Review'].replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '') : undefined,
        review_spoiler: r['Spoiler'] === 'true',
        times_completed: toInt(r['Read Count']),
        shelves: custom
      }
    })
}

// ------------------------------------------------------------------ Letterboxd
/** Letterboxd dışa aktarma zip'indeki CSV'ler: watched, ratings, diary, reviews, watchlist (birkaçı birden seçilebilir) */
export function parseLetterboxd(files: { name: string; text: string }[]): ImportRow[] {
  const byKey = new Map<string, ImportRow>()
  const ratedAt = new Map<string, string>() // aynı film birden çok kez puanlandıysa en yenisi geçerli
  // watchlist önce, diğerleri onu ezsin
  const order = ['watchlist', 'watched', 'ratings', 'diary', 'reviews']
  const sorted = [...files].sort((a, b) => order.findIndex((o) => a.name.includes(o)) - order.findIndex((o) => b.name.includes(o)))

  for (const f of sorted) {
    const isWatchlist = f.name.toLowerCase().includes('watchlist')
    for (const r of parseCsv(f.text)) {
      if (!r['Name']) continue
      const key = `${norm(r['Name'])}|${r['Year']}`
      const row = byKey.get(key) ?? {
        key, type: 'movie' as const, title: r['Name'], year: toInt(r['Year']), status: 'planned' as EntryStatus, shelves: []
      }
      if (!isWatchlist) {
        row.status = 'completed'
        const watched = toDate(r['Watched Date'] || r['Date'])
        if (watched && (!row.finished_at || watched > row.finished_at)) row.finished_at = watched
        if (r['Rewatch'] === 'Yes') row.times_completed = (row.times_completed ?? 1) + 1
      }
      const stars = parseFloat(r['Rating'])
      const when = r['Watched Date'] || r['Date'] || ''
      if (stars > 0 && when >= (ratedAt.get(key) ?? '')) {
        row.rating = Math.max(1, Math.round(stars * 2)) // 0.5-5 -> 1-10
        ratedAt.set(key, when)
      }
      if (r['Review']) row.review = r['Review']
      if (r['Tags']) row.shelves = [...new Set([...row.shelves, ...r['Tags'].split(',').map((t) => t.trim()).filter(Boolean)])]
      byKey.set(key, row)
    }
  }
  return [...byKey.values()]
}

