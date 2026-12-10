// Rafta film/dizi kaynağı: TMDB (Supabase Edge Function)
//   { action: 'search',  q: 'film adı', lang: 'tr' }        -> film + dizi araması
//   { action: 'details', id: 'movie:123' | 'tv:456', lang }  -> yönetmen/yaratıcı, bölüm sayısı, diğer adlar
// TMDB anahtarı yalnızca sunucuda durur (secret TMDB_TOKEN: "API Read Access Token" ya da v3 API anahtarı).
// İstekler bu sunucudan gider: kullanıcının ülkesinde TMDB açılmasa da arama çalışır.
// Yalnızca giriş yapmış kullanıcılar çağırabilir (verify_jwt).

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

const TOKEN = (Deno.env.get('TMDB_TOKEN') ?? Deno.env.get('TMDB_API_KEY') ?? '').trim()
const API = 'https://api.themoviedb.org/3'
const IMG = 'https://image.tmdb.org/t/p/w342'

// Kısa süreli bellek önbelleği (aynı arama tekrar TMDB'ye gitmesin)
const cache = new Map<string, { at: number; v: unknown }>()
const TTL = 6 * 60 * 60 * 1000
function cached<T>(key: string, f: () => Promise<T>): Promise<T> {
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < TTL) return Promise.resolve(hit.v as T)
  return f().then((v) => {
    if (cache.size > 2000) cache.delete(cache.keys().next().value!)
    cache.set(key, { at: Date.now(), v })
    return v
  })
}

async function tmdb<T>(path: string, params: Record<string, string>): Promise<T> {
  const url = new URL(API + path)
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v)
  const headers: Record<string, string> = { Accept: 'application/json' }
  // v3 anahtarı 32 karakterlik onaltılı; değilse v4 okuma jetonu
  if (/^[0-9a-f]{32}$/i.test(TOKEN)) url.searchParams.set('api_key', TOKEN)
  else headers.Authorization = `Bearer ${TOKEN}`
  for (let i = 0; i < 3; i++) {
    const r = await fetch(url, { headers })
    if (r.status === 429) { await new Promise((res) => setTimeout(res, 600 * (i + 1))); continue }
    if (!r.ok) throw new Error(`tmdb ${r.status}`)
    return await r.json() as T
  }
  throw new Error('tmdb busy')
}

const locale = (lang: string) => (lang === 'en' ? 'en-US' : 'tr-TR')
const yearOf = (d?: string | null) => { const y = parseInt((d ?? '').slice(0, 4), 10); return Number.isFinite(y) && y > 0 ? y : undefined }
const uniq = (a: (string | null | undefined)[]) => [...new Set(a.filter((x): x is string => !!x && x.trim() !== '').map((x) => x.trim()))]

interface Hit {
  id: number; media_type: 'movie' | 'tv' | 'person'; title?: string; name?: string; original_title?: string; original_name?: string
  original_language?: string; release_date?: string; first_air_date?: string; poster_path?: string | null; overview?: string
  popularity?: number; adult?: boolean; vote_count?: number
}

function toWork(h: Hit) {
  const movie = h.media_type === 'movie'
  const title = (movie ? h.title : h.name)?.trim()
  if (!title) return null
  const original = (movie ? h.original_title : h.original_name)?.trim()
  return {
    type: movie ? 'movie' : 'series',
    title,
    original_title: original && original !== title ? original : undefined,
    alt_titles: original && original !== title ? [original] : [],
    original_language: h.original_language && /^[a-z]{2}$/.test(h.original_language) ? h.original_language : undefined,
    creators: [],
    year: yearOf(movie ? h.release_date : h.first_air_date),
    cover_url: h.poster_path ? IMG + h.poster_path : undefined,
    description: h.overview?.trim() || undefined,
    source: 'tmdb',
    external_id: `${movie ? 'movie' : 'tv'}:${h.id}`,
    needsDetails: true,
    popularity: h.popularity ?? 0
  }
}

async function search(q: string, lang: string) {
  return cached(`s:${lang}:${q.toLocaleLowerCase('tr')}`, async () => {
    const pages = await Promise.all([1, 2].map((page) =>
      tmdb<{ results: Hit[] }>('/search/multi', { query: q, language: locale(lang), include_adult: 'false', page: String(page) }).catch(() => ({ results: [] }))))
    return pages.flatMap((p) => p.results)
      .filter((h) => (h.media_type === 'movie' || h.media_type === 'tv') && !h.adult)
      .map(toWork).filter((w) => !!w).slice(0, 24)
  })
}

interface Credits { crew?: { job?: string; name: string }[] }
interface AltTitles { titles?: { title: string; iso_3166_1: string }[]; results?: { title: string; iso_3166_1: string }[] }
const KEEP = new Set(['TR', 'US', 'GB', 'IR', 'AZ', 'AF', 'DE', 'FR'])

async function details(id: string, lang: string) {
  const m = /^(movie|tv):(\d{1,10})$/.exec(id)
  if (!m) throw new Error('bad id')
  const [, kind, num] = m
  return cached(`d:${lang}:${id}`, async () => {
    if (kind === 'movie') {
      const d = await tmdb<{ credits?: Credits; alternative_titles?: AltTitles; runtime?: number; overview?: string; poster_path?: string | null; title?: string; original_title?: string }>(
        `/movie/${num}`, { language: locale(lang), append_to_response: 'credits,alternative_titles' })
      return {
        creators: uniq((d.credits?.crew ?? []).filter((c) => c.job === 'Director').map((c) => c.name)).slice(0, 3),
        alt_titles: uniq([d.original_title, ...(d.alternative_titles?.titles ?? []).filter((t) => KEEP.has(t.iso_3166_1)).map((t) => t.title)]).slice(0, 15),
        description: d.overview?.trim() || undefined,
        cover_url: d.poster_path ? IMG + d.poster_path : undefined
      }
    }
    const d = await tmdb<{ created_by?: { name: string }[]; number_of_episodes?: number; alternative_titles?: AltTitles; overview?: string; poster_path?: string | null; original_name?: string }>(
      `/tv/${num}`, { language: locale(lang), append_to_response: 'alternative_titles' })
    return {
      creators: uniq((d.created_by ?? []).map((c) => c.name)).slice(0, 3),
      episode_count: d.number_of_episodes || undefined,
      alt_titles: uniq([d.original_name, ...(d.alternative_titles?.results ?? []).filter((t) => KEEP.has(t.iso_3166_1)).map((t) => t.title)]).slice(0, 15),
      description: d.overview?.trim() || undefined,
      cover_url: d.poster_path ? IMG + d.poster_path : undefined
    }
  })
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return json({ error: 'method' }, 405)
  // Anahtar eklenmediyse uygulama sessizce diğer kaynaklarla devam eder
  if (!TOKEN) return json({ configured: false, items: [] })
  let body: { action?: string; q?: string; id?: string; lang?: string }
  try { body = await req.json() } catch { return json({ error: 'bad json' }, 400) }
  const lang = body.lang === 'en' ? 'en' : 'tr'
  try {
    if (body.action === 'search') {
      const q = (body.q ?? '').trim().slice(0, 120)
      if (q.length < 2) return json({ configured: true, items: [] })
      return json({ configured: true, items: await search(q, lang) })
    }
    if (body.action === 'details') return json({ configured: true, details: await details(String(body.id ?? ''), lang) })
    return json({ error: 'unknown action' }, 400)
  } catch (e) {
    return json({ error: String((e as Error).message ?? e) }, 502)
  }
})
