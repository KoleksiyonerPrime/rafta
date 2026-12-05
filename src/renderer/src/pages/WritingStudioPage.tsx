import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowDown, ArrowLeft, ArrowUp, BookOpen, Eye, FilePlus2, Loader2, Maximize2, Minimize2, PenLine, Rocket, Trash2, Undo2 } from 'lucide-react'
import ChapterEditor, { type ChapterEditorHandle } from '../components/writing/ChapterEditor'
import WritingSettings from '../components/writing/WritingSettings'
import { ChapterMusicEditor } from '../components/music/ChapterMusic'
import { useAuth } from '../lib/auth'
import { errorKey } from '../lib/api'
import { timeAgo } from '../lib/time'
import {
  addChapter, chapterLabel, deleteChapter, deleteWriting, getChapter, getWriting, publishChapter, publishWriting, saveChapter, swapChapters,
  type Chapter, type WritingDetail
} from '../lib/writing'

/** Yazarın eser sayfası: hikâyede metin + ayarlar, kitapta bölüm listesi + ayarlar */
export default function WritingStudioPage() {
  const { id = '', chapterId } = useParams()
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const { profile } = useAuth()
  const [w, setW] = useState<WritingDetail | null | undefined>(undefined)
  const [chapter, setChapter] = useState<Chapter | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [focus, setFocus] = useState(false)
  const [words, setWords] = useState(0)
  const editor = useRef<ChapterEditorHandle>(null)

  const load = useCallback(async () => {
    const d = await getWriting(id).catch(() => null)
    setW(d)
    return d
  }, [id])

  useEffect(() => { load() }, [load])

  // Hikâyede tek bölüm; kitapta adresteki bölüm düzenlenir
  const editingId = w ? (w.kind === 'story' ? w.chapter_list[0]?.id : chapterId) : undefined
  useEffect(() => {
    setChapter(null)
    if (editingId) getChapter(editingId).then(setChapter).catch(() => setChapter(null))
  }, [editingId])

  useEffect(() => {
    if (w && profile && w.author.id !== profile.id) navigate(`/read/${w.id}`, { replace: true })
  }, [w, profile, navigate])

  async function run(fn: () => Promise<void>) {
    setBusy(true); setError(null)
    try { await editor.current?.flush(); await fn(); await load() } catch (e) { setError(t(errorKey(e))) } finally { setBusy(false) }
  }

  if (w === undefined) return <div className="grid h-full place-items-center"><Loader2 className="animate-spin text-muted" /></div>
  if (w === null) return <div className="p-8 text-muted">{t('writing.notFound')}</div>

  const current = w.chapter_list.find((c) => c.id === editingId)
  const currentIndex = current ? w.chapter_list.indexOf(current) : -1
  const poem = w.genre === 'poetry'

  // ---- Bölüm / hikâye düzenleyici ----
  if (editingId) {
    const back = w.kind === 'book' ? `/write/${w.id}` : '/write'
    const isPublished = w.kind === 'story' ? !!w.published_at : !!current?.published_at
    const publish = (on: boolean) => run(() => (w.kind === 'story' ? publishWriting(w.id, on) : publishChapter(editingId, on)))
    // Bölüm müziği hemen kaydedilir
    const setMusic = (music: Chapter['music']) => {
      if (!chapter) return
      const prevMusic = chapter.music
      setChapter({ ...chapter, music })
      saveChapter(chapter.id, { music }).catch((e) => { setChapter((c) => c && { ...c, music: prevMusic }); setError(t(errorKey(e))) })
    }
    const musicCard = chapter && (
      <div className="card"><ChapterMusicEditor tracks={chapter.music ?? []} onChange={setMusic} /></div>
    )
    const editorBody = chapter ? (
      <ChapterEditor key={chapter.id} ref={editor} chapter={chapter} showTitle={w.kind === 'book'} poem={poem} onWords={setWords} />
    ) : <div className="h-96 animate-pulse rounded-2xl bg-panel/60" />

    const bar = (
      <div className="mb-8 flex flex-wrap items-center gap-3">
        <Link to={back} className="flex items-center gap-1.5 rounded-full px-2 py-1 text-sm text-muted hover:text-text"><ArrowLeft size={16} />
          {w.kind === 'book' ? w.title : t('writing.deskTitle')}</Link>
        <span className={`rounded-full px-2.5 py-0.5 text-xs ${isPublished ? 'bg-emerald-400/15 text-emerald-300' : 'bg-accent-2/15 text-accent-2'}`}>
          {isPublished ? t('writing.live') : t('writing.draft')}
        </span>
        <div className="ml-auto flex items-center gap-2">
          <button className="btn btn-ghost px-3 py-1.5 text-xs" onClick={() => setFocus((f) => !f)} title={t('writing.focusHint')}>
            {focus ? <Minimize2 size={14} /> : <Maximize2 size={14} />}{focus ? t('writing.exitFocus') : t('writing.focus')}
          </button>
          {isPublished && (
            <Link className="btn btn-ghost px-3 py-1.5 text-xs" to={w.kind === 'book' ? `/read/${w.id}/${editingId}` : `/read/${w.id}`}><Eye size={14} />{t('writing.viewAsReader')}</Link>
          )}
          {isPublished ? (
            <button className="btn btn-ghost px-3 py-1.5 text-xs" disabled={busy} onClick={() => confirm(t('writing.unpublishConfirm')) && publish(false)}>
              <Undo2 size={14} />{t('writing.unpublish')}
            </button>
          ) : (
            <button className="btn btn-primary px-4 py-1.5 text-xs" disabled={busy || words === 0} onClick={() => publish(true)}>
              {busy ? <Loader2 size={14} className="animate-spin" /> : <Rocket size={14} />}
              {w.kind === 'story' ? t('writing.publishStory') : t('writing.publishChapter')}
            </button>
          )}
        </div>
      </div>
    )

    const page = (
      <div className={`mx-auto ${w.kind === 'story' ? 'grid max-w-6xl gap-8 lg:grid-cols-[minmax(0,1fr)_20rem]' : 'max-w-3xl'}`}>
        <div className="min-w-0">
          {w.kind === 'story' && <h1 className="mb-6 text-4xl leading-tight tracking-tight">{w.title}</h1>}
          {w.kind === 'book' && current && (
            <div className="mb-2 text-xs uppercase tracking-[0.2em] text-accent-2">{t('writing.chapterN', { n: currentIndex + 1 })}</div>
          )}
          {error && <p className="mb-4 rounded-xl bg-red-500/10 px-4 py-2.5 text-sm text-red-300">{error}</p>}
          {editorBody}
          {w.kind === 'book' && !focus && musicCard && <div className="mt-8">{musicCard}</div>}
        </div>
        {w.kind === 'story' && !focus && (
          <aside className="flex flex-col gap-5">
            {musicCard}
            <WritingSettings writing={w} onChange={(p) => setW((cur) => cur && { ...cur, ...p } as WritingDetail)} />
            <DangerZone onDelete={() => run(async () => { await deleteWriting(w.id); navigate('/write') })} busy={busy} />
          </aside>
        )}
      </div>
    )

    if (focus) {
      return (
        <div className="app-canvas fixed inset-0 z-40 overflow-y-auto px-8 py-8">
          <div className="mx-auto max-w-3xl">{bar}{page}</div>
        </div>
      )
    }
    return <div className="p-8">{<div className={w.kind === 'story' ? 'mx-auto max-w-6xl' : 'mx-auto max-w-3xl'}>{bar}</div>}{page}</div>
  }

  // ---- Kitap: bölüm listesi ----
  const publishedCount = w.chapter_list.filter((c) => c.published_at).length
  return (
    <div className="mx-auto grid max-w-6xl gap-8 p-8 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="min-w-0">
        <Link to="/write" className="mb-6 flex w-fit items-center gap-1.5 text-sm text-muted hover:text-text"><ArrowLeft size={16} />{t('writing.deskTitle')}</Link>
        <div className="mb-2 flex items-center gap-2 text-xs uppercase tracking-[0.2em] text-accent-2"><BookOpen size={14} />{t('writing.kinds.book')}</div>
        <h1 className="text-4xl leading-tight tracking-tight">{w.title}</h1>
        <div className="mt-3 flex flex-wrap items-center gap-3 text-sm text-muted">
          <span className={`rounded-full px-2.5 py-0.5 text-xs ${w.published_at ? 'bg-emerald-400/15 text-emerald-300' : 'bg-accent-2/15 text-accent-2'}`}>
            {w.published_at ? t('writing.live') : t('writing.draft')}
          </span>
          <span>{t('writing.chapterCount', { count: w.chapter_list.length })}</span>
          <span>{t('writing.wordCount', { count: w.chapter_list.reduce((n, c) => n + c.words, 0) })}</span>
          {w.published_at && <Link to={`/read/${w.id}`} className="text-accent hover:underline">{t('writing.viewAsReader')}</Link>}
        </div>
        {!w.published_at && publishedCount === 0 && <p className="mt-4 rounded-xl border border-accent/20 bg-accent/8 px-4 py-3 text-sm text-muted">{t('writing.bookPublishHint')}</p>}
        {error && <p className="mt-4 rounded-xl bg-red-500/10 px-4 py-2.5 text-sm text-red-300">{error}</p>}

        <div className="mt-8 flex items-center justify-between">
          <h2 className="text-xl">{t('writing.chapters')}</h2>
          <button className="btn btn-primary py-2 text-sm" disabled={busy}
            onClick={() => run(async () => { const cid = await addChapter(w.id); navigate(`/write/${w.id}/${cid}`) })}>
            <FilePlus2 size={15} />{t('writing.newChapter')}
          </button>
        </div>
        <ol className="mt-4 flex flex-col gap-2">
          {w.chapter_list.map((c, i) => (
            <li key={c.id} className="card group flex items-center gap-4 px-4 py-3">
              <span className="font-display w-8 text-center text-2xl text-muted/70">{i + 1}</span>
              <Link to={`/write/${w.id}/${c.id}`} className="min-w-0 flex-1">
                <div className="truncate font-medium group-hover:text-accent">{chapterLabel(c, i, t)}</div>
                <div className="mt-0.5 flex flex-wrap gap-3 text-xs text-muted">
                  <span>{t('writing.wordCount', { count: c.words })}</span>
                  <span className={c.published_at ? 'text-emerald-300' : 'text-accent-2'}>
                    {c.published_at ? t('writing.publishedAgo', { when: timeAgo(c.published_at, i18n.language) }) : t('writing.draft')}
                  </span>
                  {c.comments > 0 && <span>{t('writing.commentCount', { count: c.comments })}</span>}
                </div>
              </Link>
              <div className="flex items-center gap-0.5 opacity-60 transition group-hover:opacity-100">
                <IconBtn title={t('writing.moveUp')} disabled={busy || i === 0} onClick={() => run(() => swapChapters(c, w.chapter_list[i - 1]))}><ArrowUp size={15} /></IconBtn>
                <IconBtn title={t('writing.moveDown')} disabled={busy || i === w.chapter_list.length - 1} onClick={() => run(() => swapChapters(c, w.chapter_list[i + 1]))}><ArrowDown size={15} /></IconBtn>
                <IconBtn title={t('writing.edit')} onClick={() => navigate(`/write/${w.id}/${c.id}`)}><PenLine size={15} /></IconBtn>
                <IconBtn title={t('writing.deleteChapter')} disabled={busy || w.chapter_list.length === 1}
                  onClick={() => confirm(t('writing.deleteChapterConfirm')) && run(() => deleteChapter(c.id))}><Trash2 size={15} /></IconBtn>
              </div>
            </li>
          ))}
        </ol>
        {w.published_at ? (
          <button className="btn btn-ghost mt-6 text-sm" disabled={busy} onClick={() => confirm(t('writing.unpublishConfirm')) && run(() => publishWriting(w.id, false))}>
            <Undo2 size={15} />{t('writing.unpublishBook')}
          </button>
        ) : publishedCount > 0 && (
          <button className="btn btn-primary mt-6 text-sm" disabled={busy} onClick={() => run(() => publishWriting(w.id, true))}>
            <Rocket size={15} />{t('writing.republishBook')}
          </button>
        )}
      </div>
      <aside className="flex flex-col gap-5 pt-12">
        <WritingSettings writing={w} onChange={(p) => setW((cur) => cur && { ...cur, ...p } as WritingDetail)} />
        <DangerZone onDelete={() => run(async () => { await deleteWriting(w.id); navigate('/write') })} busy={busy} />
      </aside>
    </div>
  )
}

function IconBtn({ children, ...p }: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" className="grid h-8 w-8 place-items-center rounded-full text-muted transition hover:bg-panel-2 hover:text-text disabled:opacity-30" {...p}>{children}</button>
}

function DangerZone({ onDelete, busy }: { onDelete: () => void; busy: boolean }) {
  const { t } = useTranslation()
  return (
    <button className="flex items-center justify-center gap-2 rounded-full border border-red-500/25 px-4 py-2 text-sm text-red-300 transition hover:bg-red-500/10 disabled:opacity-50"
      disabled={busy} onClick={() => confirm(t('writing.deleteConfirm')) && onDelete()}>
      <Trash2 size={15} />{t('writing.delete')}
    </button>
  )
}
