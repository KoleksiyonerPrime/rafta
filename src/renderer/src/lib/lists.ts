import type { EntryStatus, LibraryItem, WorkType } from './types'

/** Okudum / Okuyorum / Okuyacağım, İzledim / İzliyorum / İzleyeceğim, Oynuyorum / Bitirdim / Oynayacağım ve Yarım bıraktım sayfaları */
export type ListKey = 'reading' | 'read' | 'to-read' | 'watching' | 'watched' | 'to-watch' | 'playing' | 'played' | 'to-play' | 'dropped'

export interface ListDef {
  key: ListKey
  status: EntryStatus
  types: WorkType[]
  group: 'read' | 'watch' | 'play' | 'other'
}

export const LISTS: ListDef[] = [
  { key: 'reading', status: 'in_progress', types: ['book'], group: 'read' },
  { key: 'read', status: 'completed', types: ['book'], group: 'read' },
  { key: 'to-read', status: 'planned', types: ['book'], group: 'read' },
  { key: 'watching', status: 'in_progress', types: ['movie', 'series'], group: 'watch' },
  { key: 'watched', status: 'completed', types: ['movie', 'series'], group: 'watch' },
  { key: 'to-watch', status: 'planned', types: ['movie', 'series'], group: 'watch' },
  { key: 'playing', status: 'in_progress', types: ['game'], group: 'play' },
  { key: 'played', status: 'completed', types: ['game'], group: 'play' },
  { key: 'to-play', status: 'planned', types: ['game'], group: 'play' },
  { key: 'dropped', status: 'dropped', types: ['book', 'movie', 'series', 'game'], group: 'other' }
]

export const listDef = (key: string | undefined): ListDef | undefined => LISTS.find((l) => l.key === key)

const time = (s: string | null | undefined) => (s ? new Date(s).getTime() : 0)

/** Sıra: okuyorum → son hareket; okudum → bitiş tarihi; okuyacağım → kullanıcının sırası */
export function sortForList(items: LibraryItem[], def: ListDef): LibraryItem[] {
  const arr = [...items]
  if (def.status === 'planned') {
    return arr.sort((a, b) => {
      const pa = a.queue_pos ?? Infinity, pb = b.queue_pos ?? Infinity
      if (pa !== pb) return pa - pb
      return time(a.created_at) - time(b.created_at)
    })
  }
  if (def.status === 'completed') {
    return arr.sort((a, b) => (b.finished_at ?? '').localeCompare(a.finished_at ?? '') || time(b.updated_at) - time(a.updated_at))
  }
  return arr.sort((a, b) => time(b.updated_at) - time(a.updated_at))
}

export function itemsForList(items: LibraryItem[], def: ListDef, type: 'all' | WorkType = 'all'): LibraryItem[] {
  return sortForList(items.filter((i) => i.status === def.status && def.types.includes(i.work.type) && (type === 'all' || i.work.type === type)), def)
}

export function countForList(items: Iterable<LibraryItem>, def: ListDef): number {
  let n = 0
  for (const i of items) if (i.status === def.status && def.types.includes(i.work.type)) n++
  return n
}

/** Bitirdiklerim yıllara göre (tarihsizler en sonda) */
export function groupByYear(items: LibraryItem[]): { year: number | null; items: LibraryItem[] }[] {
  const map = new Map<number | null, LibraryItem[]>()
  for (const i of items) {
    const y = i.finished_at ? Number(i.finished_at.slice(0, 4)) : null
    if (!map.has(y)) map.set(y, [])
    map.get(y)!.push(i)
  }
  return [...map.entries()]
    .sort(([a], [b]) => (a === null ? 1 : b === null ? -1 : b - a))
    .map(([year, items]) => ({ year, items }))
}
