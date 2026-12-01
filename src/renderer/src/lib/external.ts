import type { WorkType } from './types'
import { toIso1 } from './languages'
import { normalizeIsbn } from './isbn'

/** Dış kaynaktan gelen, henüz katalogda olmayabilecek eser */
export interface ExternalWork {
  type: WorkType
  title: string
  original_title?: string
  alt_titles: string[]
  original_language?: string
  creators: string[]
  year?: number
  cover_url?: string
  description?: string
  isbn13?: string
  page_count?: number
  episode_count?: number
  source: 'tmdb' | 'googlebooks' | 'openlibrary'
  external_id: string
  /** TMDB arama sonucu: yönetmen, bölüm sayısı ve çeviriler eklenirken çekilir */
  needsDetails?: boolean
}

const TMDB_KEY = (import.meta.env.VITE_TMDB_API_KEY as string | undefined)?.trim()
const GB_KEY = (import.meta.env.VITE_GOOGLE_BOOKS_API_KEY as string | undefined)?.trim()
export const hasTmdb = Boolean(TMDB_KEY)

const yearOf = (s?: string | null) => {
  const y = parseInt((s ?? '').slice(0, 4), 10)
  return Number.isFinite(y) && y > 0 ? y : undefined
}
const uniq = (a: (string | undefined | null)[]) => [...new Set(a.filter((x): x is string => !!x && x.trim() !== ''))]

async function getJson<T>(url: URL, init?: RequestInit, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { ...init, signal })
  if (!res.ok) throw new Error(`${url.host} ${res.status}`)
  return res.json() as Promise<T>
}

// ------------------------------------------------------------------ TMDB
function tmdbUrl(path: string, params: Record<string, string>): [URL, RequestInit] {
  const url = new URL(`https://api.themoviedb.org/3${path}`)
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v)
  // v4 "Read Access Token" uzun bir JWT'dir; v3 anahtarı 32 karakter
  if (TMDB_KEY && TMDB_KEY.length > 40) return [url, { headers: { Authorization: `Bearer ${TMDB_KEY}` } }]
  url.searchParams.set('api_key', TMDB_KEY ?? '')
  return [url, {}]
}
const tmdbLang = (ui: string) => (ui === 'tr' ? 'tr-TR' : 'en-US')
const poster = (p?: string | null) => (p ? `https://image.tmdb.org/t/p/w342${p}` : undefined)

interface TmdbResult {
  id: number; media_type?: string; title?: string; name?: string; original_title?: string; original_name?: string
  original_language?: string; release_date?: string; first_air_date?: string; poster_path?: string | null; overview?: string
}

function fromTmdb(r: TmdbResult, mediaType: 'movie' | 'tv'): ExternalWork {
  const title = (r.title ?? r.name ?? '').trim()
  const original = (r.original_title ?? r.original_name)?.trim()
  return {
    type: mediaType === 'movie' ? 'movie' : 'series',
    title,
    original_title: original && original !== title ? original : undefined,
    alt_titles: uniq([original]).filter((t) => t !== title),
    original_language: toIso1(r.original_language),
    creators: [],
    year: yearOf(r.release_date ?? r.first_air_date),
    cover_url: poster(r.poster_path),
    description: r.overview || undefined,
    source: 'tmdb',
    external_id: `${mediaType}:${r.id}`,
    needsDetails: true
  }
}

export async function searchTmdb(q: string, uiLang: string, signal?: AbortSignal): Promise<ExternalWork[]> {
  if (!TMDB_KEY) return []
  const [url, init] = tmdbUrl('/search/multi', { query: q, language: tmdbLang(uiLang), include_adult: 'false' })
  const data = await getJson<{ results: TmdbResult[] }>(url, init, signal)
  return data.results
    .filter((r) => r.media_type === 'movie' || r.media_type === 'tv')
    .slice(0, 12)
    .map((r) => fromTmdb(r, r.media_type as 'movie' | 'tv'))
}

/** Letterboxd aktarımı için: ad + yıl ile film bul */
export async function findTmdbMovie(name: string, year?: number, uiLang = 'tr'): Promise<ExternalWork | null> {
  if (!TMDB_KEY) return null
  const params: Record<string, string> = { query: name, language: tmdbLang(uiLang), include_adult: 'false' }
  if (year) params.year = String(year)
  const [url, init] = tmdbUrl('/search/movie', params)
  const data = await getJson<{ results: TmdbResult[] }>(url, init)
  const hit = data.results[0]
  return hit ? fromTmdb(hit, 'movie') : null
}

interface TmdbTranslations { translations: { iso_639_1: string; data: { title?: string; name?: string } }[] }

/** Yönetmen/yaratıcı, bölüm sayısı ve diğer dillerdeki adları ekler */
export async function withTmdbDetails(w: ExternalWork, uiLang: string): Promise<ExternalWork> {
  if (w.source !== 'tmdb' || !w.needsDetails || !TMDB_KEY) return w
  const [kind, id] = w.external_id.split(':')
  const [url, init] = tmdbUrl(`/${kind}/${id}`, { language: tmdbLang(uiLang), append_to_response: kind === 'movie' ? 'credits,translations' : 'translations' })
  const d = await getJson<{
    credits?: { crew: { job: string; name: string }[] }
    created_by?: { name: string }[]
    number_of_episodes?: number
    translations?: TmdbTranslations
  }>(url, init)
  const creators = kind === 'movie'
    ? uniq((d.credits?.crew ?? []).filter((c) => c.job === 'Director').map((c) => c.name))
    : uniq((d.created_by ?? []).map((c) => c.name))
  // Türkçe, İngilizce ve Farsça adlar aramada bulunabilsin
  const translated = (d.translations?.translations ?? [])
    .filter((t) => ['tr', 'en', 'fa'].includes(t.iso_639_1))
    .map((t) => t.data.title || t.data.name)
  return {
    ...w,
    creators,
    episode_count: d.number_of_episodes || undefined,
    alt_titles: uniq([...w.alt_titles, ...translated]).filter((t) => t !== w.title),
    needsDetails: false
  }
}

// ------------------------------------------------------------------ Google Books
interface GbItem {
  id: string
  volumeInfo: {
    title?: string; subtitle?: string; authors?: string[]; publishedDate?: string; language?: string; description?: string
    pageCount?: number; imageLinks?: { thumbnail?: string; smallThumbnail?: string }
    industryIdentifiers?: { type: string; identifier: string }[]
  }
}

function fromGoogle(it: GbItem): ExternalWork | null {
  const v = it.volumeInfo
  if (!v.title) return null
  const isbn = v.industryIdentifiers?.find((i) => i.type === 'ISBN_13')?.identifier
    ?? normalizeIsbn(v.industryIdentifiers?.find((i) => i.type === 'ISBN_10')?.identifier ?? '') ?? undefined
  const thumb = v.imageLinks?.thumbnail ?? v.imageLinks?.smallThumbnail
  return {
    type: 'book',
    title: v.title.trim(),
    alt_titles: [],
    original_language: toIso1(v.language),
    creators: v.authors ?? [],
    year: yearOf(v.publishedDate),
    cover_url: thumb?.replace(/^http:/, 'https:').replace('&edge=curl', ''),
    description: v.description,
    isbn13: isbn,
    page_count: v.pageCount || undefined,
    source: 'googlebooks',
    external_id: it.id
  }
}

async function googleBooks(q: string, signal?: AbortSignal): Promise<ExternalWork[]> {
  const url = new URL('https://www.googleapis.com/books/v1/volumes')
  url.searchParams.set('q', q)
  url.searchParams.set('maxResults', '20')
  url.searchParams.set('printType', 'books')
  if (GB_KEY) url.searchParams.set('key', GB_KEY)
  const data = await getJson<{ items?: GbItem[] }>(url, undefined, signal)
  return (data.items ?? []).map(fromGoogle).filter((x): x is ExternalWork => !!x)
}

// ------------------------------------------------------------------ Open Library
interface OlDoc {
  key: string; title?: string; author_name?: string[]; first_publish_year?: number; cover_i?: number
  isbn?: string[]; language?: string[]; number_of_pages_median?: number
}

function fromOpenLibrary(d: OlDoc): ExternalWork | null {
  if (!d.title) return null
  return {
    type: 'book',
    title: d.title.trim(),
    alt_titles: [],
    // Birden çok dilde baskısı olan eserlerde orijinal dili kesin bilemeyiz
    original_language: d.language?.length === 1 ? toIso1(d.language[0]) : undefined,
    creators: d.author_name ?? [],
    year: d.first_publish_year,
    cover_url: d.cover_i ? `https://covers.openlibrary.org/b/id/${d.cover_i}-L.jpg` : undefined,
    isbn13: d.isbn?.find((i) => /^97[89]\d{10}$/.test(i)),
    page_count: d.number_of_pages_median || undefined,
    source: 'openlibrary',
    external_id: d.key.replace('/works/', '')
  }
}

async function openLibrary(params: Record<string, string>, signal?: AbortSignal): Promise<ExternalWork[]> {
  const url = new URL('https://openlibrary.org/search.json')
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v)
  url.searchParams.set('limit', '15')
  url.searchParams.set('fields', 'key,title,author_name,first_publish_year,cover_i,isbn,language,number_of_pages_median')
  const data = await getJson<{ docs: OlDoc[] }>(url, undefined, signal)
  return data.docs.map(fromOpenLibrary).filter((x): x is ExternalWork => !!x)
}

const bookKey = (w: ExternalWork) =>
  (w.title + '|' + (w.creators[0] ?? '')).toLocaleLowerCase('tr').normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^\p{L}\p{N}|]/gu, '')

/** İki kaynağı birleştirir; aynı kitap (ISBN veya başlık+yazar) bir kez görünür, eksik kapak tamamlanır */
function mergeBooks(lists: ExternalWork[][]): ExternalWork[] {
  const out: ExternalWork[] = []
  for (const w of lists.flat()) {
    const dup = out.find((o) => (o.isbn13 && o.isbn13 === w.isbn13) || bookKey(o) === bookKey(w))
    if (dup) {
      dup.cover_url ??= w.cover_url
      dup.isbn13 ??= w.isbn13
      dup.page_count ??= w.page_count
      dup.original_language ??= w.original_language
    } else {
      out.push({ ...w })
    }
  }
  return out
}

export async function searchBooks(q: string, signal?: AbortSignal): Promise<ExternalWork[]> {
  const results = await Promise.allSettled([googleBooks(q, signal), openLibrary({ q }, signal)])
  const ok = results.filter((r): r is PromiseFulfilledResult<ExternalWork[]> => r.status === 'fulfilled').map((r) => r.value)
  if (ok.length === 0) throw (results[0] as PromiseRejectedResult).reason
  return mergeBooks(ok).slice(0, 20)
}

export async function lookupIsbn(isbn13: string, signal?: AbortSignal): Promise<ExternalWork[]> {
  const results = await Promise.allSettled([googleBooks(`isbn:${isbn13}`, signal), openLibrary({ isbn: isbn13 }, signal)])
  const ok = results.filter((r): r is PromiseFulfilledResult<ExternalWork[]> => r.status === 'fulfilled').map((r) => r.value)
  return mergeBooks(ok).map((w) => ({ ...w, isbn13: w.isbn13 ?? isbn13 })).slice(0, 3)
}

/** Kaynağın kendi sayfası (eser kartında "kaynağı aç") */
export function sourceUrl(source: string, externalId: string | null): string | null {
  if (!externalId) return null
  if (source === 'tmdb') { const [k, id] = externalId.split(':'); return `https://www.themoviedb.org/${k}/${id}` }
  if (source === 'googlebooks') return `https://books.google.com/books?id=${externalId}`
  if (source === 'openlibrary') return `https://openlibrary.org/works/${externalId}`
  return null
}
