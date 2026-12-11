// supabase/migrations ile birebir eşleşen tipler
export type WorkType = 'book' | 'movie' | 'series'
export type EntryStatus = 'in_progress' | 'completed' | 'planned' | 'dropped'
export type WorkSource = 'tmdb' | 'wikidata' | 'tvmaze' | 'openlibrary' | 'googlebooks' | 'manual' | 'rafta'
export type FollowStatus = 'pending' | 'accepted'

export const WORK_TYPES: WorkType[] = ['book', 'movie', 'series']

export interface Profile {
  id: string
  username: string
  display_name: string | null
  bio: string | null
  avatar_url: string | null
  cover_url: string | null
  locale: 'tr' | 'en'
  is_private: boolean
  /** Profil ve paylaşımlar web bağlantısıyla açılabilir (0041; eski kayıtlarda olmayabilir) */
  web_visible?: boolean
  onboarded: boolean
  timezone: string | null
  ui_theme: import('./theme').ThemeId
  ui_scale: 'sm' | 'md' | 'lg'
  /** Sisteme uy (0037 ile geldi; eski kayıtlarda olmayabilir) */
  ui_theme_auto?: boolean
  ui_theme_dark?: import('./theme').ThemeId
  ui_theme_light?: import('./theme').ThemeId
  profile_wallpaper: string | null
  app_wallpaper: string | null
  created_at: string
}

export interface Work {
  id: string
  type: WorkType
  title: string
  original_title: string | null
  alt_titles: string[]
  original_language: string | null
  creators: string[]
  year: number | null
  cover_url: string | null
  /** topluluk kapağını yükleyen */
  cover_by?: string | null
  description: string | null
  isbn13: string | null
  page_count: number | null
  episode_count: number | null
  publisher?: string | null
  source: WorkSource
  external_id: string | null
}

export interface LibraryEntry {
  id: string
  user_id: string
  work_id: string
  status: EntryStatus
  rating: number | null // 1-10
  progress: number | null // sayfa veya bölüm
  times_completed: number
  started_at: string | null
  finished_at: string | null
  review: string | null
  is_favorite: boolean
  read_language: string | null
  translator: string | null
  review_spoiler: boolean
  /** Okuyacağım/İzleyeceğim sırası (küçük önde, boş olanlar sonda) */
  queue_pos?: number | null
  created_at: string
  updated_at: string
}

export interface LibraryItem extends LibraryEntry {
  work: Work
}

export interface Shelf {
  id: string
  user_id: string
  name: string
  description: string | null
  is_public: boolean
  created_at: string
  /** rafa eklenmiş eser id'leri */
  work_ids: string[]
}

export const ENTRY_STATUSES: EntryStatus[] = ['in_progress', 'completed', 'planned', 'dropped']

export interface ProfileStats {
  year: number
  followers: number
  following: number
  can_view: boolean
  follow_status: FollowStatus | null
  i_blocked?: boolean
  blocked_me?: boolean
  muted?: boolean
  year_completed?: Record<WorkType, number>
  total_completed?: number
  in_progress?: number
  planned?: number
  avg_rating?: number | null
  top_languages?: string[]
}

export interface Favorite {
  position: number
  work: Work
}

export interface YearlyGoal {
  year: number
  work_type: WorkType
  target: number
}
