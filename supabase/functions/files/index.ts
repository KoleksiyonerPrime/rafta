// Rafta sohbet dosyaları: Backblaze B2 (S3 uyumlu, 10 GB ücretsiz) — Supabase Edge Function
//   GET/POST { action: 'status' }                               -> { configured }
//   POST ?action=upload  (gövde: dosya, başlık x-file-path)      -> { path, size, mime }  (sunucu B2'ye yazar)
//   POST { action: 'url', paths: [...], download?: 'ad.pdf' }    -> { urls: { path: url | null } }
//   POST { action: 'delete', paths: [...] }                      -> { ok }
// * B2 anahtarı yalnızca sunucuda durur (secret: B2_KEY_ID, B2_APP_KEY, B2_BUCKET, B2_ENDPOINT).
// * Servis anahtarı kullanılmaz: her yetki kontrolü kullanıcının kendi oturumuyla veritabanında yapılır
//   (chat_file_access, chat_upload_register, chat_upload_forget).
// * Yükleme sunucudan geçer (B2'de CORS ayarı gerekmez); indirme ve görüntüleme doğrudan B2'den,
//   kısa süreli imzalı bağlantıyla yapılır.

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-file-path',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS'
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

const env = (k: string) => (Deno.env.get(k) ?? '').trim()
const KEY_ID = env('B2_KEY_ID')
const APP_KEY = env('B2_APP_KEY')
const BUCKET = env('B2_BUCKET')
const ENDPOINT = env('B2_ENDPOINT').replace(/^https?:\/\//, '').replace(/\/+$/, '')
// s3.eu-central-003.backblazeb2.com -> eu-central-003
const REGION = env('B2_REGION') || (/^s3\.([^.]+)\./.exec(ENDPOINT)?.[1] ?? 'us-east-1')
const CONFIGURED = !!(KEY_ID && APP_KEY && BUCKET && ENDPOINT)

const SB_URL = env('SUPABASE_URL')
const SB_ANON = env('SUPABASE_ANON_KEY')
const MAX = 10 * 1024 * 1024
const UPLOAD_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/octet-stream'])
const IMAGE_EXT: Record<string, string> = { webp: 'image/webp', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif' }
const PATH_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[0-9a-f-]{36}\/[\w.-]{1,120}$/

// ---------- AWS SigV4 (önceden imzalı bağlantı) ----------
const enc = new TextEncoder()
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('')
async function hmac(key: ArrayBuffer | Uint8Array, data: string): Promise<ArrayBuffer> {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return crypto.subtle.sign('HMAC', k, enc.encode(data))
}
const sha256 = async (s: string) => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)))
const rfc3986 = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase())

export interface PresignInput {
  method: string; host: string; uri: string; region: string; keyId: string; secret: string
  date: Date; expires: number; query?: Record<string, string>
}
/** S3 SigV4 sorgu imzası; uri zaten kodlanmış olmalı (ör. /kova/a%20b) */
export async function presign(p: PresignInput): Promise<string> {
  const amzDate = p.date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
  const day = amzDate.slice(0, 8)
  const scope = `${day}/${p.region}/s3/aws4_request`
  const q: Record<string, string> = {
    ...(p.query ?? {}),
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': `${p.keyId}/${scope}`,
    'X-Amz-Date': amzDate,
    'X-Amz-Expires': String(p.expires),
    'X-Amz-SignedHeaders': 'host'
  }
  const qs = Object.keys(q).sort().map((k) => `${rfc3986(k)}=${rfc3986(q[k])}`).join('&')
  const canonical = [p.method, p.uri, qs, `host:${p.host}\n`, 'host', 'UNSIGNED-PAYLOAD'].join('\n')
  const toSign = ['AWS4-HMAC-SHA256', amzDate, scope, await sha256(canonical)].join('\n')
  let key = await hmac(enc.encode('AWS4' + p.secret), day)
  key = await hmac(key, p.region)
  key = await hmac(key, 's3')
  key = await hmac(key, 'aws4_request')
  const sig = hex(await hmac(key, toSign))
  return `https://${p.host}${p.uri}?${qs}&X-Amz-Signature=${sig}`
}

const objectUri = (path: string) => `/${rfc3986(BUCKET)}/${['chat', ...path.split('/')].map(rfc3986).join('/')}`
const b2Url = (method: string, path: string, expires: number, query?: Record<string, string>, date = new Date()) =>
  presign({ method, host: ENDPOINT, uri: objectUri(path), region: REGION, keyId: KEY_ID, secret: APP_KEY, date, expires, query })

// ---------- Kullanıcının kendi oturumuyla veritabanı ----------
async function rpc<T>(auth: string, fn: string, args: Record<string, unknown>): Promise<T> {
  const r = await fetch(`${SB_URL}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { Authorization: auth, apikey: SB_ANON, 'Content-Type': 'application/json' },
    body: JSON.stringify(args)
  })
  const text = await r.text()
  if (!r.ok) {
    let msg = text
    try { msg = JSON.parse(text).message ?? text } catch { /* düz metin */ }
    throw new Error(msg || `rpc ${r.status}`)
  }
  return (text ? JSON.parse(text) : null) as T
}
const canRead = (auth: string, path: string) =>
  rpc<boolean>(auth, 'chat_file_access', { p_name: path, p_write: false }).catch(() => false)

async function userId(auth: string): Promise<string | null> {
  const r = await fetch(`${SB_URL}/auth/v1/user`, { headers: { Authorization: auth, apikey: SB_ANON } })
  if (!r.ok) return null
  return ((await r.json()) as { id?: string }).id ?? null
}

const extOf = (p: string) => (/\.([^./]+)$/.exec(p)?.[1] ?? '').toLowerCase()
const contentDisposition = (name: string) => {
  const ascii = name.normalize('NFKD').replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_')
  return `attachment; filename="${ascii}"; filename*=UTF-8''${rfc3986(name)}`
}

// ---------- İşlemler ----------
async function upload(req: Request, auth: string) {
  const path = req.headers.get('x-file-path') ?? ''
  if (!PATH_RE.test(path)) return json({ error: 'bad path' }, 400)
  const declared = Number(req.headers.get('content-length') ?? 0)
  if (declared > MAX) return json({ error: 'file too big' }, 413)
  let mime = (req.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
  if (!UPLOAD_MIMES.has(mime)) mime = 'application/octet-stream'
  const body = new Uint8Array(await req.arrayBuffer())
  if (!body.byteLength) return json({ error: 'empty' }, 400)
  if (body.byteLength > MAX) return json({ error: 'file too big' }, 413)

  // Önce kayıt (üyelik, klasör, engellenen uzantı, saatlik sınır burada kontrol edilir)
  try {
    await rpc(auth, 'chat_upload_register', { p_path: path, p_size: body.byteLength, p_mime: mime })
  } catch (e) {
    return json({ error: (e as Error).message }, 403)
  }
  const put = await fetch(await b2Url('PUT', path, 300), { method: 'PUT', headers: { 'Content-Type': mime }, body })
  if (!put.ok) {
    await rpc(auth, 'chat_upload_forget', { p_paths: [path] }).catch(() => {})
    console.error('b2 put', put.status, (await put.text()).slice(0, 300))
    return json({ error: 'storage error' }, 502)
  }
  return json({ path, size: body.byteLength, mime })
}

// Bağlantılar saat başına sabitlenir: aynı saat içinde aynı adres döner, tarayıcı önbelleği işe yarar
const hourStart = () => new Date(Math.floor(Date.now() / 3600_000) * 3600_000)

async function urls(auth: string, paths: string[], download?: string) {
  const list = [...new Set(paths.filter((p) => typeof p === 'string' && PATH_RE.test(p)))].slice(0, 40)
  const out: Record<string, string | null> = {}
  await Promise.all(list.map(async (path) => {
    if (!(await canRead(auth, path))) { out[path] = null; return }
    const img = IMAGE_EXT[extOf(path)]
    const query: Record<string, string> = download || !img
      ? { 'response-content-type': 'application/octet-stream', 'response-content-disposition': contentDisposition((download || path.split('/').pop()!).slice(0, 200)) }
      : { 'response-content-type': img, 'response-cache-control': 'private, max-age=3600' }
    out[path] = download
      ? await b2Url('GET', path, 300, query)
      : await b2Url('GET', path, 7200, query, hourStart())
  }))
  return json({ urls: out })
}

async function remove(auth: string, paths: string[]) {
  const uid = await userId(auth)
  if (!uid) return json({ error: 'not authenticated' }, 401)
  const own = [...new Set(paths.filter((p) => typeof p === 'string' && PATH_RE.test(p) && p.split('/')[1] === uid))].slice(0, 100)
  const done: string[] = []
  await Promise.all(own.map(async (path) => {
    const r = await fetch(await b2Url('DELETE', path, 300), { method: 'DELETE' })
    if (r.ok || r.status === 404) done.push(path)
    else console.error('b2 delete', r.status)
  }))
  if (done.length) await rpc(auth, 'chat_upload_forget', { p_paths: done })
  return json({ ok: true, deleted: done })
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  const auth = req.headers.get('Authorization') ?? ''
  if (!auth) return json({ error: 'not authenticated' }, 401)
  const action = new URL(req.url).searchParams.get('action')
  try {
    if (action === 'upload') {
      if (!CONFIGURED) return json({ configured: false }, 503)
      return await upload(req, auth)
    }
    const body = req.method === 'POST' ? await req.json().catch(() => ({})) : {}
    const act = action ?? body.action
    if (act === 'status' || !act) return json({ configured: CONFIGURED })
    if (!CONFIGURED) return json({ configured: false }, 503)
    if (act === 'url') return await urls(auth, Array.isArray(body.paths) ? body.paths : [], typeof body.download === 'string' ? body.download : undefined)
    if (act === 'delete') return await remove(auth, Array.isArray(body.paths) ? body.paths : [])
    return json({ error: 'unknown action' }, 400)
  } catch (e) {
    console.error(e)
    return json({ error: 'server error' }, 500)
  }
})
