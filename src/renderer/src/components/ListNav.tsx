import { useMemo, useState } from 'react'
import { Link, NavLink } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ChevronDown } from 'lucide-react'
import { STATUS_DOT } from './status'
import { useLibraryActions } from './LibraryActions'
import { countForList, LISTS, type ListKey } from '../lib/lists'
import type { LibraryItem } from '../lib/types'

const OPEN_KEY = 'rafta.navLists'

function useCounts(items: Iterable<LibraryItem> | null): Record<ListKey, number> | null {
  return useMemo(() => {
    if (!items) return null
    const arr = [...items]
    return Object.fromEntries(LISTS.map((l) => [l.key, countForList(arr, l)])) as Record<ListKey, number>
  }, [items])
}

/** Kenar çubuğunda Kütüphane'nin altındaki sayfalar (açılıp kapanır, hatırlanır) */
export function SidebarLists() {
  const { t } = useTranslation()
  const { myEntries } = useLibraryActions()
  const counts = useCounts(myEntries.values())
  const [open, setOpen] = useState(() => { try { return localStorage.getItem(OPEN_KEY) !== '0' } catch { return true } })
  const toggle = () => setOpen((o) => { try { localStorage.setItem(OPEN_KEY, o ? '0' : '1') } catch { /* yok say */ } return !o })

  return (
    <div className="mb-1">
      <button onClick={toggle} aria-expanded={open}
        className="ml-[30px] flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] text-muted/80 hover:text-text">
        <ChevronDown size={12} className={`transition ${open ? '' : '-rotate-90'}`} />{t('lists.navToggle')}
      </button>
      {open && (
        <div className="ml-[30px] mt-0.5 flex flex-col border-l border-line/60 pl-2">
          {LISTS.map((l, i) => (
            <NavLink key={l.key} to={`/library/${l.key}`}
              className={({ isActive }) => `flex items-center gap-2 rounded-lg px-2 py-[5px] text-[12.5px] transition ${
                isActive ? 'bg-accent/12 font-medium text-text' : 'text-muted hover:bg-panel-2/70 hover:text-text'} ${i === 3 || i === 6 ? 'mt-1.5' : ''}`}>
              <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${STATUS_DOT[l.status]}`} />
              <span className="flex-1 truncate">{t(`lists.mine.${l.key}`)}</span>
              {counts && counts[l.key] > 0 && <span className="text-[10.5px] tabular-nums opacity-70">{counts[l.key]}</span>}
            </NavLink>
          ))}
        </div>
      )}
    </div>
  )
}

/** Yatay sekmeler: telefonda kütüphanenin üstünde, profilde kütüphane sekmesinde */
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
