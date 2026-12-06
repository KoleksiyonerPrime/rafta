// Rafta müzik yardımcısı (Supabase Edge Function)
//   { action: 'search',  q: 'şarkı adı' }   -> YouTube'da müzik araması (YOUTUBE_API_KEY gerekir)
//   { action: 'resolve', url: 'https://...' } -> YouTube / YouTube Music / Spotify linkinden parça bilgisi
// Yalnızca giriş yapmış kullanıcılar çağırabilir (verify_jwt). Arama kotası veritabanında tutulur.

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
}

type Track = { s: 'yt' | 'sp'; id: string; t: string; a?: string; d?: number; k?: string }

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

// Sunucu belleğinde kısa önbellek + veritabanında 7 günlük ortak önbellek
const cache = new Map<string, { at: number; items: Track[] }>()
const CACHE_MS = 6 * 60 * 60 * 1000
const DB_CACHE_MS = 7 * 24 * 60 * 60 * 1000
const SB = Deno.env.get('SUPABASE_URL') ?? ''

// Kullanıcının kendi oturumuyla veritabanına git (RLS geçerli)
const userHeaders = (req: Request) => ({
  Authorization: req.headers.get('Authorization') ?? '',
  apikey: req.headers.get('apikey') ?? '',
  'Content-Type': 'application/json'
})

// Önbellek kaydını imzala: anahtar yalnızca bu fonksiyonun bildiği YouTube anahtarından türetilir,
// böylece doğrudan veritabanına yazılan sahte sonuçlar kabul edilmez
const canon = (q: string, items: Track[]) => q + '\n' + JSON.stringify(items.map((i) => [i.s, i.id, i.t, i.a ?? null, i.d ?? null]))
async function sign(text: string, secret: string): Promise<string> {
  const enc = new TextEncoder()
  const k = await crypto.subtle.importKey('raw', enc.encode('rafta-music-cache:' + secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(text)))
  return Array.from(mac, (b) => b.toString(16).padStart(2, '0')).join('')
}

async function dbCacheGet(req: Request, q: string, secret: string): Promise<Track[] | null> {
  try {
    const since = new Date(Date.now() - DB_CACHE_MS).toISOString()
    const r = await fetch(`${SB}/rest/v1/music_search_cache?select=items,sig&q=eq.${encodeURIComponent(q)}&created_at=gt.${encodeURIComponent(since)}`,
      { headers: userHeaders(req) })
    if (!r.ok) return null
    const row = (await r.json())?.[0]
    if (!row || !Array.isArray(row.items)) return null
    return (await sign(canon(q, row.items), secret)) === row.sig ? row.items as Track[] : null
  } catch { return null }
}

async function dbCachePut(req: Request, q: string, items: Track[], secret: string): Promise<void> {
  try {
    await fetch(`${SB}/rest/v1/rpc/music_cache_put`, {
      method: 'POST', headers: userHeaders(req),
      body: JSON.stringify({ q, items, sig: await sign(canon(q, items), secret) })
    })
  } catch { /* önbellek yazılamasa da arama sonucu döner */ }
}

const clip = (s: string, n = 200) => (s.length > n ? s.slice(0, n - 1) + '…' : s)
const decode = (s: string) =>
  s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')

// ISO 8601 süre (PT3M12S) -> saniye
function seconds(iso: string): number | undefined {
  const m = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(iso)
  if (!m) return undefined
  return Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0)
}

export function parseLink(raw: string): { s: 'yt'; id: string } | { s: 'sp'; k: string; id: string } | null {
  let u: URL
  try { u = new URL(raw.trim()) } catch { return null }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null
  const host = u.hostname.replace(/^www\.|^m\./, '')
  if (host === 'youtu.be') {
    const id = u.pathname.slice(1, 12)
    return /^[A-Za-z0-9_-]{11}$/.test(id) ? { s: 'yt', id } : null
  }
  if (host === 'youtube.com' || host === 'music.youtube.com' || host === 'youtube-nocookie.com') {
    const id = u.searchParams.get('v') ?? /^\/(?:embed|shorts|live)\/([A-Za-z0-9_-]{11})/.exec(u.pathname)?.[1] ?? ''
    return /^[A-Za-z0-9_-]{11}$/.test(id) ? { s: 'yt', id } : null
  }
  if (host === 'open.spotify.com') {
    const m = /^\/(?:intl-[a-z]{2}(?:-[a-z]{2})?\/)?(?:embed\/)?(track|album|playlist|episode|show|artist)\/([A-Za-z0-9]{22})/.exec(u.pathname)
    return m ? { s: 'sp', k: m[1], id: m[2] } : null
  }
  return null
}

async function resolve(url: string): Promise<Track | null> {
  const p = parseLink(url)
  if (!p) return null
  if (p.s === 'yt') {
    const r = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${p.id}`)}`)
    if (!r.ok) return { s: 'yt', id: p.id, t: 'YouTube' }
    const o = await r.json()
    return { s: 'yt', id: p.id, t: clip(String(o.title ?? 'YouTube')) || 'YouTube', a: o.author_name ? clip(String(o.author_name).replace(/ - Topic$/, '')) : undefined }
  }
  const r = await fetch(`https://open.spotify.com/oembed?url=${encodeURIComponent(`https://open.spotify.com/${p.k}/${p.id}`)}`)
  if (!r.ok) return { s: 'sp', k: p.k, id: p.id, t: 'Spotify' }
  const o = await r.json()
  return { s: 'sp', k: p.k, id: p.id, t: clip(String(o.title ?? 'Spotify')) || 'Spotify' }
}

async function search(q: string, key: string): Promise<Track[]> {
  const params = new URLSearchParams({
    part: 'snippet', type: 'video', videoEmbeddable: 'true', videoCategoryId: '10',
    maxResults: '15', q, key, safeSearch: 'moderate'
  })
  const r = await fetch(`https://www.googleapis.com/youtube/v3/search?${params}`)
  if (!r.ok) throw new Error(`youtube ${r.status}`)
  const data = await r.json()
  const items: Track[] = (data.items ?? [])
    .filter((i: any) => /^[A-Za-z0-9_-]{11}$/.test(i?.id?.videoId ?? ''))
    .map((i: any) => ({
      s: 'yt', id: i.id.videoId,
      t: clip(decode(String(i.snippet?.title ?? ''))) || 'YouTube',
      a: i.snippet?.channelTitle ? clip(decode(String(i.snippet.channelTitle)).replace(/ - Topic$/, '')) : undefined
    }))
  if (items.length) {
    // Süreler (1 birim kota)
    const v = await fetch(`https://www.googleapis.com/youtube/v3/videos?part=contentDetails&id=${items.map((i) => i.id).join(',')}&key=${key}`)
    if (v.ok) {
      const d = await v.json()
      const dur = new Map<string, number | undefined>((d.items ?? []).map((x: any) => [x.id, seconds(x.contentDetails?.duration ?? '')]))
      for (const i of items) { const s = dur.get(i.id); if (s !== undefined) i.d = s }
    }
  }
  return items
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return json({ error: 'method' }, 405)
  let body: { action?: string; q?: string; url?: string }
  try { body = await req.json() } catch { return json({ error: 'bad_request' }, 400) }

  if (body.action === 'resolve') {
    if (typeof body.url !== 'string' || body.url.length > 500) return json({ error: 'bad_request' }, 400)
    try {
      const t = await resolve(body.url)
      return t ? json({ track: t }) : json({ error: 'unsupported_link' }, 400)
    } catch { return json({ error: 'resolve_failed' }, 502) }
  }

  if (body.action === 'search') {
    const q = (body.q ?? '').toString().trim().replace(/\s+/g, ' ').slice(0, 100)
    if (q.length < 2) return json({ items: [] })
    const key = Deno.env.get('YOUTUBE_API_KEY')
    if (!key) return json({ error: 'search_unavailable' }, 503)
    const ck = q.toLocaleLowerCase('tr')
    const hit = cache.get(ck)
    if (hit && Date.now() - hit.at < CACHE_MS) return json({ items: hit.items })
    // Ortak önbellek: kota harcamadan
    const stored = await dbCacheGet(req, ck, key)
    if (stored) {
      cache.set(ck, { at: Date.now(), items: stored })
      return json({ items: stored, cached: true })
    }

    // Kişi başı ve ortak günlük kota (kullanıcının kendi oturumuyla)
    const quota = await fetch(`${SB}/rest/v1/rpc/consume_music_search`, {
      method: 'POST',
      headers: userHeaders(req),
      body: '{}'
    })
    if (!quota.ok) {
      const t = await quota.text()
      return json({ error: t.includes('search quota exhausted') ? 'quota_exhausted' : t.includes('rate limit') ? 'rate_limited' : 'quota_error' }, 429)
    }
    try {
      const items = await search(q, key)
      cache.set(ck, { at: Date.now(), items })
      if (items.length) await dbCachePut(req, ck, items, key)
      if (cache.size > 500) cache.delete(cache.keys().next().value!)
      return json({ items })
    } catch { return json({ error: 'search_failed' }, 502) }
  }

  return json({ error: 'unknown_action' }, 400)
})
