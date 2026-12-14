import { useIsPhone } from '../lib/useIsPhone'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Globe, Heart, LayoutGrid, List, Lock, Plus, Search, Trash2 } from 'lucide-react'
import WorkCover, { PlatformBadge } from './WorkCover'
import { STATUS_DOT, STATUS_PILL } from './status'
import { useLibraryActions } from './LibraryActions'
import { onLibraryChanged } from '../lib/events'
import { norm } from '../lib/importParsers'
import { createShelf, deleteShelf, getLibrary, getShelves, updateShelf } from '../lib/library'
import { ENTRY_STATUSES, WORK_TYPES, type EntryStatus, type LibraryItem, type Shelf, type WorkType } from '../lib/types'
import { platformLabel, statusKey } from '../lib/games'

type Sort = 'updated' | 'added' | 'rating' | 'title' | 'finished'
type View = 'grid' | 'list'

const loadView = (): View => {
  try { return (localStorage.getItem('libraryView') as View) || 'grid' } catch { return 'grid' }
}

const sorters: Record<Sort, (a: LibraryItem, b: LibraryItem) => number> = {
  updated: (a, b) => b.updated_at.localeCompare(a.updated_at),
  added: (a, b) => b.created_at.localeCompare(a.created_at),
  rating: (a, b) => (b.rating ?? -1) - (a.rating ?? -1),
  title: (a, b) => a.work.title.localeCompare(b.work.title, undefined, { sensitivity: 'base' }),
  finished: (a, b) => (b.finished_at ?? '').localeCompare(a.finished_at ?? '')
}

export default function LibraryBrowser({ userId, ownerName, editable, layout: layoutProp = 'page', statusChips = true }: {
  userId: string
  ownerName: string
  editable: boolean
  layout?: 'page' | 'embedded'
  /** Durum filtreleri; kütüphane sayfasında üstteki Okuyorum/Okudum sekmeleri aynı işi gördüğü için kapalı */
  statusChips?: boolean
}) {
  // Telefonda raf paneli yerine açılır liste
  const phone = useIsPhone()
  const layout = phone ? 'embedded' : layoutProp
  const { t } = useTranslation()
  const { openWork, viewEntry, openSearch } = useLibraryActions()
  const [items, setItems] = useState<LibraryItem[] | null>(null)
  const [shelves, setShelves] = useState<Shelf[]>([])
  const [type, setType] = useState<'all' | WorkType>('all')
  const [status, setStatus] = useState<EntryStatus | null>(null)
  const [shelfId, setShelfId] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [sort, setSort] = useState<Sort>('updated')
  const [view, setView] = useState<View>(loadView)
  const [newShelf, setNewShelf] = useState<string | null>(null)

  const load = useCallback(() => {
    getLibrary(userId).then(setItems).catch(() => setItems([]))
    getShelves(userId).then(setShelves).catch(() => setShelves([]))
  }, [userId])

  useEffect(() => {
    load()
    return editable ? onLibraryChanged(load) : undefined
  }, [load, editable])

  function changeView(v: View) {
    setView(v)
    try { localStorage.setItem('libraryView', v) } catch { /* yok say */ }
  }

  const shelf = shelves.find((s) => s.id === shelfId)
  const base = useMemo(() => (items ?? []).filter((i) => !shelf || shelf.work_ids.includes(i.work_id)), [items, shelf])
  const byType = useMemo(() => base.filter((i) => type === 'all' || i.work.type === type), [base, type])
  const filtered = useMemo(() => {
    const nq = norm(q)
    return byType
      .filter((i) => !status || i.status === status)
      .filter((i) => !nq || norm([i.work.title, i.work.original_title, ...i.work.alt_titles, ...i.work.creators].join(' ')).includes(nq))
      .sort(sorters[sort])
  }, [byType, status, q, sort])

  const typeCount = (wt: 'all' | WorkType) => base.filter((i) => wt === 'all' || i.work.type === wt).length
  const statusCount = (s: EntryStatus) => byType.filter((i) => i.status === s).length
  const statusLabelType: WorkType = type === 'all' ? 'book' : type

  function open(item: LibraryItem) {
    if (editable) openWork(item.work)
    else viewEntry(item, ownerName, shelves)
  }

  async function addShelf() {
    const name = newShelf?.trim()
    setNewShelf(null)
    if (name) await createShelf(name).then(load).catch(() => {})
  }

  const shelfPanel = (editable || shelves.length > 0) && (
    <aside className={layout === 'page' ? 'w-52 shrink-0' : 'hidden'}>
      <h3 className="mb-2 px-2 text-xs font-semibold uppercase tracking-wider text-muted">{t('library.shelves')}</h3>
      <div className="flex flex-col gap-0.5">
        <ShelfButton active={!shelfId} label={t('library.all')} count={items?.length ?? 0} onClick={() => setShelfId(null)} />
        {shelves.map((s) => (
          <div key={s.id} className="group relative">
            <ShelfButton active={shelfId === s.id} label={s.name} count={s.work_ids.length} isPrivate={!s.is_public} onClick={() => setShelfId(s.id)} />
            {editable && (
              <div className="absolute right-1 top-1/2 hidden -translate-y-1/2 gap-0.5 bg-panel-2 group-hover:flex">
                <button title={s.is_public ? t('library.shelfPrivate') : t('library.shelfPublic')}
                  onClick={() => updateShelf(s.id, { is_public: !s.is_public })} className="rounded p-1 text-muted hover:text-text">
                  {s.is_public ? <Lock size={12} /> : <Globe size={12} />}
                </button>
                <button title={t('library.deleteShelf')} className="rounded p-1 text-muted hover:text-red-300"
                  onClick={() => { if (confirm(t('library.deleteShelfConfirm', { name: s.name }))) { if (shelfId === s.id) setShelfId(null); deleteShelf(s.id) } }}>
                  <Trash2 size={12} />
                </button>
              </div>
            )}
          </div>
        ))}
        {editable && (newShelf === null ? (
          <button onClick={() => setNewShelf('')} className="mt-1 flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-muted hover:text-text">
            <Plus size={14} />{t('library.newShelf')}
          </button>
        ) : (
          <input autoFocus className="input mt-1 py-1.5" placeholder={t('library.shelfName')} maxLength={80} value={newShelf}
            onChange={(e) => setNewShelf(e.target.value)} onBlur={addShelf}
            onKeyDown={(e) => { if (e.key === 'Enter') addShelf(); if (e.key === 'Escape') setNewShelf(null) }} />
        ))}
      </div>
    </aside>
  )

  return (
    <div className="flex gap-6">
      {shelfPanel}
      <div className="min-w-0 flex-1">
        {/* Tür sekmeleri */}
        <div className={`${statusChips ? 'mb-3' : 'mb-5'} flex flex-wrap items-center gap-2`}>
          <div className="flex gap-1 rounded-xl bg-panel p-1 max-md:w-full max-md:overflow-x-auto">
            {(['all', ...WORK_TYPES] as const).map((wt) => (
              <button key={wt} onClick={() => { setType(wt); setStatus(null) }}
                className={`shrink-0 rounded-lg px-3 py-1.5 text-sm transition max-md:flex-1 max-md:px-2 ${type === wt ? 'bg-panel-2 text-text' : 'text-muted hover:text-text'}`}>
                {wt === 'all' ? t('library.all') : t(`type.${wt}`)} <span className="text-xs text-muted">{typeCount(wt)}</span>
              </button>
            ))}
          </div>
          {layout === 'embedded' && shelves.length > 0 && (
            <select className="input w-auto py-1.5" value={shelfId ?? ''} onChange={(e) => setShelfId(e.target.value || null)}>
              <option value="">{t('library.shelves')}: {t('library.all')}</option>
              {shelves.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.work_ids.length})</option>)}
            </select>
          )}
          <div className="relative ml-auto max-md:order-last max-md:ml-0 max-md:w-full">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <input className="input bidi w-52 py-1.5 pl-8 max-md:w-full" placeholder={t('library.searchMine')} value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <select className="input w-auto py-1.5" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
            {(Object.keys(sorters) as Sort[]).map((s) => <option key={s} value={s}>{t(`library.sort.${s}`)}</option>)}
          </select>
          <div className="flex rounded-xl bg-panel p-1">
            <button title={t('library.grid')} onClick={() => changeView('grid')} className={`rounded-lg p-1.5 ${view === 'grid' ? 'bg-panel-2 text-text' : 'text-muted'}`}><LayoutGrid size={16} /></button>
            <button title={t('library.list')} onClick={() => changeView('list')} className={`rounded-lg p-1.5 ${view === 'list' ? 'bg-panel-2 text-text' : 'text-muted'}`}><List size={16} /></button>
          </div>
        </div>

        {/* Durum filtreleri */}
        {statusChips && <div className="mb-5 flex flex-wrap gap-1.5">
          {ENTRY_STATUSES.map((s) => (
            <button key={s} onClick={() => setStatus(status === s ? null : s)}
              className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs transition ${status === s ? STATUS_PILL[s] : 'border-line text-muted hover:text-text'}`}>
              <span className={`h-1.5 w-1.5 rounded-full ${STATUS_DOT[s]}`} />
              {type === 'all' ? t(`status.${statusLabelType}.${s}`) + (s === 'in_progress' || s === 'completed' || s === 'planned' ? ' / ' + t(`status.movie.${s}`) : '') : t(`status.${type}.${s}`)}
              <span className="opacity-70">{statusCount(s)}</span>
            </button>
          ))}
        </div>}

        {items === null ? (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-5">
            {Array.from({ length: 8 }).map((_, i) => <div key={i} className="skeleton aspect-[2/3] rounded-xl" />)}
          </div>
        ) : filtered.length === 0 ? (
          <div className="card flex flex-col items-center gap-2 py-14 text-center">
            {items.length === 0 ? (
              <>
                <p className="font-medium">{editable ? t('library.empty') : t('library.emptyOther')}</p>
                {editable && (
                  <>
                    <p className="text-sm text-muted">{t('library.emptyHint')}</p>
                    <button className="btn btn-primary mt-2" onClick={openSearch}><Plus size={16} />{t('library.add')}</button>
                  </>
                )}
              </>
            ) : <p className="text-sm text-muted">{t('library.emptyFilter')}</p>}
          </div>
        ) : view === 'grid' ? (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-x-5 gap-y-6 max-md:grid-cols-3 max-md:gap-x-3 max-md:gap-y-4">
            {filtered.map((item, n) => <div key={item.id} className="anim-rise min-w-0" style={{ ['--i' as string]: n }}><GridCard item={item} onClick={() => open(item)} /></div>)}
          </div>
        ) : (
          <ListTable items={filtered} onOpen={open} />
        )}
      </div>
    </div>
  )
}

function ShelfButton({ active, label, count, isPrivate, onClick }: { active: boolean; label: string; count: number; isPrivate?: boolean; onClick: () => void }) {
  return (
    <button onClick={onClick}
      className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm transition ${active ? 'bg-panel-2 text-text' : 'text-muted hover:bg-panel-2/50 hover:text-text'}`}>
      <span className="bidi flex-1 truncate">{label}</span>
      {isPrivate && <Lock size={11} className="shrink-0" />}
      <span className="text-xs tabular-nums">{count}</span>
    </button>
  )
}

export function GridCard({ item, onClick }: { item: LibraryItem; onClick: () => void }) {
  const { t } = useTranslation()
  const w = item.work
  return (
    <button onClick={onClick} className="group block w-full min-w-0 text-left">
      <div className="relative transition duration-200 group-hover:-translate-y-1">
        <WorkCover work={w} className="shadow-lg shadow-black/40 ring-1 ring-white/5 group-hover:ring-accent/60" />
        <span title={t(statusKey(w, item.status))} className={`absolute left-2 top-2 h-2.5 w-2.5 rounded-full ring-2 ring-black/50 ${STATUS_DOT[item.status]}`} />
        {item.is_favorite && <Heart size={14} className="absolute right-2 top-2 text-rose-400 drop-shadow" fill="currentColor" />}
        {item.rating != null && (
          <span className="absolute bottom-2 right-2 rounded-md bg-black/75 px-1.5 py-0.5 text-xs font-semibold tabular-nums">{item.rating}</span>
        )}
        {w.type === 'game' && (item.platform || item.full_completion) && (
          <span className="absolute bottom-2 left-2 flex gap-1">
            {item.platform && <PlatformBadge code={item.platform} />}
            {item.full_completion && <span className="rounded-md bg-amber-400 px-1.5 py-0.5 text-[10px] font-bold leading-none text-black shadow-sm shadow-black/40">{t('games.full')}</span>}
          </span>
        )}
        {item.status === 'in_progress' && item.progress != null && (w.page_count || w.episode_count) && (
          <div className="absolute inset-x-2 bottom-2 h-1 overflow-hidden rounded-full bg-black/60">
            <div className="h-full bg-accent-2" style={{ width: `${Math.min(100, (item.progress / (w.page_count || w.episode_count || 1)) * 100)}%` }} />
          </div>
        )}
      </div>
      <div className="bidi mt-2 truncate text-sm font-medium">{w.title}</div>
      <div className="bidi truncate text-xs text-muted">{w.creators[0] ?? ''}{w.year ? `${w.creators[0] ? ' · ' : ''}${w.year}` : ''}</div>
    </button>
  )
}

function ListTable({ items, onOpen }: { items: LibraryItem[]; onOpen: (i: LibraryItem) => void }) {
  const { t, i18n } = useTranslation()
  const fmt = (d: string | null) => (d ? new Date(d).toLocaleDateString(i18n.language, { day: 'numeric', month: 'short', year: 'numeric' }) : '–')
  return (
    <div className="overflow-hidden rounded-2xl border border-line">
      <table className="w-full text-sm">
        <thead className="bg-panel text-left text-xs text-muted">
          <tr>
            <th className="px-4 py-2.5 font-medium">{t('library.col.title')}</th>
            <th className="px-3 py-2.5 font-medium">{t('library.col.type')}</th>
            <th className="px-3 py-2.5 font-medium">{t('library.col.status')}</th>
            <th className="px-3 py-2.5 text-right font-medium">{t('library.col.rating')}</th>
            <th className="px-3 py-2.5 text-right font-medium">{t('library.col.progress')}</th>
            <th className="px-4 py-2.5 text-right font-medium">{t('library.col.finished')}</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => {
            const w = item.work
            const total = w.page_count || w.episode_count
            return (
              <tr key={item.id} onClick={() => onOpen(item)} className="cursor-pointer border-t border-line transition hover:bg-panel">
                <td className="px-4 py-2">
                  <div className="flex items-center gap-3">
                    <div className="w-8 shrink-0"><WorkCover work={w} small /></div>
                    <div className="min-w-0">
                      <div className="bidi flex items-center gap-1.5 truncate font-medium">
                        {w.title}{item.is_favorite && <Heart size={12} className="shrink-0 text-rose-400" fill="currentColor" />}
                      </div>
                      <div className="bidi truncate text-xs text-muted">{w.creators.slice(0, 2).join(', ')}{w.year ? ` · ${w.year}` : ''}</div>
                    </div>
                  </div>
                </td>
                <td className="px-3 py-2 text-muted">{t(`type.${w.type}`)}{item.platform ? ` · ${platformLabel(item.platform, t)}` : ''}</td>
                <td className="px-3 py-2">
                  <span className={`whitespace-nowrap rounded-full border px-2 py-0.5 text-xs ${STATUS_PILL[item.status]}`}>{t(statusKey(w, item.status))}</span>
                  {item.times_completed > 1 && <span className="ml-1.5 text-xs text-muted">{t('library.times', { count: item.times_completed })}</span>}
                </td>
                <td className="px-3 py-2 text-right font-semibold tabular-nums">{item.rating ?? '–'}</td>
                <td className="px-3 py-2 text-right tabular-nums text-muted">{item.progress != null ? (w.type === 'game' ? t('lists.hour', { count: item.progress }) : `${item.progress}${total ? ` / ${total}` : ''}`) : '–'}</td>
                <td className="whitespace-nowrap px-4 py-2 text-right text-muted">{fmt(item.finished_at)}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
