/** Tepsi mini paneline giden durum (ana pencere -> panel) */
export interface MiniMusic {
  title: string
  artist: string | null
  source: 'yt' | 'sp'
  playing: boolean
  canPrev: boolean
  canNext: boolean
  /** Birlikte dinlemede dinleyici: kontroller DJ'de */
  locked: boolean
  /** Paneldeki YouTube oynatıcısı (n değişince yeniden yüklenir) */
  yt: { id: string; start: number; autoplay: boolean; n: number } | null
  spotify: string | null
}

export interface MiniPerson {
  id: string
  name: string
  avatar: string | null
  speaking: boolean
  muted: boolean
  me: boolean
}

export interface MiniCall {
  title: string
  startedAt: number | null
  muted: boolean
  people: MiniPerson[]
}

export interface MiniState {
  music: MiniMusic | null
  call: MiniCall | null
}

export type MiniCommand = 'toggle' | 'next' | 'prev' | 'mute' | 'leave' | 'open' | 'close'
