import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowUpToLine, Check, GripVertical, Minus, Play, Plus } from 'lucide-react'
import WorkCover, { PlatformBadge } from './WorkCover'
import { statusKey } from '../lib/games'
import { GridCard } from './LibraryBrowser'
import { STATUS_PILL } from './status'
import { useLibraryActions } from './LibraryActions'
import { RowReadingButtons } from './reading/ReadingWidgets'
import { checkAchievements } from '../lib/achievements'
import { getLibrary, setQueueOrder, updateEntry } from '../lib/library'
import { groupByYear, itemsForList, type ListDef } from '../lib/lists'
import type { LibraryItem, WorkType } from '../lib/types'

function scroller(el: HTMLElement | null): HTMLElement | null {
  for (let p = el?.parentElement; p; p = p.parentElement) {
    const o = getComputedStyle(p).overflowY
    if ((o === 'auto' || o === 'scroll') && p.scrollHeight > p.clientHeight) return p
  }
  return null
}

const totalOf = (i: LibraryItem) => (i.work.type === 'book' ? i.work.page_count : i.work.type === 'series' ? i.work.episode_count : null)

/** Tek bir durum listesi: Okuyorum, Okudum, Okuyacağım… (kendi sayfam ya da bir profil) */
export default function StatusList({ def, userId, editable, ownerName, mode = 'page', items: given }: {
  def: ListDef
  /** profilde dışarıdan verilen kütüphane (yoksa kendisi çeker) */
  items?: LibraryItem[] | null
  userId: string
  editable: boolean
  ownerName: string
  mode?: 'page' | 'profile'
}) {
  const { t } = useTranslation()
  const { myEntries, openSearch } = useLibraryActions()
  const [others, setOthers] = useState<LibraryItem[] | null>(null)
  const [type, setType] = useState<'all' | WorkType>('all')

  // Kendi kütüphanem zaten yüklü ve anlık güncel; başkasınınki bir kez çekilir
  useEffect(() => {
    if (editable || given !== undefined) return
    setOthers(null)
    getLibrary(userId).then(setOthers).catch(() => setOthers([]))
  }, [editable, userId, given])
  useEffect(() => setType('all'), [def.key])

  const all = useMemo(() => (editable ? [...myEntries.values()] : given !== undefined ? given : others), [editable, myEntries, others, given])
  const items = useMemo(() => (all ? itemsForList(all, def, type) : null), [all, def, type])
  const typeCount = (wt: 'all' | WorkType) => (all ? itemsForList(all, def, wt).length : 0)
  const who = editable ? 'mine' : 'other'

  return (
    <div>
      {mode === 'page' && (
        <div className="mb-5">
          <h1 className="text-3xl font-semibold tracking-tight">{t(`lists.${who}.${def.key}`)}</h1>
          <p className="mt-1 text-sm text-muted">{t(`lists.hint.${def.key}`)}</p>
        </div>
      )}

      {def.types.length > 1 && (
        <div className="mb-4 flex w-fit gap-1 rounded-xl bg-panel p-1 max-md:w-full">
          {(['all', ...def.types] as const).map((wt) => (
            <button key={wt} onClick={() => setType(wt)}
              className={`shrink-0 rounded-lg px-3 py-1.5 text-sm transition max-md:flex-1 ${type === wt ? 'bg-panel-2 text-text' : 'text-muted hover:text-text'}`}>
              {wt === 'all' ? t('library.all') : t(`type.${wt}`)} <span className="text-xs text-muted">{typeCount(wt)}</span>
            </button>
          ))}
        </div>
      )}

      {items === null ? (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-5">
          {Array.from({ length: 6 }).map((_, i) => <div key={i} className="skeleton aspect-[2/3] rounded-xl" />)}
        </div>
      ) : items.length === 0 ? (
        <div className="card flex flex-col items-center gap-2 py-14 text-center">
          <p className="font-medium">{editable ? t(`lists.empty.${def.key}`) : t('lists.emptyOther')}</p>
          {editable && <button className="btn btn-primary mt-2" onClick={openSearch}><Plus size={16} />{t('library.add')}</button>}
        </div>
      ) : def.status === 'in_progress' ? (
        <div className="flex flex-col gap-2.5">
          {items.map((i) => <ProgressRow key={i.id} item={i} editable={editable} ownerName={ownerName} />)}
        </div>
      ) : def.status === 'completed' ? (
        <YearGroups items={items} group={def.group} editable={editable} ownerName={ownerName} />
      ) : def.status === 'planned' ? (
        <QueueList items={items} editable={editable} ownerName={ownerName} canReorder={editable && type === 'all'} />
      ) : (
        <CoverGrid items={items} editable={editable} ownerName={ownerName} />
      )}
    </div>
  )
}

function useOpen(editable: boolean, ownerName: string) {
  const { openWork, viewEntry } = useLibraryActions()
  return useCallback((i: LibraryItem) => (editable ? openWork(i.work) : viewEntry(i, ownerName, [])), [editable, ownerName, openWork, viewEntry])
}

function CoverGrid({ items, editable, ownerName }: { items: LibraryItem[]; editable: boolean; ownerName: string }) {
  const open = useOpen(editable, ownerName)
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-x-5 gap-y-6 max-md:grid-cols-3 max-md:gap-x-3 max-md:gap-y-4">
      {items.map((i, n) => <div key={i.id} className="anim-rise min-w-0" style={{ ['--i' as string]: n }}><GridCard item={i} onClick={() => open(i)} /></div>)}
    </div>
  )
}

function YearGroups({ items, group, editable, ownerName }: { items: LibraryItem[]; group: ListDef['group']; editable: boolean; ownerName: string }) {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col gap-8">
      {groupByYear(items).map((g) => (
        <section key={g.year ?? 'none'}>
          <div className="mb-3 flex items-baseline gap-3 border-b border-line/60 pb-2">
            <h2 className="font-display text-2xl font-semibold tabular-nums">{g.year ?? t('lists.undated')}</h2>
            <span className="text-sm text-muted">{t(`lists.yearCount.${group}`, { count: g.items.length })}</span>
          </div>
          <CoverGrid items={g.items} editable={editable} ownerName={ownerName} />
        </section>
      ))}
    </div>
  )
}

/** Okuyorum / İzliyorum satırı: ilerleme çubuğu, hızlı +/-, Bitirdim */
function ProgressRow({ item, editable, ownerName }: { item: LibraryItem; editable: boolean; ownerName: string }) {
  const { t } = useTranslation()
  const { finishWork } = useLibraryActions()
  const open = useOpen(editable, ownerName)
  const w = item.work
  const total = totalOf(item)
  const unit = w.type === 'book' ? 'page' : w.type === 'series' ? 'episode' : w.type === 'game' ? 'hour' : null
  const step = w.type === 'book' ? 10 : 1
  const [value, setValue] = useState(item.progress ?? 0)
  const [failed, setFailed] = useState(false)
  const dirty = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)

  useEffect(() => { if (!dirty.current) setValue(item.progress ?? 0) }, [item.progress])
  useEffect(() => () => clearTimeout(timer.current), [])

  function change(v: number) {
    const next = Math.max(0, Math.min(total ?? 100000, Math.round(v)))
    setValue(next)
    setFailed(false)
    dirty.current = true
    clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      updateEntry(item.id, { progress: next })
        .then(() => checkAchievements())
        .catch(() => { setFailed(true); setValue(item.progress ?? 0) })
        .finally(() => { dirty.current = false })
    }, 700)
  }

  const pct = total ? Math.min(100, (value / total) * 100) : null
  const done = !!total && value >= total

  return (
    <div className="card flex items-center gap-3 p-3 max-md:flex-wrap">
      <button onClick={() => open(item)} className="w-12 shrink-0"><WorkCover work={w} small /></button>
      <div className="min-w-0 flex-1">
        <button onClick={() => open(item)} className="bidi block max-w-full truncate text-left font-medium hover:underline">{w.title}</button>
        <div className="bidi truncate text-xs text-muted">
          {w.type !== 'book' && <span className={`mr-1.5 rounded-full border px-1.5 py-px text-[10px] ${STATUS_PILL.in_progress}`}>{t(`type.${w.type}`)}</span>}
          {item.platform && <PlatformBadge code={item.platform} className="mr-1.5 align-[1px]" />}
          {w.creators[0] ?? ''}{w.year ? `${w.creators[0] ? ' · ' : ''}${w.year}` : ''}
        </div>
        {unit && (
          <div className="mt-2 flex items-center gap-2">
            {/* Oyunlarda toplam yok: çubuk yerine yalnızca saat */}
            {unit !== 'hour' && (
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-panel-2">
                {pct !== null && <div className="h-full rounded-full bg-accent-2 transition-[width]" style={{ width: `${pct}%` }} />}
              </div>
            )}
            <span className={`shrink-0 text-xs tabular-nums ${failed ? 'text-red-300' : 'text-muted'}`} title={failed ? t('lists.saveFailed') : undefined}>
              {t(`lists.${unit}`, { count: value })}{total ? ` / ${total}` : ''}{pct !== null ? ` · %${Math.round(pct)}` : ''}
            </span>
          </div>
        )}
      </div>
      {editable && (
        <div className="flex shrink-0 items-center gap-1.5 max-md:w-full max-md:flex-wrap max-md:justify-end">
          {unit && (
            <div className="flex items-center rounded-full border border-line bg-panel-2/60">
              <button onClick={() => change(value - step)} disabled={value <= 0} title={t(`lists.minus.${unit}`, { count: step })}
                className="grid h-8 w-8 place-items-center rounded-full text-muted hover:text-text disabled:opacity-30"><Minus size={14} /></button>
              <input type="number" inputMode="numeric" min={0} max={total ?? undefined} value={value}
                onChange={(e) => change(Number(e.target.value) || 0)}
                aria-label={t(`lists.${unit}`, { count: value })}
                className="w-14 bg-transparent text-center text-sm tabular-nums outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none" />
              <button onClick={() => change(value + step)} disabled={done} title={t(`lists.plus.${unit}`, { count: step })}
                className="grid h-8 w-8 place-items-center rounded-full text-muted hover:text-text disabled:opacity-30"><Plus size={14} /></button>
            </div>
          )}
          <RowReadingButtons work={w} />
          <button onClick={() => finishWork(w)} className={`btn ${done || !unit ? 'btn-primary' : 'btn-ghost'} py-1.5 text-sm`}>
            <Check size={15} />{w.type === 'book' ? t('lists.finishBook') : w.type === 'game' ? t(statusKey(w, 'completed')) : t('lists.finishWatch')}
          </button>
        </div>
      )}
    </div>
  )
}

/** Okuyacağım / İzleyeceğim: numaralı, tutamaçtan sürükleyerek sıralanır (telefonda da çalışır) */
function QueueList({ items, editable, ownerName, canReorder }: { items: LibraryItem[]; editable: boolean; ownerName: string; canReorder: boolean }) {
  const { t } = useTranslation()
  const { finishWork } = useLibraryActions()
  const open = useOpen(editable, ownerName)
  const [order, setOrder] = useState(items)
  const [dragId, setDragId] = useState<string | null>(null)
  const rows = useRef(new Map<string, HTMLDivElement>())
  const orderRef = useRef(order)
  orderRef.current = order

  // Sürüklerken dışarıdan gelen yenileme sırayı bozmasın; bırakınca kaydedilen sıra kalır
  const dragging = useRef(false)
  dragging.current = !!dragId
  useEffect(() => { if (!dragging.current) setOrder(items) }, [items])

  function save(next: LibraryItem[]) {
    const before = items
    setOrder(next)
    setQueueOrder(next.map((i) => i.id)).catch(() => setOrder(before))
  }

  function startDrag(e: React.PointerEvent, id: string) {
    if (!canReorder) return
    e.preventDefault()
    const initial = orderRef.current.map((i) => i.id).join()
    setDragId(id)
    const move = (ev: PointerEvent) => {
      const cur = orderRef.current
      const others = cur.filter((i) => i.id !== id)
      let target = 0
      for (const o of others) {
        const r = rows.current.get(o.id)?.getBoundingClientRect()
        if (r && ev.clientY > r.top + r.height / 2) target++
      }
      const from = cur.findIndex((i) => i.id === id)
      if (from === target) return
      const next = [...others]
      next.splice(target, 0, cur[from])
      setOrder(next)
      // Kaydırma alanının kenarındaysa kaydır
      const sc = scroller(rows.current.get(id) ?? null)
      if (sc) {
        const r = sc.getBoundingClientRect()
        if (ev.clientY < r.top + 60) sc.scrollBy(0, -14)
        else if (ev.clientY > r.bottom - 60) sc.scrollBy(0, 14)
      }
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      setDragId(null)
      const now = orderRef.current
      if (now.map((i) => i.id).join() !== initial) save(now)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }

  function toTop(id: string) {
    const cur = orderRef.current
    const it = cur.find((i) => i.id === id)
    if (!it) return
    save([it, ...cur.filter((i) => i.id !== id)])
  }

  async function start(i: LibraryItem) {
    await updateEntry(i.id, { status: 'in_progress' }).then(() => checkAchievements()).catch(() => {})
  }

  return (
    <div>
      {editable && (
        <p className="mb-3 text-xs text-muted">{canReorder ? t('lists.dragHint') : t('lists.dragAllHint')}</p>
      )}
      <div className={`flex flex-col gap-2 ${dragId ? 'select-none' : ''}`}>
        {order.map((i, n) => (
          <div key={i.id} ref={(el) => { if (el) rows.current.set(i.id, el); else rows.current.delete(i.id) }}
            className={`card flex items-center gap-3 p-2.5 pr-3 transition-shadow ${dragId === i.id ? 'relative z-10 shadow-2xl shadow-black/50 ring-2 ring-accent' : ''}`}>
            {canReorder && (
              <span onPointerDown={(e) => startDrag(e, i.id)} title={t('lists.dragHint')}
                className="grid h-9 w-6 shrink-0 cursor-grab touch-none place-items-center text-muted hover:text-text active:cursor-grabbing">
                <GripVertical size={16} />
              </span>
            )}
            <span className="w-6 shrink-0 text-center font-display text-lg font-semibold tabular-nums text-muted">{n + 1}</span>
            <button onClick={() => open(i)} className="w-10 shrink-0"><WorkCover work={i.work} small /></button>
            <div className="min-w-0 flex-1">
              <button onClick={() => open(i)} className="bidi block max-w-full truncate text-left text-sm font-medium hover:underline">{i.work.title}</button>
              <div className="bidi truncate text-xs text-muted">
                {i.work.type !== 'book' && <>{t(`type.${i.work.type}`)} · </>}
                {i.platform && <PlatformBadge code={i.platform} className="mr-1.5 align-[1px]" />}
                {i.work.creators[0] ?? ''}{i.work.year ? `${i.work.creators[0] ? ' · ' : ''}${i.work.year}` : ''}
                {totalOf(i) ? ` · ${t(i.work.type === 'book' ? 'lists.pages' : 'lists.episodes', { count: totalOf(i)! })}` : ''}
              </div>
            </div>
            {editable && (
              <div className="flex shrink-0 items-center gap-1">
                {canReorder && n > 0 && (
                  <button onClick={() => toTop(i.id)} title={t('lists.toTop')}
                    className="grid h-8 w-8 place-items-center rounded-full text-muted hover:bg-panel-2 hover:text-text max-md:hidden"><ArrowUpToLine size={15} /></button>
                )}
                {i.work.type === 'movie' ? (
                  <button onClick={() => finishWork(i.work)} className="btn btn-ghost py-1.5 text-sm"><Check size={15} /><span className="max-sm:hidden">{t('lists.finishWatch')}</span></button>
                ) : (
                  <button onClick={() => start(i)} className="btn btn-ghost py-1.5 text-sm"><Play size={14} /><span className="max-sm:hidden">{i.work.type === 'book' ? t('lists.startBook') : i.work.type === 'game' ? t('lists.startGame') : t('lists.startWatch')}</span></button>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}
