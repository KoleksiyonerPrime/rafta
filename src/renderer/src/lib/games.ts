import type { TFunction } from 'i18next'
import type { EntryStatus, WorkType } from './types'

/** Oyun platformları: veritabanında kısa kod (0043: ^[a-z0-9]{1,12}$), ekranda kısa ad */
export interface Platform {
  code: string
  label: string
  /** Rozet rengi (marka değil, aile rengi: PlayStation mavi, Xbox yeşil, Nintendo kırmızı...) */
  family: 'pc' | 'ps' | 'xbox' | 'nintendo' | 'mobile' | 'other'
}

export const PLATFORMS: Platform[] = [
  { code: 'pc', label: 'PC', family: 'pc' },
  { code: 'ps5', label: 'PS5', family: 'ps' },
  { code: 'ps4', label: 'PS4', family: 'ps' },
  { code: 'switch2', label: 'Switch 2', family: 'nintendo' },
  { code: 'switch', label: 'Switch', family: 'nintendo' },
  { code: 'xsx', label: 'Xbox Series', family: 'xbox' },
  { code: 'xone', label: 'Xbox One', family: 'xbox' },
  { code: 'deck', label: 'Steam Deck', family: 'pc' },
  { code: 'mac', label: 'Mac', family: 'pc' },
  { code: 'linux', label: 'Linux', family: 'pc' },
  { code: 'ios', label: 'iOS', family: 'mobile' },
  { code: 'android', label: 'Android', family: 'mobile' },
  { code: 'vr', label: 'VR', family: 'other' },
  { code: 'ps3', label: 'PS3', family: 'ps' },
  { code: 'ps2', label: 'PS2', family: 'ps' },
  { code: 'ps1', label: 'PS1', family: 'ps' },
  { code: 'psp', label: 'PSP', family: 'ps' },
  { code: 'vita', label: 'PS Vita', family: 'ps' },
  { code: 'x360', label: 'Xbox 360', family: 'xbox' },
  { code: 'xbox', label: 'Xbox', family: 'xbox' },
  { code: 'wiiu', label: 'Wii U', family: 'nintendo' },
  { code: 'wii', label: 'Wii', family: 'nintendo' },
  { code: 'gc', label: 'GameCube', family: 'nintendo' },
  { code: 'n64', label: 'N64', family: 'nintendo' },
  { code: '3ds', label: '3DS', family: 'nintendo' },
  { code: 'ds', label: 'DS', family: 'nintendo' },
  { code: 'gba', label: 'GBA', family: 'nintendo' },
  { code: 'gb', label: 'Game Boy', family: 'nintendo' },
  { code: 'snes', label: 'SNES', family: 'nintendo' },
  { code: 'nes', label: 'NES', family: 'nintendo' },
  { code: 'sega', label: 'Sega', family: 'other' },
  { code: 'other', label: 'Diğer', family: 'other' }
]

const BY_CODE = new Map(PLATFORMS.map((p) => [p.code, p]))

export const platformLabel = (code: string | null | undefined, t?: TFunction): string =>
  !code ? '' : code === 'other' && t ? t('games.otherPlatform') : BY_CODE.get(code)?.label ?? code.toUpperCase()

export const platformFamily = (code: string | null | undefined) => (code && BY_CODE.get(code)?.family) || 'other'

/** Rozet renkleri (koyu/açık temada okunur: yarı saydam zemin + açık metin) */
export const FAMILY_BADGE: Record<Platform['family'], string> = {
  pc: 'bg-slate-700/90 text-white',
  ps: 'bg-blue-600/90 text-white',
  xbox: 'bg-emerald-600/90 text-white',
  nintendo: 'bg-red-600/90 text-white',
  mobile: 'bg-violet-600/90 text-white',
  other: 'bg-zinc-600/90 text-white'
}

/** Platform listesini bilinen sırada döndürür (yeni nesil önce) */
export const sortPlatforms = (codes: string[]) => {
  const order = new Map(PLATFORMS.map((p, i) => [p.code, i]))
  return [...new Set(codes)].sort((a, b) => (order.get(a) ?? 999) - (order.get(b) ?? 999))
}

/** Wikidata platform öğesi -> kod (P400) */
export const WD_PLATFORM: Record<string, string> = {
  Q1406: 'pc', Q16338: 'pc', Q14116: 'mac', Q388: 'linux', Q107542665: 'deck',
  Q63184502: 'ps5', Q5014725: 'ps4', Q10683: 'ps3', Q10680: 'ps2', Q10677: 'ps1', Q170325: 'psp', Q188808: 'vita',
  Q98973368: 'xsx', Q13361286: 'xone', Q48263: 'x360', Q132020: 'xbox',
  Q122761124: 'switch2', Q19610114: 'switch', Q56942: 'wiiu', Q8079: 'wii', Q182172: 'gc', Q184839: 'n64',
  Q203597: '3ds', Q17679679: '3ds', Q170323: 'ds', Q188642: 'gba', Q186437: 'gb', Q203992: 'gb',
  Q172742: 'nes', Q183259: 'snes',
  Q48493: 'ios', Q64350339: 'ios', Q94: 'android',
  Q99620218: 'vr', Q10676: 'sega', Q184198: 'sega'
}

/** Hikayesi olmayan türler: spor, yarış, dövüş, bulmaca, MOBA, battle royale, ritim, parti, kart, MMO, sandbox */
const NO_STORY_GENRES = new Set([
  'Q868217', 'Q1478420', 'Q860750', 'Q846224', 'Q54767', 'Q1189206', 'Q30607131', 'Q2632782', 'Q584105',
  'Q7888616', 'Q48997688', 'Q862490', 'Q25397095'
])
/** Hikayeli türler: RPG, aksiyon-RPG, macera, aksiyon-macera, görsel roman */
const STORY_GENRES = new Set(['Q744038', 'Q1422746', 'Q23916', 'Q343568', 'Q689445'])
const SINGLE_PLAYER = 'Q208850'
const MULTIPLAYER = 'Q6895044'

/** Wikidata türü (P136) ve oyun modundan (P404) hikaye tahmini; emin değilse undefined (hikayeli sayılır) */
export function guessHasStory(genres: string[], modes: string[]): boolean | undefined {
  if (genres.some((g) => STORY_GENRES.has(g))) return true
  if (genres.some((g) => NO_STORY_GENRES.has(g))) return false
  if (modes.includes(MULTIPLAYER) && !modes.includes(SINGLE_PLAYER)) return false
  return undefined
}

/** Durum etiketinin çeviri anahtarı: hikayesiz oyunda "Bitirdim" yerine "Oynadım" */
export function statusKey(work: { type: WorkType; has_story?: boolean | null }, status: EntryStatus): string {
  if (work.type === 'game' && status === 'completed' && work.has_story === false) return 'status.game.played'
  return `status.${work.type}.${status}`
}
