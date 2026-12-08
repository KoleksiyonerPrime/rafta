import { supabase } from './supabase'
import { openExternal } from './native'

/**
 * Sohbette fotoğraf ve dosya.
 * Dosyalar özel "chat-files" alanında durur (<sohbet>/<gönderen>/<ad>), yalnızca sohbetin üyeleri
 * kısa süreli imzalı bağlantıyla görür. Fotoğraflar kalıcıdır; diğer dosyalar 30 gün sonra
 * alıcılara kapanır ve gönderenin uygulaması bir sonraki açılışta dosyayı siler.
 */

export const CHAT_BUCKET = 'chat-files'
export const CHAT_FILE_MAX = 10 * 1024 * 1024

export interface Attachment {
  path: string
  name: string
  size: number
  mime: string
  kind: 'image' | 'file'
  w?: number
  h?: number
  /** Metin eski sürümler için otomatik yazıldı ("📷 Fotoğraf"); ekranda gösterilmez */
  auto_body?: boolean
  expires_at?: string
  purged?: boolean
}

// Sunucudaki chat_file_blocked listesiyle aynı
const BLOCKED = new Set([
  'exe', 'msi', 'msp', 'msix', 'appx', 'appxbundle', 'bat', 'cmd', 'com', 'scr', 'pif', 'cpl', 'ps1', 'psm1', 'psd1',
  'vbs', 'vbe', 'js', 'jse', 'mjs', 'wsf', 'wsh', 'hta', 'jar', 'apk', 'aab', 'dll', 'sys', 'drv', 'ocx', 'lnk', 'url',
  'reg', 'msc', 'inf', 'sh', 'bash', 'dmg', 'pkg', 'iso', 'img', 'vhd', 'vhdx', 'gadget', 'application', 'scf', 'chm'
])

const ext = (name: string) => (/\.([^./]+)$/.exec(name)?.[1] ?? '').toLowerCase()

export function isBlockedFile(name: string): boolean {
  return BLOCKED.has(ext(name))
}

/** Gönderilecek dosya: fotoğraflar küçültülür ve konum gibi gizli bilgilerden arındırılır */
export interface PreparedFile {
  blob: Blob
  name: string
  mime: string
  kind: 'image' | 'file'
  w?: number
  h?: number
}

const REENCODE = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/bmp'])
const MAX_SIDE = 1600

export class ChatFileError extends Error {
  constructor(public code: 'tooBig' | 'blocked' | 'empty') { super(code) }
}

export async function prepareChatFile(file: File): Promise<PreparedFile> {
  const name = file.name || 'dosya'
  if (isBlockedFile(name)) throw new ChatFileError('blocked')
  if (!file.size) throw new ChatFileError('empty')

  if (REENCODE.has(file.type)) {
    try {
      const bitmap = await createImageBitmap(file)
      const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height))
      const w = Math.max(1, Math.round(bitmap.width * scale))
      const h = Math.max(1, Math.round(bitmap.height * scale))
      const canvas = document.createElement('canvas')
      canvas.width = w
      canvas.height = h
      const ctx = canvas.getContext('2d')!
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(bitmap, 0, 0, w, h)
      bitmap.close()
      const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/webp', 0.85))
      if (blob) {
        if (blob.size > CHAT_FILE_MAX) throw new ChatFileError('tooBig')
        return { blob, name: name.replace(/\.[^./]+$/, '') + '.webp', mime: 'image/webp', kind: 'image', w, h }
      }
    } catch (e) {
      if (e instanceof ChatFileError) throw e
      // Çözülemeyen resim dosya olarak gider
    }
  }

  if (file.size > CHAT_FILE_MAX) throw new ChatFileError('tooBig')
  if (file.type === 'image/gif') {
    let w: number | undefined, h: number | undefined
    try { const b = await createImageBitmap(file); w = b.width; h = b.height; b.close() } catch { /* boyutsuz */ }
    return { blob: file, name, mime: 'image/gif', kind: 'image', w, h }
  }
  // Diğer dosyalar tarayıcıda açılmasın diye her zaman "indirilecek dosya" türüyle saklanır
  return { blob: file, name, mime: 'application/octet-stream', kind: 'file' }
}

function safeName(name: string): string {
  const e = ext(name)
  const base = name.replace(/\.[^./]+$/, '').normalize('NFKD').replace(/[^\w.-]+/g, '_').replace(/_+/g, '_').replace(/^[_.]+|[_.]+$/g, '')
  return `${(base || 'dosya').slice(0, 60)}${e ? `.${e.replace(/[^a-z0-9]/g, '').slice(0, 12)}` : ''}`
}

/** Dosyayı yükler, mesaja eklenecek bilgiyi döner (sunucu boyut/tür/son tarihi kendisi yazar) */
export async function uploadChatFile(conversationId: string, userId: string, f: PreparedFile): Promise<Attachment> {
  const path = `${conversationId}/${userId}/${crypto.randomUUID()}-${safeName(f.name)}`
  const { error } = await supabase.storage.from(CHAT_BUCKET).upload(path, f.blob, { contentType: f.mime, upsert: false })
  if (error) throw error
  return { path, name: f.name.slice(0, 200), size: f.blob.size, mime: f.mime, kind: f.kind, w: f.w, h: f.h }
}

export async function removeChatFile(path: string): Promise<void> {
  await supabase.storage.from(CHAT_BUCKET).remove([path])
}

/** Süresi doldu mu (alıcılara kapalı) */
export function attachmentExpired(a: Attachment): boolean {
  return !!a.purged || (!!a.expires_at && new Date(a.expires_at).getTime() < Date.now())
}

export function daysLeft(a: Attachment): number | null {
  if (!a.expires_at) return null
  return Math.max(0, Math.ceil((new Date(a.expires_at).getTime() - Date.now()) / 86400000))
}

// İmzalı bağlantılar 1 saat geçerli; 50 dakika önbellekte tutulur
const urls = new Map<string, { url: Promise<string | null>; until: number }>()
export function signedUrl(path: string): Promise<string | null> {
  const hit = urls.get(path)
  if (hit && hit.until > Date.now()) return hit.url
  const url = supabase.storage.from(CHAT_BUCKET).createSignedUrl(path, 3600)
    .then(({ data }) => data?.signedUrl ?? null)
    .catch(() => null)
  urls.set(path, { url, until: Date.now() + 50 * 60_000 })
  url.then((u) => { if (!u) urls.delete(path) })
  return url
}

/** İndir: masaüstünde "Farklı kaydet" penceresi, telefonda tarayıcı indirmesi */
export async function downloadChatFile(a: Attachment): Promise<boolean> {
  const { data } = await supabase.storage.from(CHAT_BUCKET).createSignedUrl(a.path, 300, { download: a.name })
  if (!data?.signedUrl) return false
  if (window.desktop?.download) await window.desktop.download(data.signedUrl)
  else await openExternal(data.signedUrl)
  return true
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / 1024 / 1024).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`
}

/**
 * Temizlik (günde bir kez): süresi dolan kendi dosyalarımı ve hiçbir mesaja bağlanmamış
 * eski yüklemelerimi siler, mesajları "silindi" diye işaretler. Servis anahtarı kullanılmaz.
 */
export async function cleanupMyChatFiles(userId: string): Promise<void> {
  const key = `rafta.chatFilesCleanup.${userId}`
  try {
    const last = Number(localStorage.getItem(key) ?? 0)
    if (Date.now() - last < 20 * 3600_000) return
    localStorage.setItem(key, String(Date.now()))
  } catch { /* depolama yoksa yine de dene */ }
  const { data, error } = await supabase.rpc('my_chat_files_due', { p_limit: 100 })
  if (error || !data?.length) return
  const rows = data as { path: string; message_id: string | null }[]
  const { error: rmErr } = await supabase.storage.from(CHAT_BUCKET).remove(rows.map((r) => r.path))
  if (rmErr) return
  const ids = rows.map((r) => r.message_id).filter((x): x is string => !!x)
  if (ids.length) await supabase.rpc('chat_files_mark_purged', { p_ids: ids })
}
