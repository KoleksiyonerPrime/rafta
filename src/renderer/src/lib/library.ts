import { supabase } from './supabase'
import { prepareImage } from './image'
import { emitLibraryChanged } from './events'
import { withDetails, type ExternalWork } from './external'
import type { LibraryEntry, LibraryItem, Shelf, Work, WorkType } from './types'

async function myId(): Promise<string> {
  const { data } = await supabase.auth.getSession()
  if (!data.session) throw new Error('not authenticated')
  return data.session.user.id
}

export function isExternal(w: Work | ExternalWork): w is ExternalWork {
  return !('id' in w)
}

export async function getLibrary(userId: string): Promise<LibraryItem[]> {
  const { data, error } = await supabase
    .from('library_entries')
    .select('*, work:works(*)')
    .eq('user_id', userId)
    .order('updated_at', { ascending: false })
    .limit(5000)
  if (error) throw error
  return (data ?? []) as LibraryItem[]
}

export async function getMyEntry(workId: string): Promise<LibraryEntry | null> {
  const { data, error } = await supabase.from('library_entries').select('*').eq('user_id', await myId()).eq('work_id', workId).maybeSingle()
  if (error) throw error
  return data
}

export async function getWork(id: string): Promise<Work> {
  const { data, error } = await supabase.from('works').select('*').eq('id', id).single()
  if (error) throw error
  return data
}

/** Dış kaynaktan gelen eseri kataloğa ekler (varsa mevcut olanı döndürür) */
export async function ensureWork(w: Work | ExternalWork, uiLang: string): Promise<Work> {
  if (!isExternal(w)) return w
  const full = await withDetails(w, uiLang).catch(() => w)
  const { needsDetails: _skip, creatorIds: _ids, tvmazeId: _tv, tmdbId: _tm, popularity: _pop, ...payload } = full
  const { data, error } = await supabase.rpc('upsert_external_work', { w: payload })
  if (error) throw error
  return getWork(data as string)
}

export interface ManualWorkInput {
  type: WorkType
  title: string
  original_title?: string
  alt_titles: string[]
  creators: string[]
  year?: number
  original_language?: string
  isbn13?: string
  page_count?: number
  episode_count?: number
  publisher?: string
  description?: string
  /** Oyunlarda: çıktığı platformlar ve hikayeli mi */
  platforms?: string[]
  has_story?: boolean | null
}

export async function createManualWork(input: ManualWorkInput, cover?: File): Promise<Work> {
  const uid = await myId()
  let cover_url: string | null = null
  if (cover) {
    const blob = await prepareImage(cover, 400, 600)
    const path = `${uid}/${crypto.randomUUID()}.webp`
    const { error } = await supabase.storage.from('work-covers').upload(path, blob, { contentType: 'image/webp' })
    if (error) throw error
    cover_url = supabase.storage.from('work-covers').getPublicUrl(path).data.publicUrl
  }
  const { data, error } = await supabase
    .from('works')
    .insert({ ...input, source: 'manual', cover_url, created_by: uid })
    .select()
    .single()
  if (error) throw error
  return data
}

/** Kapağı olmayan bir esere topluluk kapağı yükle (yeni kapak adresini döndürür) */
export async function uploadCommunityCover(workId: string, file: File): Promise<string> {
  const uid = await myId()
  const blob = await prepareImage(file, 400, 600)
  const path = `${uid}/${crypto.randomUUID()}.webp`
  const { error } = await supabase.storage.from('work-covers').upload(path, blob, { contentType: 'image/webp' })
  if (error) throw error
  const url = supabase.storage.from('work-covers').getPublicUrl(path).data.publicUrl
  const { error: e2 } = await supabase.rpc('set_community_cover', { work: workId, url })
  if (e2) {
    await supabase.storage.from('work-covers').remove([path])
    throw e2
  }
  emitLibraryChanged()
  return url
}

/** Kendi yüklediğin topluluk kapağını kaldır */
export async function removeCommunityCover(workId: string): Promise<void> {
  const { error } = await supabase.rpc('remove_community_cover', { work: workId })
  if (error) throw error
  emitLibraryChanged()
}

export type CoverUploadStatus = { allowed: true } | { allowed: false; reason: 'banned' | 'new_account' | 'few_entries' | 'limit' }

export async function coverUploadStatus(): Promise<CoverUploadStatus> {
  const { data, error } = await supabase.rpc('cover_upload_status')
  if (error) throw error
  return data as CoverUploadStatus
}

export type CoverReportReason = 'inappropriate' | 'wrong' | 'low_quality'

/** Topluluk kapağını bildir; true dönerse kapak bildirimlerle kaldırıldı */
export async function reportCover(workId: string, reason: CoverReportReason): Promise<boolean> {
  const { data, error } = await supabase.rpc('report_community_cover', { work: workId, reason })
  if (error) throw error
  if (data) emitLibraryChanged()
  return !!data
}

let adminCache: Promise<boolean> | null = null
export function isAppAdmin(): Promise<boolean> {
  adminCache ??= Promise.resolve(supabase.rpc('is_app_admin')).then(({ data }) => !!data, () => false)
  return adminCache
}

/** Yönetici: topluluk kapağını hemen kaldır, isterse yükleyeni yasakla */
export async function moderateCover(workId: string, ban: boolean): Promise<void> {
  const { error } = await supabase.rpc('moderate_cover', { work: workId, ban })
  if (error) throw error
  emitLibraryChanged()
}

export type EntryInput = Partial<Omit<LibraryEntry, 'id' | 'user_id' | 'created_at' | 'updated_at' | 'times_completed'>> & {
  work_id: string
}

export async function saveEntry(input: EntryInput): Promise<LibraryEntry> {
  const { data, error } = await supabase
    .from('library_entries')
    .upsert({ ...input, user_id: await myId() }, { onConflict: 'user_id,work_id' })
    .select()
    .single()
  if (error) throw error
  emitLibraryChanged()
  return data
}

/** Tek alan güncelle (hızlı ilerleme, bitirdim) */
export async function updateEntry(id: string, patch: Partial<Pick<LibraryEntry, 'status' | 'progress'>>): Promise<void> {
  const { error } = await supabase.from('library_entries').update(patch).eq('id', id)
  if (error) throw error
  emitLibraryChanged()
}

/** Okuyacağım/İzleyeceğim sırasını kaydet (verilen sırayla) */
export async function setQueueOrder(ids: string[]): Promise<void> {
  const { error } = await supabase.rpc('set_queue_order', { p_ids: ids })
  if (error) throw error
  emitLibraryChanged()
}

export async function deleteEntry(id: string): Promise<void> {
  const { error } = await supabase.from('library_entries').delete().eq('id', id)
  if (error) throw error
  emitLibraryChanged()
}

export async function shareToFeed(entry: LibraryEntry, note: string): Promise<void> {
  const { error } = await supabase.from('posts').insert({ body: note.trim() || null, work_id: entry.work_id, entry_id: entry.id })
  if (error) throw error
}

// ------------------------------------------------------------------ Raflar
export async function getShelves(userId: string): Promise<Shelf[]> {
  const { data, error } = await supabase
    .from('shelves')
    .select('*, items:shelf_items(work_id)')
    .eq('user_id', userId)
    .order('created_at')
  if (error) throw error
  return (data ?? []).map(({ items, ...s }) => ({ ...s, work_ids: (items as { work_id: string }[]).map((i) => i.work_id) }))
}

export async function createShelf(name: string, isPublic = true): Promise<Shelf> {
  const { data, error } = await supabase.from('shelves').insert({ name: name.trim(), is_public: isPublic }).select().single()
  if (error) throw error
  emitLibraryChanged()
  return { ...data, work_ids: [] }
}

export async function updateShelf(id: string, patch: Partial<Pick<Shelf, 'name' | 'is_public' | 'description'>>): Promise<void> {
  const { error } = await supabase.from('shelves').update(patch).eq('id', id)
  if (error) throw error
  emitLibraryChanged()
}

export async function deleteShelf(id: string): Promise<void> {
  const { error } = await supabase.from('shelves').delete().eq('id', id)
  if (error) throw error
  emitLibraryChanged()
}

/** Eserin hangi raflarda olacağını ayarlar (eklenenler eklenir, çıkarılanlar silinir) */
export async function setWorkShelves(workId: string, shelves: Shelf[], selected: Set<string>): Promise<void> {
  const add = shelves.filter((s) => selected.has(s.id) && !s.work_ids.includes(workId)).map((s) => ({ shelf_id: s.id, work_id: workId }))
  const remove = shelves.filter((s) => !selected.has(s.id) && s.work_ids.includes(workId)).map((s) => s.id)
  if (add.length) {
    const { error } = await supabase.from('shelf_items').insert(add)
    if (error) throw error
  }
  if (remove.length) {
    const { error } = await supabase.from('shelf_items').delete().eq('work_id', workId).in('shelf_id', remove)
    if (error) throw error
  }
}

export async function recentWorks(limit = 24): Promise<Work[]> {
  const { data, error } = await supabase.from('works').select('*').order('created_at', { ascending: false }).limit(limit)
  if (error) throw error
  return data ?? []
}
