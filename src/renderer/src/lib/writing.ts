import { supabase } from './supabase'
import { prepareImage } from './image'
import type { TFunction } from 'i18next'
import type { Profile } from './types'
import type { Track } from './music'

type MiniProfile = Pick<Profile, 'id' | 'username' | 'display_name' | 'avatar_url'>

export type WritingKind = 'story' | 'book'
export const LICENSES = ['all_rights', 'cc_by', 'cc_by_sa', 'cc_by_nc', 'cc_by_nc_sa', 'cc_by_nd', 'cc_by_nc_nd', 'cc0'] as const
export type License = (typeof LICENSES)[number]
export const GENRES = ['fantasy', 'scifi', 'romance', 'mystery', 'thriller', 'horror', 'literary', 'historical',
  'adventure', 'humor', 'drama', 'poetry', 'fanfiction', 'children', 'young_adult', 'nonfiction', 'other'] as const
export type Genre = (typeof GENRES)[number]

/** Creative Commons lisansının resmi sayfası (Tüm hakları saklı için yok) */
export function licenseUrl(l: License): string | null {
  if (l === 'all_rights') return null
  if (l === 'cc0') return 'https://creativecommons.org/publicdomain/zero/1.0/'
  return `https://creativecommons.org/licenses/${l.slice(3).replace(/_/g, '-')}/4.0/`
}
/** Metni kopyalamak serbest mi? (Tüm hakları saklı eserlerde okuyucu kopyalamayı engeller) */
export const copyAllowed = (l: License) => l !== 'all_rights'

export interface Writing {
  id: string
  kind: WritingKind
  title: string
  summary: string | null
  cover_url: string | null
  language: string
  genre: Genre | null
  tags: string[]
  mature: boolean
  license: License
  completed: boolean
  published_at: string | null
  created_at: string
  updated_at: string
  work_id: string | null
  author: MiniProfile
  likes: number
  reads: number
  comments: number
  chapters: number
  words: number
  last_chapter_at: string | null
  liked: boolean
  following: boolean
  my_chapter: string | null
}

export interface ChapterInfo {
  id: string
  position: number
  title: string
  words: number
  published_at: string | null
  updated_at: string
  comments: number
}

export type WritingDetail = Writing & { chapter_list: ChapterInfo[] }

export interface Chapter {
  id: string
  writing_id: string
  author_id: string
  position: number
  title: string
  body: string
  words: number
  published_at: string | null
  updated_at: string
  music: Track[]
}

export interface WritingComment {
  id: string
  body: string
  created_at: string
  author: MiniProfile
}

export type ListMode = 'latest' | 'popular' | 'following' | 'reading' | 'mine' | 'user'

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args)
  if (error) throw error
  return data as T
}

export const listWritings = (mode: ListMode, opts: { target?: string; kind?: WritingKind | null; genre?: Genre | null; limit?: number; offset?: number } = {}) =>
  rpc<Writing[]>('list_writings', {
    mode, target: opts.target ?? null, kind_filter: opts.kind ?? null, genre_filter: opts.genre ?? null,
    lim: opts.limit ?? 24, off: opts.offset ?? 0
  })

export const getWriting = (id: string) => rpc<WritingDetail | null>('get_writing', { w: id })
export const createWriting = (kind: WritingKind, title: string) => rpc<string>('create_writing', { kind, title })
export const addChapter = (writingId: string, title = '') => rpc<string>('add_chapter', { w: writingId, title })
export const publishWriting = (id: string, publish: boolean) => rpc<void>('publish_writing', { w: id, publish })
export const publishChapter = (id: string, publish: boolean) => rpc<void>('publish_chapter', { ch: id, publish })
export const markChapterRead = (id: string) => rpc<void>('mark_chapter_read', { ch: id }).catch(() => {})

export type WritingPatch = Partial<Pick<Writing, 'title' | 'summary' | 'cover_url' | 'language' | 'genre' | 'tags' | 'mature' | 'license' | 'completed'>>

export async function updateWriting(id: string, patch: WritingPatch): Promise<void> {
  const { error } = await supabase.from('writings').update(patch).eq('id', id)
  if (error) throw error
}

export async function deleteWriting(id: string): Promise<void> {
  const { error } = await supabase.from('writings').delete().eq('id', id)
  if (error) throw error
}

export async function getChapter(id: string): Promise<Chapter | null> {
  const { data, error } = await supabase.from('writing_chapters')
    .select('id, writing_id, author_id, position, title, body, words, published_at, updated_at, music').eq('id', id).maybeSingle()
  if (error) throw error
  return data as Chapter | null
}

export async function saveChapter(id: string, patch: Partial<Pick<Chapter, 'title' | 'body' | 'position' | 'music'>>): Promise<void> {
  const { error } = await supabase.from('writing_chapters').update(patch).eq('id', id)
  if (error) throw error
}

export async function deleteChapter(id: string): Promise<void> {
  const { error } = await supabase.from('writing_chapters').delete().eq('id', id)
  if (error) throw error
}

/** İki bölümün yerini değiştir */
export async function swapChapters(a: ChapterInfo, b: ChapterInfo): Promise<void> {
  await saveChapter(a.id, { position: b.position })
  await saveChapter(b.id, { position: a.position })
}

export async function uploadWritingCover(file: File): Promise<string> {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) throw new Error('not authenticated')
  const blob = await prepareImage(file, 400, 600)
  const path = `${user.id}/${crypto.randomUUID()}.webp`
  const { error } = await supabase.storage.from('work-covers').upload(path, blob, { contentType: 'image/webp' })
  if (error) throw error
  return supabase.storage.from('work-covers').getPublicUrl(path).data.publicUrl
}

export async function setLiked(writingId: string, like: boolean): Promise<void> {
  const q = like
    ? supabase.from('writing_likes').insert({ writing_id: writingId })
    : supabase.from('writing_likes').delete().eq('writing_id', writingId)
  const { error } = await q
  if (error && error.code !== '23505') throw error
}

export async function setFollowing(writingId: string, follow: boolean): Promise<void> {
  const q = follow
    ? supabase.from('writing_follows').insert({ writing_id: writingId })
    : supabase.from('writing_follows').delete().eq('writing_id', writingId)
  const { error } = await q
  if (error && error.code !== '23505') throw error
}

export async function getComments(chapterId: string): Promise<WritingComment[]> {
  const { data, error } = await supabase.from('writing_comments')
    .select('id, body, created_at, author:profiles!writing_comments_author_id_fkey(id, username, display_name, avatar_url)')
    .eq('chapter_id', chapterId).order('created_at', { ascending: true }).limit(500)
  if (error) throw error
  return data as unknown as WritingComment[]
}

export async function addComment(chapterId: string, body: string): Promise<void> {
  const { error } = await supabase.from('writing_comments').insert({ chapter_id: chapterId, body })
  if (error) throw error
}

export async function deleteComment(id: string): Promise<void> {
  const { error } = await supabase.from('writing_comments').delete().eq('id', id)
  if (error) throw error
}

/** +18 içerik tercihi (cihazda saklanır) */
export function showMature(): boolean {
  try { return localStorage.getItem('showMature') === '1' } catch { return false }
}
export function setShowMature(v: boolean): void {
  try { localStorage.setItem('showMature', v ? '1' : '0') } catch { /* yok say */ }
}

/** Okuyucu tercihleri */
export interface ReaderPrefs { size: number; width: 'narrow' | 'wide'; leading: number }
const DEFAULT_PREFS: ReaderPrefs = { size: 19, width: 'narrow', leading: 1.8 }
export function readerPrefs(): ReaderPrefs {
  try { return { ...DEFAULT_PREFS, ...JSON.parse(localStorage.getItem('readerPrefs') ?? '{}') } } catch { return DEFAULT_PREFS }
}
export function saveReaderPrefs(p: ReaderPrefs): void {
  try { localStorage.setItem('readerPrefs', JSON.stringify(p)) } catch { /* yok say */ }
}

/** Okuma süresi (dakika, ~230 kelime/dk) */
export const readingMinutes = (words: number) => Math.max(1, Math.round(words / 230))

/** Bölüm adı boşsa "Bölüm 3" */
export const chapterLabel = (c: Pick<ChapterInfo, 'title'>, index: number, t: TFunction) =>
  c.title.trim() || String(t('writing.chapterN', { n: index + 1 }))
