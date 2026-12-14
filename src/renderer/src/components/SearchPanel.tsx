import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { BookImage, Loader2, PenLine, ScanBarcode, Search } from 'lucide-react'
import { searchWorks } from '../lib/api'
import { lookupIsbn, searchBooks, searchGames, searchScreen, type ExternalWork } from '../lib/external'
import { normalizeIsbn } from '../lib/isbn'
import type { LibraryEntry, Work, WorkType } from '../lib/types'
import WorkCover from './WorkCover'
import { STATUS_PILL } from './status'
import IsbnScanner from './IsbnScanner'
import CoverScanner from './CoverScanner'
import { platformLabel, statusKey } from '../lib/games'

type Filter = 'all' | WorkType
type Candidate = Work | ExternalWork

const SOURCE_LABEL: Record<string, string> = { tmdb: 'TMDB', wikidata: 'Wikidata', tvmaze: 'TVmaze', googlebooks: 'Google Books', openlibrary: 'Open Library', manual: '' }

interface Section {
  key: 'isbn' | 'catalog' | 'books' | 'screen' | 'games'
  items: Candidate[]
  loading: boolean
  error?: string
}

export default function SearchPanel({ onPick, onManual, myEntries, autoFocus = true, initialQuery = '', className = '', hideManual = false, initialFilter = 'all' }: {
  onPick: (w: Candidate) => void
  onManual: (title: string, type?: WorkType) => void
  myEntries: Map<string, LibraryEntry>
  autoFocus?: boolean
  initialQuery?: string
  className?: string
  hideManual?: boolean
  initialFilter?: Filter
}) {
  const { t, i18n } = useTranslation()
  const [q, setQ] = useState(initialQuery)
  const [filter, setFilter] = useState<Filter>(initialFilter)
  const [sections, setSections] = useState<Section[]>([])
  const [active, setActive] = useState(0)
  const [scanning, setScanning] = useState(false)
  const [coverScan, setCoverScan] = useState(false)
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const query = q.trim()
    if (query.length < 2) { setSections([]); return }
    const ctrl = new AbortController()
    const isbn = normalizeIsbn(query)
    const wantBooks = filter === 'all' || filter === 'book'
    const wantScreen = (filter === 'all' || filter === 'movie' || filter === 'series') && !isbn
    const wantGames = filter === 'all' || filter === 'game'

    const initial: Section[] = isbn
      ? [{ key: 'catalog', items: [], loading: true }, { key: 'isbn', items: [], loading: true }]
      : [
          { key: 'catalog', items: [], loading: true },
          ...(wantBooks ? [{ key: 'books' as const, items: [], loading: true }] : []),
          ...(wantScreen ? [{ key: 'screen' as const, items: [], loading: true }] : []),
          ...(wantGames ? [{ key: 'games' as const, items: [], loading: true }] : [])
        ]

    const timer = setTimeout(() => {
      setSections(initial)
      setActive(0)
      const update = (key: Section['key'], patch: Partial<Section>) => {
        if (!ctrl.signal.aborted) setSections((cur) => cur.map((s) => (s.key === key ? { ...s, ...patch, loading: false } : s)))
      }
      searchWorks(isbn ?? query, filter === 'all' ? undefined : filter)
        .then((items) => update('catalog', { items }))
        .catch(() => update('catalog', { items: [] }))
      if (isbn) {
        lookupIsbn(isbn, ctrl.signal).then((items) => update('isbn', { items })).catch(() => update('isbn', { error: 'ISBN' }))
      } else {
        if (wantBooks) {
          searchBooks(query, ctrl.signal, i18n.language).then((items) => update('books', { items })).catch(() => update('books', { error: 'Google Books / Wikidata / Open Library' }))
        }
        if (wantScreen) {
          searchScreen(query, i18n.language, ctrl.signal)
            .then((items) => update('screen', { items: filter === 'all' ? items : items.filter((w) => w.type === filter) }))
            .catch(() => update('screen', { error: 'TMDB / Wikidata / TVmaze' }))
        }
        if (wantGames) {
          searchGames(query, i18n.language, ctrl.signal).then((items) => update('games', { items })).catch(() => update('games', { error: 'Wikidata' }))
        }
      }
    }, 350)
    return () => { clearTimeout(timer); ctrl.abort() }
  }, [q, filter, i18n.language])

  // Katalogda zaten olan dış sonuçları gizle (kopya görünmesin)
  const visible = useMemo(() => {
    const catalog = (sections.find((s) => s.key === 'catalog')?.items ?? []) as Work[]
    const ids = new Set(catalog.map((w) => `${w.source}:${w.external_id}`))
    const isbns = new Set(catalog.map((w) => w.isbn13).filter(Boolean))
    return sections.map((s) =>
      s.key === 'catalog' ? s : { ...s, items: s.items.filter((w) => !ids.has(`${w.source}:${w.external_id}`) && !(w.isbn13 && isbns.has(w.isbn13))) }
    )
  }, [sections])
  const flat = useMemo(() => visible.flatMap((s) => s.items), [visible])
  const loading = visible.some((s) => s.loading)

  useEffect(() => {
    listRef.current?.querySelector(`[data-idx="${active}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [active])

  function onKey(e: KeyboardEvent) {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, flat.length - 1)) }
    if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)) }
    if (e.key === 'Enter' && flat[active]) { e.preventDefault(); onPick(flat[active]) }
  }

  const filters: Filter[] = ['all', 'book', 'movie', 'series', 'game']
  let idx = -1

  return (
    <div className={`flex min-h-0 flex-1 flex-col ${className}`}>
      <div className="flex items-center gap-3 border-b border-line px-4">
        {loading ? <Loader2 size={18} className="animate-spin text-muted" /> : <Search size={18} className="text-muted" />}
        <input
          autoFocus={autoFocus}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={onKey}
          placeholder={t('search.placeholder')}
          className="bidi h-14 flex-1 bg-transparent text-base outline-none placeholder:text-muted/70"
        />
        <button type="button" onClick={() => setScanning(true)} title={t('scanner.open')}
          className="flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs text-muted transition hover:bg-panel-2 hover:text-text">
          <ScanBarcode size={18} /><span className="hidden sm:inline">{t('scanner.short')}</span>
        </button>
        <button type="button" onClick={() => setCoverScan(true)} title={t('coverScan.open')} data-testid="cover-scan"
          className="flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs text-muted transition hover:bg-panel-2 hover:text-text">
          <BookImage size={18} /><span className="hidden sm:inline">{t('coverScan.short')}</span>
        </button>
        {coverScan && <CoverScanner onClose={() => setCoverScan(false)} onSearch={(text) => { setCoverScan(false); setFilter('book'); setQ(text) }} />}
        {scanning && <IsbnScanner onClose={() => setScanning(false)} onDetected={(isbn) => { setScanning(false); setFilter('all'); setQ(isbn) }} />}
      </div>
      <div className="flex gap-1.5 border-b border-line px-4 py-2">
        {filters.map((f) => (
          <button key={f} onClick={() => setFilter(f)}
            className={`rounded-full px-3 py-1 text-xs transition ${filter === f ? 'bg-accent text-white' : 'bg-panel-2 text-muted hover:text-text'}`}>
            {f === 'all' ? t('library.all') : t(`type.${f}`)}
          </button>
        ))}
      </div>

      <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto p-2">
        {q.trim().length === 0 && (
          <div className="grid h-full min-h-32 place-items-center p-6 text-center" data-testid="search-empty">
            <div className="max-w-sm">
              <Search size={28} className="mx-auto mb-3 text-muted/50" />
              <p className="text-sm font-medium">{t('search.emptyTitle')}</p>
              <p className="mt-1 text-xs text-muted">{t('search.emptyBody')}</p>
            </div>
          </div>
        )}
        {q.trim().length > 0 && q.trim().length < 2 && <p className="p-4 text-sm text-muted">{t('search.minChars')}</p>}
        {visible.map((s) => {
          if (!s.loading && !s.error && s.items.length === 0 && s.key !== 'catalog') return null
          if (s.key === 'catalog' && !s.loading && s.items.length === 0) return null
          return (
            <div key={s.key} className="mb-2">
              <div className="flex items-center gap-2 px-2 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-muted">
                {t(`search.${s.key}`)}
                {s.loading && <Loader2 size={11} className="animate-spin" />}
              </div>
              {s.error && <p className="px-2 py-1 text-xs text-amber-300">{t('search.error', { source: s.error })}</p>}
              {s.items.map((w) => {
                idx++
                const i = idx
                const entry = 'id' in w ? myEntries.get(w.id) : undefined
                return (
                  <button
                    key={'id' in w ? w.id : `${w.source}:${w.external_id}`}
                    data-idx={i}
                    onMouseMove={() => setActive(i)}
                    onClick={() => onPick(w)}
                    className={`flex w-full items-center gap-3 rounded-xl p-2 text-left transition ${active === i ? 'bg-panel-2' : ''}`}
                  >
                    <div className="w-10 shrink-0"><WorkCover work={w} small /></div>
                    <div className="min-w-0 flex-1">
                      <div className="bidi truncate text-sm font-medium">{w.title}</div>
                      <div className="truncate text-xs text-muted">
                        {[w.original_title && w.original_title !== w.title ? w.original_title : null, w.creators.slice(0, 2).join(', '), w.publisher, w.year,
                          w.type === 'game' && w.platforms?.length ? w.platforms.slice(0, 4).map((p) => platformLabel(p, t)).join(' / ') + (w.platforms.length > 4 ? ' +' + (w.platforms.length - 4) : '') : null]
                          .filter(Boolean).join(' · ')}
                      </div>
                    </div>
                    {entry && (
                      <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] ${STATUS_PILL[entry.status]}`}>
                        {t(statusKey(w, entry.status))}
                      </span>
                    )}
                    <span className="shrink-0 rounded-md bg-panel-2 px-1.5 py-0.5 text-[10px] text-muted">{t(`type.${w.type}`)}</span>
                    {!('id' in w) && <span className="hidden w-20 shrink-0 text-right text-[10px] text-muted/70 sm:block">{SOURCE_LABEL[w.source]}</span>}
                  </button>
                )
              })}
            </div>
          )
        })}
        {!loading && q.trim().length >= 2 && flat.length === 0 && <p className="p-4 text-sm text-muted">{t('search.noResults')}</p>}
      </div>

      <div className="flex items-center justify-between border-t border-line px-4 py-2.5 text-xs text-muted">
        <span>{t('search.hint')}</span>
        {!hideManual && (
          <button onClick={() => onManual(q.trim(), filter === 'all' ? undefined : filter)} className="flex items-center gap-1.5 text-accent hover:underline">
            <PenLine size={13} />{t('search.notFound')} {t('search.manual')}
          </button>
        )}
      </div>
    </div>
  )
}
