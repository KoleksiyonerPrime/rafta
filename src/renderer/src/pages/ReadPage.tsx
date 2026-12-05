import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  ArrowLeft, Bell, BellOff, BookOpen, BookPlus, Check, ChevronLeft, ChevronRight, Eye, Flag, Heart, Loader2, MessageSquare, Minus, PenLine, Plus, ShieldAlert, Type
} from 'lucide-react'
import Avatar from '../components/Avatar'
import Prose from '../components/writing/Prose'
import WritingCover from '../components/writing/WritingCover'
import LicenseBadge from '../components/writing/LicenseBadge'
import WritingComments from '../components/writing/WritingComments'
import ReportModal from '../components/safety/ReportModal'
import { ReadAlong } from '../components/music/ChapterMusic'
import { useLibraryActions } from '../components/LibraryActions'
import { useAuth } from '../lib/auth'
import { getWork } from '../lib/library'
import { timeAgo } from '../lib/time'
import {
  chapterLabel, copyAllowed, getChapter, getWriting, markChapterRead, readerPrefs, readingMinutes, saveReaderPrefs, setFollowing, setLiked, setShowMature, showMature,
  type Chapter, type ReaderPrefs, type WritingDetail
} from '../lib/writing'

/** /read/:id → kitap sayfası ya da hikâye; /read/:id/:chapterId → bölüm okuyucu */
export default function ReadPage() {
  const { id = '', chapterId } = useParams()
  const { t } = useTranslation()
  const [w, setW] = useState<WritingDetail | null | undefined>(undefined)
  const [gateOpen, setGateOpen] = useState(false)

  useEffect(() => {
    setW(undefined)
    getWriting(id).then((d) => setW(d)).catch(() => setW(null))
  }, [id])

  if (w === undefined) return <div className="grid h-full place-items-center"><Loader2 className="animate-spin text-muted" /></div>
  if (w === null) {
    return (
      <div className="mx-auto max-w-xl p-8 text-center">
        <p className="font-display text-2xl">{t('writing.notFound')}</p>
        <Link to="/stories" className="btn btn-ghost mt-4">{t('writing.storiesTitle')}</Link>
      </div>
    )
  }
  if (w.mature && !gateOpen && !showMature()) return <MatureGate onOk={() => setGateOpen(true)} />

  const update = (p: Partial<WritingDetail>) => setW((cur) => cur && { ...cur, ...p })
  if (w.kind === 'story') return w.chapter_list[0] ? <Reader w={w} chapterId={w.chapter_list[0].id} update={update} /> : null
  if (chapterId) return <Reader key={chapterId} w={w} chapterId={chapterId} update={update} />
  return <BookOverview w={w} update={update} />
}

function MatureGate({ onOk }: { onOk: () => void }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [remember, setRemember] = useState(false)
  return (
    <div className="grid h-full place-items-center p-8">
      <div className="card max-w-md text-center">
        <ShieldAlert size={34} className="mx-auto mb-3 text-red-400" />
        <h1 className="text-2xl">{t('writing.gateTitle')}</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted">{t('writing.gateText')}</p>
        <label className="mt-4 flex items-center justify-center gap-2 text-xs text-muted">
          <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />{t('writing.gateRemember')}
        </label>
        <div className="mt-5 flex justify-center gap-2">
          <button className="btn btn-ghost" onClick={() => navigate(-1)}>{t('writing.gateBack')}</button>
          <button className="btn btn-primary" onClick={() => { if (remember) setShowMature(true); onOk() }}>{t('writing.gateOk')}</button>
        </div>
      </div>
    </div>
  )
}

/** Beğen / takip et düğmeleri (iyimser güncelleme) */
function useReaderActions(w: WritingDetail, update: (p: Partial<WritingDetail>) => void) {
  const { profile } = useAuth()
  const mine = profile?.id === w.author.id
  const toggleLike = () => {
    const on = !w.liked
    update({ liked: on, likes: w.likes + (on ? 1 : -1) })
    setLiked(w.id, on).catch(() => update({ liked: !on, likes: w.likes }))
  }
  const toggleFollow = () => {
    const on = !w.following
    update({ following: on })
    setFollowing(w.id, on).catch(() => update({ following: !on }))
  }
  return { mine, toggleLike, toggleFollow }
}

function LibraryButton({ w }: { w: WritingDetail }) {
  const { t } = useTranslation()
  const { openWork, myEntries } = useLibraryActions()
  const [busy, setBusy] = useState(false)
  if (!w.work_id) return null
  const entry = myEntries.get(w.work_id)
  return (
    <button className="btn btn-ghost" disabled={busy}
      onClick={async () => { setBusy(true); try { openWork(await getWork(w.work_id!)) } finally { setBusy(false) } }}>
      {busy ? <Loader2 size={15} className="animate-spin" /> : entry ? <Check size={15} className="text-accent-2" /> : <BookPlus size={15} />}
      {entry ? t(`status.book.${entry.status}`) : t('writing.addToLibrary')}
    </button>
  )
}

function BookOverview({ w, update }: { w: WritingDetail; update: (p: Partial<WritingDetail>) => void }) {
  const { t, i18n } = useTranslation()
  const { mine, toggleLike, toggleFollow } = useReaderActions(w, update)
  const first = w.chapter_list[0]
  const resume = w.my_chapter && w.chapter_list.find((c) => c.id === w.my_chapter)
  const resumeIndex = resume ? w.chapter_list.indexOf(resume) : -1
  const [reporting, setReporting] = useState(false)

  return (
    <div className="relative">
      {/* Kapaktan bulanık arka ışık */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[420px] overflow-hidden opacity-40">
        <div className="absolute inset-0 scale-125 blur-3xl"><WritingCover writing={w} className="!aspect-auto h-full !rounded-none" /></div>
        <div className="absolute inset-0 bg-gradient-to-b from-transparent to-bg" />
      </div>
      <div className="relative mx-auto max-w-5xl p-8">
        <Link to="/stories" className="mb-8 flex w-fit items-center gap-1.5 text-sm text-muted hover:text-text"><ArrowLeft size={16} />{t('writing.storiesTitle')}</Link>
        <div className="flex flex-col gap-10 md:flex-row">
          <div className="w-52 shrink-0"><WritingCover writing={w} size="lg" /></div>
          <div className="min-w-0 flex-1">
            <div className="mb-2 flex flex-wrap items-center gap-2 text-xs uppercase tracking-[0.18em] text-accent-2">
              <span>{t('writing.kinds.book')}</span>
              {w.genre && <><span>·</span><span>{t(`writing.genres.${w.genre}`)}</span></>}
              <span>·</span><span>{w.completed ? t('writing.completed') : t('writing.ongoing')}</span>
              {w.mature && <span className="rounded-full bg-red-600 px-1.5 text-[10px] font-bold tracking-normal text-white">18+</span>}
            </div>
            <h1 className="text-5xl leading-[1.05] tracking-tight">{w.title}</h1>
            <Link to={`/u/${w.author.username}`} className="mt-4 flex w-fit items-center gap-2.5 text-sm hover:text-accent">
              <Avatar profile={w.author} size="sm" /><span className="font-medium">{w.author.display_name || w.author.username}</span>
            </Link>
            <div className="mt-5 flex flex-wrap gap-5 text-sm text-muted">
              <Stat icon={<Heart size={15} />} value={w.likes} label={t('writing.likes')} />
              <Stat icon={<Eye size={15} />} value={w.reads} label={t('writing.readers')} />
              <Stat icon={<BookOpen size={15} />} value={w.chapters} label={t('writing.chaptersLower')} />
              <span>{t('writing.minutes', { count: readingMinutes(w.words) })}</span>
              {w.last_chapter_at && <span>{t('writing.updatedAgo', { when: timeAgo(w.last_chapter_at, i18n.language) })}</span>}
            </div>
            <div className="mt-6 flex flex-wrap gap-2">
              {first && (
                <Link to={`/read/${w.id}/${resume ? resume.id : first.id}`} className="btn btn-primary">
                  <BookOpen size={16} />{resume ? t('writing.continueChapter', { n: resumeIndex + 1 }) : t('writing.startReading')}
                </Link>
              )}
              {!mine && (
                <button className={`btn btn-ghost ${w.liked ? 'text-rose-300' : ''}`} onClick={toggleLike}>
                  <Heart size={15} className={w.liked ? 'fill-rose-400 text-rose-400' : ''} />{w.liked ? t('writing.liked') : t('writing.like')}
                </button>
              )}
              {!mine && (
                <button className="btn btn-ghost" onClick={toggleFollow} title={t('writing.followHint')}>
                  {w.following ? <BellOff size={15} /> : <Bell size={15} />}{w.following ? t('writing.unfollow') : t('writing.follow')}
                </button>
              )}
              {!mine && <LibraryButton w={w} />}
              {mine && <Link to={`/write/${w.id}`} className="btn btn-ghost"><PenLine size={15} />{t('writing.edit')}</Link>}
              {!mine && <button className="btn btn-ghost px-3 text-muted" onClick={() => setReporting(true)} title={t('safety.reportWriting')}><Flag size={15} /></button>}
            </div>
            {w.tags.length > 0 && <div className="mt-5 flex flex-wrap gap-1.5">{w.tags.map((tag) => <span key={tag} className="chip">#{tag}</span>)}</div>}
          </div>
        </div>

        <div className="mt-12 grid gap-10 md:grid-cols-[minmax(0,1fr)_17rem]">
          <div className="min-w-0">
            {w.summary && <p className="font-reading mb-10 whitespace-pre-line text-lg leading-relaxed">{w.summary}</p>}
            <h2 className="mb-4 text-2xl">{t('writing.contents')}</h2>
            <ol className="card divide-y divide-line/50 p-0">
              {w.chapter_list.map((c, i) => (
                <li key={c.id}>
                  <Link to={`/read/${w.id}/${c.id}`} className="group flex items-center gap-4 px-5 py-3.5 transition hover:bg-panel-2/50">
                    <span className="font-display w-7 text-xl text-muted/70">{i + 1}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium group-hover:text-accent">{chapterLabel(c, i, t)}</span>
                      <span className="text-xs text-muted">{t('writing.minutes', { count: readingMinutes(c.words) })}{c.published_at ? ` · ${timeAgo(c.published_at, i18n.language)}` : ''}</span>
                    </span>
                    {c.comments > 0 && <span className="flex items-center gap-1 text-xs text-muted"><MessageSquare size={12} />{c.comments}</span>}
                    {w.my_chapter === c.id && <span className="rounded-full bg-accent/15 px-2 py-0.5 text-[10px] font-semibold text-accent">{t('writing.youAreHere')}</span>}
                  </Link>
                </li>
              ))}
            </ol>
          </div>
          <aside><div className="card"><h3 className="label mb-3">{t('writing.rights')}</h3><LicenseBadge license={w.license} detailed /></div></aside>
        </div>
      </div>
      {reporting && <ReportModal kind="writing" id={w.id} onClose={() => setReporting(false)} />}
    </div>
  )
}

function Stat({ icon, value, label }: { icon: React.ReactNode; value: number; label: string }) {
  const { i18n } = useTranslation()
  return <span className="flex items-center gap-1.5">{icon}<b className="font-semibold text-text">{value.toLocaleString(i18n.language)}</b>{label}</span>
}

function Reader({ w, chapterId, update }: { w: WritingDetail; chapterId: string; update: (p: Partial<WritingDetail>) => void }) {
  const { t, i18n } = useTranslation()
  const { mine, toggleLike, toggleFollow } = useReaderActions(w, update)
  const [chapter, setChapter] = useState<Chapter | null | undefined>(undefined)
  const [prefs, setPrefs] = useState<ReaderPrefs>(readerPrefs)
  const [showPrefs, setShowPrefs] = useState(false)
  const [progress, setProgress] = useState(0)
  const [reporting, setReporting] = useState(false)
  const index = w.chapter_list.findIndex((c) => c.id === chapterId)
  const prev = index > 0 ? w.chapter_list[index - 1] : null
  const next = index >= 0 && index < w.chapter_list.length - 1 ? w.chapter_list[index + 1] : null
  const isStory = w.kind === 'story'
  const noCopy = !copyAllowed(w.license) && !mine
  const poem = w.genre === 'poetry'

  useEffect(() => {
    getChapter(chapterId).then((c) => {
      setChapter(c)
      if (c && !mine) { markChapterRead(c.id); update({ my_chapter: c.id }) }
    }).catch(() => setChapter(null))
    document.querySelector('main')?.scrollTo({ top: 0 })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chapterId])

  // Okuma ilerleme çubuğu
  useEffect(() => {
    const main = document.querySelector('main')
    if (!main) return
    const on = () => setProgress(Math.min(1, main.scrollTop / Math.max(1, main.scrollHeight - main.clientHeight)))
    main.addEventListener('scroll', on, { passive: true })
    return () => main.removeEventListener('scroll', on)
  }, [])

  const changePrefs = (p: Partial<ReaderPrefs>) => setPrefs((cur) => { const n = { ...cur, ...p }; saveReaderPrefs(n); return n })
  const proseStyle = useMemo(() => ({ fontSize: `${prefs.size}px`, lineHeight: prefs.leading }), [prefs])
  const back = isStory ? '/stories' : `/read/${w.id}`

  return (
    <div className="relative">
      <div className="sticky top-0 z-20 border-b border-line/40 bg-bg/80 backdrop-blur-md">
        <div className="mx-auto flex max-w-4xl items-center gap-3 px-6 py-2.5">
          <Link to={back} className="flex min-w-0 items-center gap-2 text-sm text-muted hover:text-text">
            <ArrowLeft size={16} className="shrink-0" /><span className="truncate">{isStory ? t('writing.storiesTitle') : w.title}</span>
          </Link>
          {!isStory && index >= 0 && <span className="truncate text-sm text-muted/70">· {chapterLabel(w.chapter_list[index], index, t)}</span>}
          <div className="relative ml-auto">
            <button onClick={() => setShowPrefs((s) => !s)} className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs transition ${showPrefs ? 'bg-accent/15 text-accent' : 'text-muted hover:bg-panel-2 hover:text-text'}`}>
              <Type size={14} />{t('writing.readerSettings')}
            </button>
            {showPrefs && (
              <div className="modal-panel absolute right-0 top-10 z-30 w-64 rounded-2xl border border-line/70 bg-panel p-4 text-sm" style={{ boxShadow: 'var(--shadow-lift)' }}>
                <div className="mb-3 flex items-center justify-between">
                  <span className="text-muted">{t('writing.textSize')}</span>
                  <div className="flex items-center gap-2">
                    <button className="grid h-7 w-7 place-items-center rounded-full bg-panel-2 hover:bg-line" onClick={() => changePrefs({ size: Math.max(14, prefs.size - 1) })}><Minus size={13} /></button>
                    <span className="w-6 text-center tabular-nums">{prefs.size}</span>
                    <button className="grid h-7 w-7 place-items-center rounded-full bg-panel-2 hover:bg-line" onClick={() => changePrefs({ size: Math.min(28, prefs.size + 1) })}><Plus size={13} /></button>
                  </div>
                </div>
                <div className="mb-3 flex items-center justify-between">
                  <span className="text-muted">{t('writing.lineSpacing')}</span>
                  <div className="flex gap-1 rounded-full bg-panel-2 p-0.5">
                    {[1.6, 1.8, 2.05].map((l) => (
                      <button key={l} onClick={() => changePrefs({ leading: l })} className={`rounded-full px-2.5 py-0.5 text-xs ${prefs.leading === l ? 'bg-accent text-white' : 'text-muted'}`}>
                        {l === 1.6 ? 'S' : l === 1.8 ? 'M' : 'L'}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-muted">{t('writing.columnWidth')}</span>
                  <div className="flex gap-1 rounded-full bg-panel-2 p-0.5">
                    {(['narrow', 'wide'] as const).map((x) => (
                      <button key={x} onClick={() => changePrefs({ width: x })} className={`rounded-full px-2.5 py-0.5 text-xs ${prefs.width === x ? 'bg-accent text-white' : 'text-muted'}`}>{t(`writing.width.${x}`)}</button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
        <div className="h-0.5 bg-gradient-to-r from-accent to-accent-2 transition-[width] duration-150" style={{ width: `${progress * 100}%` }} />
      </div>

      <article className={`mx-auto px-6 pb-16 pt-14 ${prefs.width === 'narrow' ? 'max-w-[40rem]' : 'max-w-[52rem]'}`}>
        {isStory ? (
          <header className="mb-12 text-center">
            <div className="mb-3 flex flex-wrap items-center justify-center gap-2 text-xs uppercase tracking-[0.2em] text-accent-2">
              <span>{t('writing.kinds.story')}</span>
              {w.genre && <><span>·</span><span>{t(`writing.genres.${w.genre}`)}</span></>}
              {w.mature && <span className="rounded-full bg-red-600 px-1.5 text-[10px] font-bold tracking-normal text-white">18+</span>}
            </div>
            <h1 className="text-5xl leading-[1.08] tracking-tight">{w.title}</h1>
            <Link to={`/u/${w.author.username}`} className="mx-auto mt-5 flex w-fit items-center gap-2 text-sm hover:text-accent">
              <Avatar profile={w.author} size="sm" /><span className="font-medium">{w.author.display_name || w.author.username}</span>
            </Link>
            <div className="mt-3 flex flex-wrap items-center justify-center gap-3 text-xs text-muted">
              <span>{t('writing.minutes', { count: readingMinutes(w.words) })}</span>
              {w.published_at && <span>{timeAgo(w.published_at, i18n.language)}</span>}
              <LicenseBadge license={w.license} />
            </div>
            {mine && <Link to={`/write/${w.id}`} className="btn btn-ghost mt-5 py-1.5 text-xs"><PenLine size={13} />{t('writing.edit')}</Link>}
          </header>
        ) : (
          <header className="mb-12 text-center">
            <div className="text-xs uppercase tracking-[0.25em] text-accent-2">{t('writing.chapterN', { n: index + 1 })}</div>
            {chapter?.title.trim() && <h1 className="mt-3 text-4xl leading-tight tracking-tight">{chapter.title}</h1>}
            <div className="mx-auto mt-5 h-px w-16 bg-gradient-to-r from-transparent via-accent-2 to-transparent" />
          </header>
        )}

        {chapter === undefined ? (
          <div className="flex flex-col gap-3">{Array.from({ length: 8 }, (_, i) => <div key={i} className="h-4 animate-pulse rounded bg-panel" style={{ width: `${70 + ((i * 37) % 30)}%` }} />)}</div>
        ) : chapter === null ? (
          <p className="text-center text-muted">{t('writing.notFound')}</p>
        ) : (
          <div className={noCopy ? 'no-copy' : ''} onCopy={noCopy ? (e) => e.preventDefault() : undefined}
            onCut={noCopy ? (e) => e.preventDefault() : undefined} onContextMenu={noCopy ? (e) => e.preventDefault() : undefined}
            onDragStart={noCopy ? (e) => e.preventDefault() : undefined}>
            <ReadAlong tracks={chapter.music ?? []} />
            <Prose text={chapter.body} poem={poem} style={proseStyle} />
          </div>
        )}

        {chapter && (
          <footer className="mt-16">
            <div className="mb-10 text-center text-2xl tracking-[0.5em] text-accent-2/80">❦</div>
            {noCopy && <p className="mb-8 text-center text-xs text-muted">{t('writing.noCopyNote')}</p>}
            <div className="flex flex-col items-center gap-4">
              {!mine && (
                <button onClick={toggleLike}
                  className={`group flex items-center gap-2 rounded-full border px-6 py-3 text-sm font-medium transition ${w.liked ? 'border-rose-400/50 bg-rose-400/10 text-rose-200' : 'border-line hover:border-rose-400/50 hover:text-rose-200'}`}>
                  <Heart size={18} className={`transition group-active:scale-125 ${w.liked ? 'fill-rose-400 text-rose-400' : ''}`} />
                  {w.liked ? t('writing.likedIt') : t('writing.likeIt')} · {w.likes}
                </button>
              )}
              {!isStory && !mine && !w.following && !w.completed && (
                <button onClick={toggleFollow} className="flex items-center gap-1.5 text-xs text-muted hover:text-accent"><Bell size={13} />{t('writing.followPrompt')}</button>
              )}
              {!mine && w.work_id && <LibraryButton w={w} />}
              {!mine && isStory && (
                <button onClick={() => setReporting(true)} className="flex items-center gap-1.5 text-xs text-muted hover:text-red-300"><Flag size={12} />{t('safety.reportWriting')}</button>
              )}
            </div>
            {!isStory && (
              <div className="mt-10 grid grid-cols-2 gap-3">
                {prev ? (
                  <Link to={`/read/${w.id}/${prev.id}`} className="card group flex items-center gap-3 p-4 transition hover:border-accent/40">
                    <ChevronLeft className="text-muted group-hover:text-accent" />
                    <span className="min-w-0"><span className="block text-xs text-muted">{t('writing.prevChapter')}</span><span className="block truncate font-medium">{chapterLabel(prev, index - 1, t)}</span></span>
                  </Link>
                ) : <span />}
                {next ? (
                  <Link to={`/read/${w.id}/${next.id}`} className="card group flex items-center justify-end gap-3 p-4 text-right transition hover:border-accent/40">
                    <span className="min-w-0"><span className="block text-xs text-muted">{t('writing.nextChapter')}</span><span className="block truncate font-medium">{chapterLabel(next, index + 1, t)}</span></span>
                    <ChevronRight className="text-muted group-hover:text-accent" />
                  </Link>
                ) : (
                  <div className="card flex items-center justify-end p-4 text-right text-sm text-muted">{w.completed ? t('writing.theEnd') : t('writing.toBeContinued')}</div>
                )}
              </div>
            )}
            <div className="mt-14"><WritingComments chapterId={chapter.id} authorId={w.author.id} /></div>
          </footer>
        )}
        {reporting && <ReportModal kind="writing" id={w.id} onClose={() => setReporting(false)} />}
      </article>
    </div>
  )
}
