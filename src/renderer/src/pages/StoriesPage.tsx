import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { BookOpenText, Feather, Loader2 } from 'lucide-react'
import WritingCard from '../components/writing/WritingCard'
import WritingCover from '../components/writing/WritingCover'
import { GENRES, listWritings, type Genre, type Writing, type WritingKind } from '../lib/writing'

type Tab = 'latest' | 'popular' | 'following'
const PAGE = 20

/** Rafta yazarlarının hikâye ve kitapları */
export default function StoriesPage() {
  const { t } = useTranslation()
  const [tab, setTab] = useState<Tab>('latest')
  const [kind, setKind] = useState<WritingKind | null>(null)
  const [genre, setGenre] = useState<Genre | null>(null)
  const [items, setItems] = useState<Writing[] | null>(null)
  const [more, setMore] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [reading, setReading] = useState<Writing[]>([])

  useEffect(() => { listWritings('reading', { limit: 8 }).then(setReading).catch(() => {}) }, [])

  useEffect(() => {
    let alive = true
    setItems(null)
    listWritings(tab, { kind, genre, limit: PAGE }).then((r) => { if (alive) { setItems(r); setMore(r.length === PAGE) } }).catch(() => alive && setItems([]))
    return () => { alive = false }
  }, [tab, kind, genre])

  async function loadMore() {
    if (!items) return
    setLoadingMore(true)
    try {
      const r = await listWritings(tab, { kind, genre, limit: PAGE, offset: items.length })
      setItems([...items, ...r]); setMore(r.length === PAGE)
    } finally { setLoadingMore(false) }
  }

  const pill = (active: boolean) => `rounded-full px-3.5 py-1.5 text-sm transition ${active ? 'bg-accent text-white shadow' : 'text-muted hover:bg-panel-2 hover:text-text'}`

  return (
    <div className="mx-auto max-w-6xl p-8">
      <header className="mb-8 flex flex-wrap items-end gap-4">
        <div className="flex-1">
          <h1 className="flex items-center gap-3 text-4xl tracking-tight"><BookOpenText className="text-accent" size={32} />{t('writing.storiesTitle')}</h1>
          <p className="mt-2 max-w-xl text-muted">{t('writing.storiesSubtitle')}</p>
        </div>
        <Link to="/write" className="btn btn-primary"><Feather size={16} />{t('writing.startWriting')}</Link>
      </header>

      {reading.length > 0 && (
        <section className="mb-10">
          <h2 className="mb-4 text-xl">{t('writing.continueReading')}</h2>
          <div className="flex gap-5 overflow-x-auto pb-2">
            {reading.map((w) => (
              <Link key={w.id} to={w.my_chapter && w.kind === 'book' ? `/read/${w.id}/${w.my_chapter}` : `/read/${w.id}`}
                className="group w-32 shrink-0">
                <WritingCover writing={w} className="transition group-hover:-translate-y-1" />
                <div className="mt-2 line-clamp-2 text-sm font-medium leading-snug group-hover:text-accent">{w.title}</div>
                <div className="truncate text-xs text-muted">{w.author.display_name || w.author.username}</div>
              </Link>
            ))}
          </div>
        </section>
      )}

      <div className="mb-6 flex flex-wrap items-center gap-3">
        <div className="flex gap-1 rounded-full border border-line/60 bg-panel/70 p-1">
          {(['latest', 'popular', 'following'] as const).map((x) => (
            <button key={x} onClick={() => setTab(x)} className={pill(tab === x)}>{t(`writing.tabs.${x}`)}</button>
          ))}
        </div>
        <div className="flex gap-1 rounded-full border border-line/60 bg-panel/70 p-1">
          {([null, 'story', 'book'] as const).map((k) => (
            <button key={k ?? 'all'} onClick={() => setKind(k)} className={pill(kind === k)}>{k ? t(`writing.kindsPlural.${k}`) : t('writing.all')}</button>
          ))}
        </div>
        <select className="input w-auto rounded-full py-2" value={genre ?? ''} onChange={(e) => setGenre((e.target.value || null) as Genre | null)}>
          <option value="">{t('writing.allGenres')}</option>
          {GENRES.map((g) => <option key={g} value={g}>{t(`writing.genres.${g}`)}</option>)}
        </select>
      </div>

      {items === null ? (
        <div className="grid gap-5 lg:grid-cols-2">{Array.from({ length: 4 }, (_, i) => <div key={i} className="h-44 animate-pulse rounded-[1.25rem] bg-panel" />)}</div>
      ) : items.length === 0 ? (
        <div className="card flex flex-col items-center gap-3 py-14 text-center">
          <Feather size={30} className="text-accent" />
          <p className="font-display text-xl">{tab === 'following' ? t('writing.emptyFollowing') : t('writing.emptyAll')}</p>
          <p className="max-w-md text-sm text-muted">{t('writing.emptyHint')}</p>
          <Link to="/write" className="btn btn-primary mt-2"><Feather size={15} />{t('writing.startWriting')}</Link>
        </div>
      ) : (
        <>
          <div className="grid gap-5 lg:grid-cols-2">{items.map((w) => <WritingCard key={w.id} w={w} />)}</div>
          {more && (
            <div className="mt-6 flex justify-center">
              <button className="btn btn-ghost" disabled={loadingMore} onClick={loadMore}>
                {loadingMore && <Loader2 size={15} className="animate-spin" />}{t('writing.loadMore')}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  )
}
