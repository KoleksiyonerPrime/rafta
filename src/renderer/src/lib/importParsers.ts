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
  /** IMDb kimliği (tt...): film/dizi kesin eşleşir */
  imdbId?: string
  /** Hiçbir kaynakta bulunamazsa elle eser oluşturma (yapıştırılan listelerde yanlış satırlar kataloğa girmesin) */
  noManual?: boolean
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


// ------------------------------------------------------------------ IMDb
// IMDb → Your Ratings / Watchlist / listeler → Export. Puanlı satır izlendi, puansız satır izlenecek sayılır.
const IMDB_TYPE: Record<string, WorkType> = {
  movie: 'movie', 'tv movie': 'movie', short: 'movie', 'tv short': 'movie', video: 'movie', 'tv special': 'movie',
  'tv series': 'series', 'tv mini series': 'series', 'tv miniseries': 'series', 'tv mini-series': 'series'
}

export function parseImdb(files: { name: string; text: string }[]): ImportRow[] {
  const byKey = new Map<string, ImportRow>()
  for (const f of files) {
    for (const r of parseCsv(f.text)) {
      const id = r['Const']
      const type = IMDB_TYPE[(r['Title Type'] || r['Type'] || '').toLowerCase()]
      if (!r['Title'] || !type) continue // bölümler, oyunlar, podcastler atlanır
      const rating = toInt(r['Your Rating'])
      const key = /^tt\d+$/.test(id) ? id : `${norm(r['Title'])}|${r['Year']}`
      const prev = byKey.get(key)
      if (prev && prev.status === 'completed' && !rating) continue // puanlı kayıt izleme listesindekini ezer, tersi değil
      byKey.set(key, {
        key,
        type,
        title: r['Title'],
        creator: r['Directors']?.split(',')[0]?.trim() || undefined,
        year: toInt(r['Year']),
        status: rating ? 'completed' : 'planned',
        rating: rating && rating <= 10 ? rating : undefined,
        finished_at: rating ? toDate(r['Date Rated']) : undefined,
        shelves: [],
        imdbId: /^tt\d+$/.test(id) ? id : undefined
      })
    }
  }
  return [...byKey.values()]
}

// ------------------------------------------------------------------ The StoryGraph
// StoryGraph → Manage Account → Export StoryGraph Library
const SG_STATUS: Record<string, EntryStatus> = {
  read: 'completed', 'currently-reading': 'in_progress', 'to-read': 'planned', 'did-not-finish': 'dropped', paused: 'in_progress'
}

export function parseStoryGraph(text: string): ImportRow[] {
  return parseCsv(text)
    .filter((r) => r['Title'])
    .map((r) => {
      const status = SG_STATUS[(r['Read Status'] || '').toLowerCase()] ?? 'planned'
      const stars = parseFloat(r['Star Rating'])
      return {
        key: r['ISBN/UID'] || r['Title'],
        type: 'book' as const,
        title: r['Title'],
        creator: r['Authors']?.split(',')[0]?.trim() || undefined,
        isbn13: normalizeIsbn(r['ISBN/UID'] ?? '') ?? undefined,
        status,
        rating: stars > 0 ? Math.max(1, Math.min(10, Math.round(stars * 2))) : undefined,
        finished_at: status === 'completed' ? toDate(r['Last Date Read']) : undefined,
        review: r['Review'] ? r['Review'].replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').trim() || undefined : undefined,
        times_completed: toInt(r['Read Count']),
        shelves: (r['Tags'] || '').split(',').map((t) => t.trim()).filter(Boolean)
      }
    })
}

// ------------------------------------------------------------------ Yapıştırılan liste (1000Kitap vb.)
// Her satır bir eser: "Kürk Mantolu Madonna - Sabahattin Ali", "Dune | Frank Herbert", "1. Körlük" ...
const LIST_NOISE = /^(\d+([.,]\d+)?\s*(sayfa|puan|okur|okudu|okuyor|inceleme|alıntı|kişi|k)?|okudu|okuyor|okuyacak|okuyacaklarım|okuduklarım|yarım bıraktı|incele|alıntı|daha fazla|tümü)$/i

export function parseTextList(text: string, type: WorkType, status: EntryStatus): ImportRow[] {
  const seen = new Set<string>()
  const rows: ImportRow[] = []
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/^\s*(\d+\s*[.)\-]|[-•*·▪►]+)\s*/, '').trim()
    if (line.length < 2 || LIST_NOISE.test(line) || !/\p{L}/u.test(line)) continue
    const parts = line.split(/\s+[-–—|]\s+|\t+/).map((x) => x.trim()).filter(Boolean)
    const title = parts[0].slice(0, 300)
    const creator = parts[1]?.slice(0, 200)
    const k = `${norm(title)}|${norm(creator ?? '')}`
    if (!norm(title) || seen.has(k)) continue
    seen.add(k)
    rows.push({ key: k, type, title, creator, status, shelves: [], noManual: true })
  }
  return rows
}
