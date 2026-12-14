import type { WorkType } from './types'
import { toIso1 } from './languages'
import { normalizeIsbn } from './isbn'
import { supabase } from './supabase'
import { WD_PLATFORM, guessHasStory, sortPlatforms } from './games'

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
  /** Kitaplarda yayınevi (Google Books) */
  publisher?: string
  /** Oyunlarda çıktığı platformlar (Wikidata P400) */
  platforms?: string[]
  /** Oyunlarda hikaye tahmini (tür/oyun modu); bilinmiyorsa yok */
  has_story?: boolean
  source: 'tmdb' | 'wikidata' | 'tvmaze' | 'googlebooks' | 'openlibrary'
  external_id: string
  /** Yönetmen/yaratıcı, bölüm sayısı ve diğer adlar eklenirken çekilir */
  needsDetails?: boolean
  /** Sadece uygulama içinde: eklenirken adları çekilecek yönetmen/yaratıcı (Wikidata) */
  creatorIds?: string[]
  /** Sadece uygulama içinde: Wikidata dizisinin TVmaze karşılığı (kopyaları birleştirmek için) */
  tvmazeId?: string
  /** Sadece uygulama içinde: Wikidata kaydının TMDB karşılığı ('movie:123' / 'tv:456') */
  tmdbId?: string
  /** Sadece uygulama içinde: TMDB popülerliği (sıralama için) */
  popularity?: number
}

const GB_KEY = (import.meta.env.VITE_GOOGLE_BOOKS_API_KEY as string | undefined)?.trim()

const yearOf = (s?: string | null) => {
  const y = parseInt((s ?? '').replace(/^\+/, '').slice(0, 4), 10)
  return Number.isFinite(y) && y > 0 ? y : undefined
}
const uniq = (a: (string | undefined | null)[]) => [...new Set(a.filter((x): x is string => !!x && x.trim() !== '').map((x) => x.trim()))]
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function getJson<T>(url: URL, init?: RequestInit, signal?: AbortSignal, retries = 3): Promise<T> {
  // Wikimedia ve TVmaze yoğunlukta 429 döndürür: söylenen süre kadar bekleyip birkaç kez yeniden dene
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { ...init, signal })
    if (res.status === 429 && attempt < retries) {
      const wait = Math.min(Number(res.headers.get('retry-after')) || 2, 10)
      await sleep(wait * 1000)
      continue
    }
    if (!res.ok) throw new Error(`${url.host} ${res.status}`)
    return res.json() as Promise<T>
  }
}

function apiUrl(base: string, params: Record<string, string>): URL {
  const url = new URL(base)
  for (const [k, v] of Object.entries({ ...params, format: 'json', origin: '*' })) url.searchParams.set(k, v)
  return url
}

// ------------------------------------------------------------------ Filmler: Wikidata (+ Vikipedi afişleri)
// Anahtar gerekmez. Türkçe, Farsça, İngilizce... her dildeki adla bulunur.
const FILM_CLASSES = [
  'Q11424', 'Q24869', 'Q202866', 'Q29168811', 'Q20650540', 'Q506240', 'Q93204', 'Q24862', 'Q226730', 'Q17123180',
  'Q1257444', 'Q229390', 'Q52207399', 'Q130232', 'Q157443', 'Q188473', 'Q200092', 'Q2484376', 'Q471839', 'Q859369', 'Q1146335'
]
const SERIES_CLASSES = ['Q5398426', 'Q1259759', 'Q63952888', 'Q526877', 'Q581714', 'Q117467246']
// Kitaplar: edebi eser, yazılı eser, roman, kitap, öykü, öykü kitabı
const BOOK_CLASSES = ['Q7725634', 'Q47461344', 'Q8261', 'Q571', 'Q49084', 'Q1279564']
// Oyunlar: video oyunu, video oyunu yeniden yapımı
const GAME_CLASSES = ['Q7889', 'Q4393107']
const GAME_SET = new Set(GAME_CLASSES)
const FILM_SET = new Set(FILM_CLASSES)
const SERIES_SET = new Set(SERIES_CLASSES)
const BOOK_SET = new Set(BOOK_CLASSES)

// Wikidata dil öğesi -> ISO 639-1
const WD_LANG: Record<string, string> = {
  Q1860: 'en', Q256: 'tr', Q9168: 'fa', Q13955: 'ar', Q36368: 'ku', Q9292: 'az', Q188: 'de', Q150: 'fr', Q1321: 'es',
  Q652: 'it', Q5146: 'pt', Q7737: 'ru', Q9129: 'el', Q7411: 'nl', Q9027: 'sv', Q809: 'pl', Q5287: 'ja', Q9176: 'ko',
  Q7850: 'zh', Q727694: 'zh', Q9186: 'zh', Q1568: 'hi', Q1617: 'ur', Q9288: 'he', Q9035: 'da', Q9043: 'no', Q25167: 'no',
  Q1412: 'fi', Q9056: 'cs', Q9067: 'hu', Q7913: 'ro', Q8798: 'uk', Q9217: 'th', Q9199: 'vi', Q9240: 'id', Q33578: 'ka',
  Q8785: 'hy', Q9610: 'bn', Q5885: 'ta', Q8097: 'te', Q36236: 'ml', Q9051: 'sh', Q8748: 'hr', Q9299: 'sr', Q7918: 'bg'
}

interface WdSnak { mainsnak: { datavalue?: { value: unknown } } }
interface WdEntity {
  id: string
  labels?: Record<string, { value: string }>
  aliases?: Record<string, { value: string }[]>
  claims?: Record<string, WdSnak[]>
  sitelinks?: Record<string, { title: string }>
}
const claimValues = <T>(e: WdEntity, p: string): T[] =>
  (e.claims?.[p] ?? []).map((c) => c.mainsnak.datavalue?.value as T).filter((v) => v !== undefined)
const claimIds = (e: WdEntity, p: string) => claimValues<{ id: string }>(e, p).map((v) => v.id)

const WIKIDATA = 'https://www.wikidata.org/w/api.php'

async function wikidataSearch(q: string, classes: string[], limit: number, signal?: AbortSignal): Promise<string[]> {
  const filter = classes.map((c) => `P31=${c}`).join('|')
  const data = await getJson<{ query: { search: { title: string }[] } }>(
    apiUrl(WIKIDATA, { action: 'query', list: 'search', srsearch: `${q.replace(/[|"]/g, ' ')} haswbstatement:${filter}`, srlimit: String(limit) }),
    undefined, signal)
  return data.query.search.map((r) => r.title)
}

async function wikidataEntities(ids: string[], props: string, signal?: AbortSignal): Promise<Record<string, WdEntity>> {
  if (ids.length === 0) return {}
  const data = await getJson<{ entities: Record<string, WdEntity> }>(
    apiUrl(WIKIDATA, { action: 'wbgetentities', ids: ids.slice(0, 50).join('|'), props, languages: 'tr|en|fa|mul', sitefilter: 'enwiki|trwiki|fawiki' }),
    undefined, signal)
  return data.entities
}

/** Vikipedi sayfalarının ana görseli (filmlerde afiş). Telifli afişler de dahil. */
async function wikipediaImages(wiki: 'en' | 'tr', titles: string[], signal?: AbortSignal): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  if (titles.length === 0) return out
  const data = await getJson<{ query?: { normalized?: { from: string; to: string }[]; pages: Record<string, { title: string; thumbnail?: { source: string } }> } }>(
    apiUrl(`https://${wiki}.wikipedia.org/w/api.php`, {
      action: 'query', prop: 'pageimages', piprop: 'thumbnail', pithumbsize: '342', pilicense: 'any', titles: titles.slice(0, 50).join('|')
    }), undefined, signal)
  const back = new Map((data.query?.normalized ?? []).map((n) => [n.to, n.from]))
  for (const p of Object.values(data.query?.pages ?? {})) {
    if (p.thumbnail?.source) out.set(back.get(p.title) ?? p.title, p.thumbnail.source.split('?')[0])
  }
  return out
}

const commonsFile = (file: string) => `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file.replace(/ /g, '_'))}?width=342`

function label(e: WdEntity, uiLang: string): string | undefined {
  // "mul": her dilde aynı yazılan ad (kişi adlarında yaygın)
  const order = uiLang === 'tr' ? ['tr', 'mul', 'en', 'fa'] : ['en', 'mul', 'tr', 'fa']
  for (const l of order) if (e.labels?.[l]) return e.labels[l].value
  return undefined
}

function fromWikidata(e: WdEntity, uiLang: string, posters: Map<string, string>): ExternalWork | null {
  const p31 = claimIds(e, 'P31')
  const type: WorkType | null = p31.some((c) => FILM_SET.has(c)) ? 'movie'
    : p31.some((c) => SERIES_SET.has(c)) ? 'series'
    : p31.some((c) => BOOK_SET.has(c)) ? 'book'
    : p31.some((c) => GAME_SET.has(c)) ? 'game' : null
  const title = label(e, uiLang)
  if (!type || !title) return null
  // Yetişkin içerik aramada çıkmasın
  if ([...p31, ...claimIds(e, 'P136')].includes('Q185529')) return null
  const isGame = type === 'game'
  // Dizilerin sezon kayıtları ("... (2. sezon)") ayrı eser değildir
  if (type === 'series' && /\b(sezon|season|staffel|saison)\b|فصل/i.test(title)) return null
  const original = claimValues<{ text: string }>(e, 'P1476')[0]?.text
  const dates = claimValues<{ time: string }>(e, 'P577').map((d) => yearOf(d.time)).filter((y): y is number => !!y)
  const startYear = yearOf(claimValues<{ time: string }>(e, 'P580')[0]?.time)
  const poster = claimValues<string>(e, 'P3383')[0]
  const names = [
    ...Object.values(e.labels ?? {}).map((l) => l.value),
    ...Object.values(e.aliases ?? {}).flat().map((a) => a.value),
    original
  ]
  return {
    type,
    title,
    original_title: original && original !== title ? original : undefined,
    alt_titles: uniq(names).filter((t) => t !== title).slice(0, 15),
    original_language: isGame ? undefined : WD_LANG[claimIds(e, type === 'book' ? 'P407' : 'P364')[0] ?? ''],
    creators: [],
    year: dates.length ? Math.min(...dates) : startYear,
    cover_url: posters.get(e.id) ?? (poster ? commonsFile(poster) : undefined),
    source: 'wikidata',
    external_id: e.id,
    needsDetails: true,
    creatorIds: claimIds(e, type === 'movie' ? 'P57' : type === 'book' ? 'P50' : isGame ? 'P178' : 'P170').slice(0, 3),
    ...(isGame ? {
      platforms: sortPlatforms(claimIds(e, 'P400').map((q) => WD_PLATFORM[q]).filter((c): c is string => !!c)),
      has_story: guessHasStory(claimIds(e, 'P136'), claimIds(e, 'P404'))
    } : {}),
    tvmazeId: claimValues<string>(e, 'P8600')[0],
    tmdbId: type === 'movie' ? tmdbRef('movie', claimValues<string>(e, 'P4947')[0]) : type === 'series' ? tmdbRef('tv', claimValues<string>(e, 'P4983')[0]) : undefined
  }
}

/** Wikidata sonuçlarını afişleriyle birlikte getirir */
async function wikidataWorks(ids: string[], uiLang: string, signal?: AbortSignal): Promise<ExternalWork[]> {
  const entities = await wikidataEntities(ids, 'labels|aliases|claims|sitelinks', signal)
  const list = ids.map((id) => entities[id]).filter((e): e is WdEntity => !!e)
  // Afiş: önce İngilizce, yoksa Türkçe Vikipedi
  const posters = new Map<string, string>()
  const byWiki = async (wiki: 'en' | 'tr') => {
    const want = list.filter((e) => !posters.has(e.id) && e.sitelinks?.[`${wiki}wiki`])
    const imgs = await wikipediaImages(wiki, want.map((e) => e.sitelinks![`${wiki}wiki`].title), signal).catch(() => new Map<string, string>())
    for (const e of want) { const img = imgs.get(e.sitelinks![`${wiki}wiki`].title); if (img) posters.set(e.id, img) }
  }
  await byWiki('en')
  await byWiki('tr')
  return list.map((e) => fromWikidata(e, uiLang, posters)).filter((w): w is ExternalWork => !!w)
}

// ------------------------------------------------------------------ Diziler: TVmaze
const TVMAZE_LANG: Record<string, string> = {
  English: 'en', Turkish: 'tr', Persian: 'fa', Arabic: 'ar', Kurdish: 'ku', Azerbaijani: 'az', German: 'de', French: 'fr',
  Spanish: 'es', Italian: 'it', Portuguese: 'pt', Russian: 'ru', Greek: 'el', Dutch: 'nl', Swedish: 'sv', Polish: 'pl',
  Japanese: 'ja', Korean: 'ko', Chinese: 'zh', Mandarin: 'zh', Hindi: 'hi', Urdu: 'ur', Hebrew: 'he', Danish: 'da',
  Norwegian: 'no', Finnish: 'fi', Czech: 'cs', Hungarian: 'hu', Romanian: 'ro', Ukrainian: 'uk', Thai: 'th'
}
interface TvShow {
  id: number; name: string; language?: string | null; premiered?: string | null; summary?: string | null
  image?: { medium?: string; original?: string } | null
}
const stripHtml = (h?: string | null) => (h ? h.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim() || undefined : undefined)

function fromTvmaze(s: TvShow): ExternalWork {
  return {
    type: 'series',
    title: s.name.trim(),
    alt_titles: [],
    original_language: TVMAZE_LANG[s.language ?? ''],
    creators: [],
    year: yearOf(s.premiered),
    cover_url: s.image?.medium ?? undefined,
    description: stripHtml(s.summary),
    source: 'tvmaze',
    external_id: String(s.id),
    needsDetails: true
  }
}

async function searchTvmaze(q: string, signal?: AbortSignal): Promise<ExternalWork[]> {
  const url = new URL('https://api.tvmaze.com/search/shows')
  url.searchParams.set('q', q)
  const data = await getJson<{ show: TvShow }[]>(url, undefined, signal)
  return data.slice(0, 8).map((r) => fromTvmaze(r.show))
}

const norm = (x: string) => x.toLocaleLowerCase('tr').replace(/ı/g, 'i').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/** Sıralama: adı aramayla birebir aynı olanlar (0), adı aramayla başlayanlar (1), diğerleri (2) */
function matchRank(q: string): (w: ExternalWork) => number {
  const nq = norm(q)
  return (w) => {
    const names = [w.title, w.original_title, ...w.alt_titles].filter((x): x is string => !!x).map(norm)
    return names.includes(nq) ? 0 : names.some((n) => n.startsWith(nq)) ? 1 : 2
  }
}

// ------------------------------------------------------------------ TMDB (sunucumuz üzerinden)
const tmdbRef = (kind: 'movie' | 'tv', id?: string) => (id && /^\d+$/.test(id) ? `${kind}:${id}` : undefined)
/** Anahtar yoksa ya da sunucu yanıt vermezse boş döner, diğer kaynaklar yeter */
let tmdbOff = false
async function searchTmdb(q: string, uiLang: string, signal?: AbortSignal): Promise<ExternalWork[]> {
  if (tmdbOff) return []
  const { data, error } = await supabase.functions.invoke('tmdb', { body: { action: 'search', q, lang: uiLang } })
  if (signal?.aborted) return []
  if (error) throw error
  if (data?.configured === false) { tmdbOff = true; return [] }
  return (data?.items ?? []) as ExternalWork[]
}

const sameName = (a: ExternalWork, b: ExternalWork) => {
  const na = [a.title, a.original_title, ...a.alt_titles].filter((x): x is string => !!x).map(norm)
  return [b.title, b.original_title].some((x) => !!x && na.includes(norm(x)))
}
const closeYear = (a?: number, b?: number) => !a || !b || Math.abs(a - b) <= 1

/** Film ve dizi araması: Wikidata (film + dizi), TVmaze (dizi) ve TMDB (az bilinen yeni filmler dahil) birlikte */
export async function searchScreen(q: string, uiLang: string, signal?: AbortSignal): Promise<ExternalWork[]> {
  const [wd, tv, tm] = await Promise.allSettled([
    wikidataSearch(q, [...FILM_CLASSES, ...SERIES_CLASSES], 10, signal).then((ids) => wikidataWorks(ids, uiLang, signal)),
    searchTvmaze(q, signal),
    searchTmdb(q, uiLang, signal)
  ])
  if (wd.status === 'rejected' && tv.status === 'rejected' && tm.status === 'rejected') throw wd.reason
  const films = wd.status === 'fulfilled' ? wd.value.filter((w) => w.type !== 'book') : []
  const shows = tv.status === 'fulfilled' ? tv.value : []
  // Aynı dizi iki kaynakta da varsa TVmaze kaydı kalır (kapak ve bölüm bilgisi daha iyi), Wikidata adları ona eklenir
  const out = [...shows]
  for (const w of films) {
    const twin = w.type === 'series' && w.tvmazeId ? out.find((s) => s.source === 'tvmaze' && s.external_id === w.tvmazeId) : undefined
    if (twin) {
      twin.alt_titles = uniq([...twin.alt_titles, w.title, ...w.alt_titles]).filter((t) => t !== twin.title).slice(0, 15)
      twin.original_language ??= w.original_language
    } else {
      out.push(w)
    }
  }
  // TMDB: aynı eser başka kaynakta da varsa o kayıt kalır (kataloğa kopya düşmesin), afiş/özet ondan tamamlanır
  const tmdb = tm.status === 'fulfilled' ? tm.value : []
  const extra: ExternalWork[] = []
  for (const t of tmdb) {
    const twin = out.find((w) => w.tmdbId === t.external_id)
      ?? out.find((w) => (w.type === t.type || (w.source === 'tvmaze' && t.type === 'series')) && closeYear(w.year, t.year) && sameName(w, t))
    if (twin) {
      twin.cover_url ??= t.cover_url
      twin.description ??= t.description
      twin.year ??= t.year
      twin.original_language ??= t.original_language
      twin.alt_titles = uniq([...twin.alt_titles, t.title, t.original_title]).filter((x) => x !== twin.title).slice(0, 15)
    } else {
      extra.push(t)
    }
  }
  out.push(...extra)
  const rank = matchRank(q)
  // Eşitlikte kaynaklar sırayla dönüşümlü: 1. Wikidata, 1. TVmaze, 1. TMDB, 2. Wikidata...
  const pos = (w: ExternalWork) => (w.source === 'tvmaze' ? shows.indexOf(w) + 0.33 : w.source === 'tmdb' ? extra.indexOf(w) + 0.66 : films.indexOf(w))
  return out.map((w) => ({ w, r: rank(w), i: pos(w) })).sort((x, y) => x.r - y.r || x.i - y.i).map((x) => x.w).slice(0, 20)
}

/** Letterboxd aktarımı için: ad + yıl ile film bul */
export async function findMovie(name: string, year?: number, uiLang = 'tr'): Promise<ExternalWork | null> {
  const ids = await wikidataSearch(name, FILM_CLASSES, 5, undefined)
  const works = (await wikidataWorks(ids, uiLang)).filter((w) => w.type === 'movie')
  return works.find((w) => !year || !w.year || Math.abs(w.year - year) <= 1) ?? null
}

/** IMDb kimliğiyle kesin eşleşme (içe aktarma): dizide önce TVmaze, sonra Wikidata */
export async function findByImdb(imdbId: string, type: WorkType, uiLang = 'tr'): Promise<ExternalWork | null> {
  if (!/^tt\d+$/.test(imdbId)) return null
  if (type === 'series') {
    const url = new URL('https://api.tvmaze.com/lookup/shows')
    url.searchParams.set('imdb', imdbId)
    const show = await getJson<TvShow>(url).catch(() => null)
    if (show?.id) return fromTvmaze(show)
  }
  const data = await getJson<{ query: { search: { title: string }[] } }>(
    apiUrl(WIKIDATA, { action: 'query', list: 'search', srsearch: `haswbstatement:P345=${imdbId}`, srlimit: '1' }))
  const ids = data.query.search.map((r) => r.title)
  const [w] = (await wikidataWorks(ids, uiLang)).filter((x) => x.type !== 'book')
  return w ?? null
}

/** İçe aktarma için: ad + yıl ile dizi bul */
export async function findSeries(name: string, year?: number, uiLang = 'tr'): Promise<ExternalWork | null> {
  const list = (await searchScreen(name, uiLang)).filter((w) => w.type === 'series')
  const n = norm(name)
  const named = list.filter((w) => [w.title, w.original_title, ...w.alt_titles].some((x) => x && norm(x) === n))
  return (named.length ? named : list).find((w) => !year || !w.year || Math.abs(w.year - year) <= 1) ?? null
}

/** Oyun araması: Wikidata (her dildeki adla) + Vikipedi kapakları. Anahtar gerekmez. */
export async function searchGames(q: string, uiLang: string, signal?: AbortSignal): Promise<ExternalWork[]> {
  const ids = await wikidataSearch(q, GAME_CLASSES, 14, signal)
  const games = (await wikidataWorks(ids, uiLang, signal)).filter((w) => w.type === 'game')
  // Geliştirici adları liste görünümünde de görünsün (eklerken yine tamamlanır)
  const people = await wikidataEntities(uniq(games.flatMap((w) => w.creatorIds ?? [])), 'labels', signal).catch(() => ({} as Record<string, WdEntity>))
  const named = games.map((w) => ({ ...w, creators: uniq((w.creatorIds ?? []).map((id) => people[id] && label(people[id], uiLang))) }))
  const rank = matchRank(q)
  return named.map((w, i) => ({ w, r: rank(w), i })).sort((a, b) => a.r - b.r || a.i - b.i).map((x) => x.w)
}

/** Eklenirken: yönetmen/yaratıcı, bölüm sayısı, dizinin diğer adları */
export async function withDetails(w: ExternalWork, uiLang: string): Promise<ExternalWork> {
  if (!w.needsDetails) return w
  if (w.source === 'wikidata') {
    const people = await wikidataEntities(w.creatorIds ?? [], 'labels')
    return { ...w, creators: uniq((w.creatorIds ?? []).map((id) => people[id] && label(people[id], uiLang))), needsDetails: false }
  }
  if (w.source === 'tmdb') {
    const { data, error } = await supabase.functions.invoke('tmdb', { body: { action: 'details', id: w.external_id, lang: uiLang } })
    if (error || !data?.details) return { ...w, needsDetails: false }
    const d = data.details as { creators?: string[]; episode_count?: number; alt_titles?: string[]; description?: string; cover_url?: string }
    return {
      ...w,
      creators: d.creators ?? [],
      episode_count: d.episode_count ?? w.episode_count,
      alt_titles: uniq([...w.alt_titles, ...(d.alt_titles ?? [])]).filter((t) => t !== w.title).slice(0, 15),
      description: w.description ?? d.description,
      cover_url: w.cover_url ?? d.cover_url,
      needsDetails: false
    }
  }
  if (w.source === 'tvmaze') {
    const url = new URL(`https://api.tvmaze.com/shows/${w.external_id}`)
    url.searchParams.append('embed[]', 'akas')
    url.searchParams.append('embed[]', 'crew')
    url.searchParams.append('embed[]', 'episodes')
    const d = await getJson<{ _embedded?: {
      akas?: { name: string; country?: { code: string } | null }[]
      crew?: { type: string; person: { name: string } }[]
      episodes?: unknown[]
    } }>(url)
    const akas = (d._embedded?.akas ?? [])
      .filter((a) => !a.country || ['TR', 'IR', 'US', 'GB', 'AF', 'AZ'].includes(a.country.code))
      .map((a) => a.name)
    return {
      ...w,
      creators: uniq((d._embedded?.crew ?? []).filter((c) => c.type === 'Creator').map((c) => c.person.name)),
      episode_count: d._embedded?.episodes?.length || undefined,
      alt_titles: uniq([...w.alt_titles, ...akas]).filter((t) => t !== w.title).slice(0, 15),
      needsDetails: false
    }
  }
  return w
}

// ------------------------------------------------------------------ Google Books
interface GbItem {
  id: string
  volumeInfo: {
    title?: string; subtitle?: string; authors?: string[]; publisher?: string; publishedDate?: string; language?: string; description?: string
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
    publisher: v.publisher?.trim() || undefined,
    source: 'googlebooks',
    external_id: it.id
  }
}

/** lang verilirse sadece o dildeki baskılar (ör. 'tr': İthaki, Pegasus, YKY... baskıları) */
async function googleBooks(q: string, signal?: AbortSignal, lang?: string): Promise<ExternalWork[]> {
  const url = new URL('https://www.googleapis.com/books/v1/volumes')
  url.searchParams.set('q', q)
  url.searchParams.set('maxResults', '20')
  url.searchParams.set('printType', 'books')
  if (lang) url.searchParams.set('langRestrict', lang)
  if (GB_KEY) url.searchParams.set('key', GB_KEY)
  // Google'ın 429'u günlük kota demektir, beklemek işe yaramaz: hemen diğer kaynaklarla devam
  const data = await getJson<{ items?: GbItem[] }>(url, undefined, signal, 0)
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
      dup.publisher ??= w.publisher
      dup.description ??= w.description
      dup.year ??= w.year
      if (dup.creators.length === 0) dup.creators = w.creators
    } else {
      out.push({ ...w })
    }
  }
  return out
}

/** Wikidata'daki edebi eserler: Türkçe adlarıyla (Suç ve Ceza, Vakıf...) ve yazarlarıyla */
async function wikidataBooks(q: string, uiLang: string, signal?: AbortSignal): Promise<ExternalWork[]> {
  const ids = await wikidataSearch(q, BOOK_CLASSES, 8, signal)
  const books = (await wikidataWorks(ids, uiLang, signal)).filter((w) => w.type === 'book')
  const people = await wikidataEntities(uniq(books.flatMap((w) => w.creatorIds ?? [])), 'labels', signal).catch(() => ({} as Record<string, WdEntity>))
  return books.map((w) => ({
    ...w,
    creators: uniq((w.creatorIds ?? []).map((id) => people[id] && label(people[id], uiLang))),
    needsDetails: false
  }))
}

// Türk yayınevleri: aramada yayınevi adı yazılırsa ("dune ithaki") kitap adından ayrılır ve yayınevine göre aranır
const PUBLISHERS = [
  // Sadece kitap adında geçmesi pek olası olmayan adlar ("Martı", "Yabancı" gibi kitap adları burada yok)
  'ithaki', 'pegasus', 'yky', 'yapi kredi', 'iletisim', 'everest', 'metis', 'ayrinti', 'kronik', 'timas', 'epsilon',
  'domingo', 'koridor', 'remzi', 'yediveren', 'monokl', 'is bankasi', 'kirmizi kedi', 'dogan egmont', 'dogan kitap',
  'altin kitaplar', 'can yayinlari', 'alfa yayinlari', 'sel yayincilik', 'marti yayinlari', 'destek yayinlari',
  'beyaz balina', 'tudem', 'otuken', 'ketebe', 'kultur yayinlari'
].sort((a, b) => b.length - a.length)
const GENERIC = new Set(['yayinlari', 'yayinevi', 'yayincilik', 'yayin', 'kitap', 'kitaplari', 'baski'])

/** "Dune İthaki Yayınları" -> { rest: 'Dune', publisher: 'İthaki' } */
function splitPublisher(q: string): { rest: string; publisher?: string } {
  const words = q.trim().split(/\s+/)
  const nw = words.map(norm)
  if (words.length < 2) return { rest: q.trim() }
  for (const pub of PUBLISHERS) {
    const len = pub.split(' ').length
    for (let i = 0; i + len <= nw.length; i++) {
      if (nw.slice(i, i + len).join(' ') !== pub) continue
      const rest = [...words.slice(0, i), ...words.slice(i + len)].filter((w) => !GENERIC.has(norm(w)))
      if (rest.length === 0) return { rest: q.trim() }
      return { rest: rest.join(' '), publisher: words.slice(i, i + len).join(' ') }
    }
  }
  return { rest: q.trim() }
}

/**
 * Kitap sıralaması: kitap adı aramadaki adla birebir aynı (0), onunla başlıyor (1), tüm kelimeleri içeriyor (2), diğerleri (3).
 * Eşitlikte istenen yayınevinden olan, sonra kapağı olan önce gelir.
 */
function bookRank(rest: string, publisher?: string): (w: ExternalWork) => number {
  const nq = norm(rest)
  const tokens = nq.split(' ').filter(Boolean)
  const np = publisher ? norm(publisher) : ''
  return (w) => {
    const names = [w.title, w.original_title, ...w.alt_titles].filter((x): x is string => !!x).map(norm)
    const r = names.includes(nq) ? 0 : names.some((n) => n.startsWith(nq)) ? 1 : names.some((n) => tokens.every((t) => n.includes(t))) ? 2 : 3
    const pubMiss = np && !(w.publisher && norm(w.publisher).includes(np)) ? 0.5 : 0
    const noCover = w.cover_url ? 0 : 0.25
    return r + pubMiss + noCover
  }
}

/**
 * Kitap araması. Sıra önemli (aynı kitap birden çok kaynakta varsa ilk gelen kalır, eksikleri diğerlerinden tamamlanır):
 * 0) yayınevi yazıldıysa o yayınevinin kitapları, 1) Google Books Türkçe baskılar (yayınevi, ISBN, kapak),
 * 2) Wikidata (Türkçe adlar), 3) Google Books tüm diller, 4) Open Library
 */
export async function searchBooks(q: string, signal?: AbortSignal, uiLang = 'tr', withWikidata = true): Promise<ExternalWork[]> {
  const { rest, publisher } = splitPublisher(q)
  const results = await Promise.allSettled([
    publisher ? googleBooks(`${rest} inpublisher:${publisher}`, signal, 'tr') : Promise.resolve([]),
    googleBooks(publisher ? rest : q, signal, 'tr'),
    withWikidata ? wikidataBooks(rest, uiLang, signal) : Promise.resolve([]),
    googleBooks(rest, signal),
    openLibrary({ q: rest }, signal)
  ])
  const ok = results.filter((r): r is PromiseFulfilledResult<ExternalWork[]> => r.status === 'fulfilled').map((r) => r.value)
  if (ok.every((list) => list.length === 0) && results.some((r) => r.status === 'rejected')) {
    throw (results.find((r) => r.status === 'rejected') as PromiseRejectedResult).reason
  }
  const merged = mergeBooks(ok)
  const rank = bookRank(rest, publisher)
  return merged.map((w, i) => ({ w, r: rank(w), i })).sort((x, y) => x.r - y.r || x.i - y.i).map((x) => x.w).slice(0, 24)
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
  if (source === 'wikidata') return `https://www.wikidata.org/wiki/${externalId}`
  if (source === 'tvmaze') return `https://www.tvmaze.com/shows/${externalId}`
  if (source === 'googlebooks') return `https://books.google.com/books?id=${externalId}`
  if (source === 'openlibrary') return `https://openlibrary.org/works/${externalId}`
  return null
}
