import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { STATUS_DOT } from './status'
import { countForList, LISTS, type ListKey } from '../lib/lists'
import type { LibraryItem } from '../lib/types'

function useCounts(items: Iterable<LibraryItem> | null): Record<ListKey, number> | null {
  return useMemo(() => {
    if (!items) return null
    const arr = [...items]
    return Object.fromEntries(LISTS.map((l) => [l.key, countForList(arr, l)])) as Record<ListKey, number>
  }, [items])
}

/** Yatay sekmeler: kütüphanenin üstünde (Okuyorum, Okudum…) ve profilde kütüphane sekmesinde */
export function ListChips({ active, items, who, to, onPick, allLabel }: {
  active: ListKey | null
  items: Iterable<LibraryItem> | null
  who: 'mine' | 'other'
  /** bağlantı olarak (telefon) */
  to?: (key: ListKey | null) => string
  /** düğme olarak (profil) */
  onPick?: (key: ListKey | null) => void
  allLabel: string
}) {
  const { t } = useTranslation()
  const counts = useCounts(items)
  const cls = (on: boolean) => `flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-xs transition ${
    on ? 'border-accent/60 bg-accent/15 text-text' : 'border-line text-muted hover:text-text'}`
  const chip = (key: ListKey | null, label: string, dot?: string) => {
    const body = (
      <>
        {dot && <span className={`h-1.5 w-1.5 rounded-full ${dot}`} />}
        {label}
        {key && counts && <span className="opacity-70">{counts[key]}</span>}
      </>
    )
    return to
      ? <Link key={key ?? 'all'} to={to(key)} replace className={cls(active === key)}>{body}</Link>
      : <button key={key ?? 'all'} onClick={() => onPick?.(key)} className={cls(active === key)}>{body}</button>
  }
  return (
    <div className="-mx-1 mb-4 flex gap-1.5 overflow-x-auto px-1 pb-1 [scrollbar-width:none]">
      {chip(null, allLabel)}
      {LISTS.map((l) => chip(l.key, t(`lists.${who}.${l.key}`), STATUS_DOT[l.status]))}
    </div>
  )
}
