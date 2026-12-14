import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { ArrowLeft, BookOpenCheck, Check, Copy, EyeOff, Globe, Loader2, Lock, LogOut, Pencil, RefreshCw, Send, Trash2 } from 'lucide-react'
import WorkCover from '../components/WorkCover'
import Avatar from '../components/Avatar'
import ClubForm from '../components/ClubForm'
import RichText from '../components/RichText'
import { useAuth } from '../lib/auth'
import { useLibraryActions } from '../components/LibraryActions'
import { errorKey } from '../lib/api'
import { timeAgo } from '../lib/time'
import {
  deleteClub, deleteClubPost, formatCode, getClub, getClubPosts, joinClub, leaveClub, postClubMessage, resetInvite,
  setClubProgress, workTotal, type ClubDetail, type ClubPost
} from '../lib/clubs'
import type { Work } from '../lib/types'
import { useReadAlongHub } from '../components/readalong/ReadAlongHub'

/** Film ve oyunlarda ilerleme (sayfa/bölüm) yok: "izledim/bitirdim" ve "sonrası" olarak işaretlenir */
const noProgress = (w: Pick<Work, 'type'>) => w.type === 'movie' || w.type === 'game'

export default function ClubPage() {
  const { id } = useParams()
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const { profile } = useAuth()
  const { openWork } = useLibraryActions()
  const [club, setClub] = useState<ClubDetail | null | undefined>(undefined)
  const [posts, setPosts] = useState<ClubPost[]>([])
  const [hasMore, setHasMore] = useState(false)
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Birlikte okuma: kulüp üyelerine (eser varsayılan olarak kulübün eseri)
  const hub = useReadAlongHub({ clubId: club?.me ? id : null }, club?.work ?? null)

  const load = useCallback(async () => {
    if (!id) return
    const c = await getClub(id)
    setClub(c)
    if (c?.me) {
      const p = await getClubPosts(id)
      setPosts(p)
      setHasMore(p.length === 50)
    }
  }, [id])

  useEffect(() => { load().catch(() => setClub(null)) }, [load])
  // Sohbet açıkken arada bir yenile
  useEffect(() => {
    if (!club?.me) return
    const timer = setInterval(() => { load().catch(() => {}) }, 20_000)
    return () => clearInterval(timer)
  }, [club?.me, load])

  if (club === undefined) return <div className="grid h-full place-items-center"><Loader2 className="animate-spin text-accent" /></div>
  if (club === null) {
    return (
      <div className="mx-auto max-w-3xl p-8">
        <BackLink />
        <div className="card py-12 text-center text-muted">{t('clubs.notFound')}</div>
      </div>
    )
  }

  const isOwner = club.me?.role === 'owner'
  const total = workTotal(club.work)

  async function act(fn: () => Promise<unknown>) {
    setBusy(true)
    setError(null)
    try { await fn(); await load() } catch (e) { setError(t(errorKey(e))) } finally { setBusy(false) }
  }

  return (
    <div className="mx-auto max-w-6xl p-8">
      <BackLink />
      {/* Başlık */}
      <div className="card mb-6 flex gap-6">
        <button className="w-32 shrink-0" onClick={() => openWork(club.work)}><WorkCover work={club.work} className="shadow-xl shadow-black/40" /></button>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-xs text-muted">
            {club.is_public ? <><Globe size={13} />{t('clubs.public')}</> : <><Lock size={13} />{t('clubs.private')}</>}
            <span>·</span>{t('clubs.members', { count: club.member_count })}
          </div>
          <h1 className="bidi mt-1 text-2xl font-semibold">{club.name}</h1>
          <button className="bidi text-left text-muted hover:text-text hover:underline" onClick={() => openWork(club.work)}>
            {club.work.title}{club.work.creators[0] ? ` · ${club.work.creators[0]}` : ''}
          </button>
          {club.description && <p className="bidi mt-3 max-w-2xl whitespace-pre-line text-sm">{club.description}</p>}
          <div className="mt-4 flex flex-wrap items-center gap-2">
            {!club.me && club.is_public && (
              <button className="btn btn-primary" disabled={busy} onClick={() => act(() => joinClub(club.id))}>{t('clubs.join')}</button>
            )}
            {club.me && hub.ra !== undefined && (
              <button className={`btn ${hub.ra?.status === 'active' ? 'btn-ghost' : 'btn-primary'} relative`} onClick={hub.open} data-testid="club-readalong">
                <BookOpenCheck size={15} />{hub.ra?.status === 'active' ? t('readalong.title') : t('readalong.startButton')}
                {(hub.myTurn || hub.liveOn) && <span className={`absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-panel ${hub.liveOn ? 'bg-red-400' : 'bg-accent-2'}`} />}
              </button>
            )}
            {club.me && club.invite_code && <InviteCode code={club.invite_code} canReset={isOwner} onReset={() => act(() => resetInvite(club.id))} />}
            {isOwner && (
              <>
                <button className="btn btn-ghost" onClick={() => setEditing(true)}><Pencil size={15} />{t('clubs.edit')}</button>
                <button className="btn btn-ghost text-red-300" disabled={busy}
                  onClick={() => { if (confirm(t('clubs.deleteConfirm'))) act(async () => { await deleteClub(club.id); navigate('/clubs') }) }}>
                  <Trash2 size={15} />{t('clubs.delete')}
                </button>
              </>
            )}
            {club.me && !isOwner && (
              <button className="btn btn-ghost" disabled={busy}
                onClick={() => { if (confirm(t('clubs.leaveConfirm'))) act(async () => { await leaveClub(club.id, profile!.id); navigate('/clubs') }) }}>
                <LogOut size={15} />{t('clubs.leave')}
              </button>
            )}
          </div>
          {error && <p className="mt-3 rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p>}
        </div>
      </div>

      {hub.banner && <div className="card mb-6 overflow-hidden !p-0 [&>div]:border-0">{hub.banner}</div>}

      <div className="grid grid-cols-[320px_1fr] gap-6">
        {/* Üyeler ve ilerleme */}
        <aside className="flex flex-col gap-4">
          {club.me && <MyProgress club={club} total={total} onSaved={load} />}
          <section className="card">
            <h2 className="mb-3 font-semibold">{t('clubs.progressTitle')}</h2>
            <div className="flex flex-col gap-3">
              {club.members.map((m) => {
                const pct = m.finished ? 100 : total ? Math.min(100, Math.round((m.progress / total) * 100)) : 0
                return (
                  <div key={m.user.id} className="flex items-center gap-3">
                    <Link to={`/u/${m.user.username}`}><Avatar profile={m.user} size="sm" /></Link>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2 text-sm">
                        <Link to={`/u/${m.user.username}`} className="bidi truncate hover:underline">{m.user.display_name ?? m.user.username}</Link>
                        <span className="shrink-0 text-[11px] text-muted">
                          {m.finished ? <span className="text-accent-2">{t('clubs.finished')}</span> : progressLabel(t, club.work, m.progress, total)}
                        </span>
                      </div>
                      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-line">
                        <div className={`h-full rounded-full ${m.finished ? 'bg-accent-2' : 'bg-accent'}`} style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                    {isOwner && m.role !== 'owner' && (
                      <button title={t('clubs.remove')} className="text-muted hover:text-red-300"
                        onClick={() => { if (confirm(t('clubs.removeConfirm', { name: m.user.display_name ?? m.user.username }))) act(() => leaveClub(club.id, m.user.id)) }}>
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
          </section>
        </aside>

        {/* Sohbet */}
        <section className="card flex min-h-[24rem] flex-col">
          <h2 className="mb-3 font-semibold">{t('clubs.discussion')}</h2>
          {!club.me ? (
            <p className="py-10 text-center text-sm text-muted">{t('clubs.joinToChat')}</p>
          ) : (
            <>
              <Composer club={club} onSent={load} />
              <div className="mt-4 flex flex-col gap-3">
                {posts.length === 0 && <p className="py-8 text-center text-sm text-muted">{t('clubs.noPosts')}</p>}
                {posts.map((p) => (
                  <ClubPostItem key={p.id} post={p} club={club} canDelete={isOwner || p.author.id === profile?.id}
                    onDelete={() => act(async () => { await deleteClubPost(p.id) })} lang={i18n.language} total={total} />
                ))}
                {hasMore && (
                  <button className="btn btn-ghost self-center text-sm" onClick={async () => {
                    const more = await getClubPosts(club.id, posts[posts.length - 1].created_at)
                    setPosts((x) => [...x, ...more])
                    setHasMore(more.length === 50)
                  }}>{t('clubs.more')}</button>
                )}
              </div>
            </>
          )}
        </section>
      </div>

      {hub.modals}
      {editing && <ClubForm club={club} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); load() }} />}
    </div>
  )
}

function BackLink() {
  const { t } = useTranslation()
  return <Link to="/clubs" className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted hover:text-text"><ArrowLeft size={15} />{t('clubs.title')}</Link>
}

type TFn = TFunction
function progressLabel(t: TFn, work: Work, progress: number, total: number | null): string {
  if (noProgress(work)) return progress > 0 ? t('clubs.watched') : t('clubs.notYet')
  const unit = work.type === 'book' ? 'clubs.pageOf' : 'clubs.episodeOf'
  return total ? t(unit, { n: progress, total }) : t(work.type === 'book' ? 'clubs.page' : 'clubs.episode', { n: progress })
}

function InviteCode({ code, canReset, onReset }: { code: string; canReset: boolean; onReset: () => void }) {
  const { t } = useTranslation()
  const [copied, setCopied] = useState(false)
  return (
    <div className="flex items-center gap-1 rounded-xl border border-line bg-panel-2 py-1 pl-3 pr-1 text-sm">
      <span className="text-muted">{t('clubs.inviteCode')}</span>
      <code className="font-mono font-semibold tracking-wider">{formatCode(code)}</code>
      <button className="rounded-lg p-1.5 text-muted hover:bg-panel hover:text-text" title={t('clubs.copy')}
        onClick={() => { navigator.clipboard.writeText(formatCode(code)); setCopied(true); setTimeout(() => setCopied(false), 1500) }}>
        {copied ? <Check size={14} className="text-accent-2" /> : <Copy size={14} />}
      </button>
      {canReset && (
        <button className="rounded-lg p-1.5 text-muted hover:bg-panel hover:text-text" title={t('clubs.resetCode')}
          onClick={() => { if (confirm(t('clubs.resetCodeConfirm'))) onReset() }}>
          <RefreshCw size={14} />
        </button>
      )}
    </div>
  )
}

function MyProgress({ club, total, onSaved }: { club: ClubDetail; total: number | null; onSaved: () => Promise<void> }) {
  const { t } = useTranslation()
  const me = club.me!
  const [value, setValue] = useState(String(me.progress || ''))
  const [busy, setBusy] = useState(false)
  useEffect(() => { setValue(String(me.progress || '')) }, [me.progress])

  async function save(progress: number, finished: boolean) {
    setBusy(true)
    try { await setClubProgress(club.id, progress, finished); await onSaved() } finally { setBusy(false) }
  }

  if (noProgress(club.work)) {
    return (
      <section className="card">
        <h2 className="mb-3 font-semibold">{t('clubs.myProgress')}</h2>
        <button className={`btn w-full ${me.finished ? 'btn-ghost' : 'btn-primary'}`} disabled={busy}
          onClick={() => save(me.finished ? 0 : 1, !me.finished)}>
          {me.finished ? t('clubs.markUnwatched') : t('clubs.markWatched')}
        </button>
      </section>
    )
  }
  const n = Math.max(0, Math.min(100000, parseInt(value, 10) || 0))
  return (
    <section className="card">
      <h2 className="mb-3 font-semibold">{t('clubs.myProgress')}</h2>
      <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); save(n, total ? n >= total : false) }}>
        <input className="input w-24 tabular-nums" type="number" min={0} max={total ?? 100000} value={value} onChange={(e) => setValue(e.target.value)} />
        <span className="text-sm text-muted">{total ? `/ ${total}` : ''} {t(club.work.type === 'book' ? 'clubs.pages' : 'clubs.episodes')}</span>
        <button className="btn btn-primary ml-auto py-1.5" disabled={busy || n === me.progress}>{busy ? <Loader2 size={14} className="animate-spin" /> : t('common.save')}</button>
      </form>
      <button className="mt-3 text-xs text-accent hover:underline" disabled={busy} onClick={() => save(me.finished ? me.progress : total ?? me.progress, !me.finished)}>
        {me.finished ? t('clubs.markUnfinished') : t('clubs.markFinished')}
      </button>
    </section>
  )
}

function Composer({ club, onSent }: { club: ClubDetail; onSent: () => Promise<void> }) {
  const { t } = useTranslation()
  const [body, setBody] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const me = club.me!
  const at = noProgress(club.work) ? null : me.progress

  async function send() {
    if (!body.trim()) return
    setBusy(true)
    setError(null)
    try {
      await postClubMessage(club.id, body)
      setBody('')
      await onSent()
    } catch (e) {
      setError(t(errorKey(e)))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <div className="flex items-end gap-2">
        <textarea className="input bidi min-h-[2.75rem] flex-1 resize-y" rows={2} maxLength={4000} value={body} placeholder={t('clubs.writePlaceholder')}
          onChange={(e) => setBody(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() } }} />
        <button className="btn btn-primary" disabled={busy || !body.trim()} onClick={send}>{busy ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}</button>
      </div>
      <p className="mt-1 text-[11px] text-muted">
        {noProgress(club.work)
          ? (me.finished ? t('clubs.markedAfterMovie') : t('clubs.markedBeforeMovie'))
          : t('clubs.markedAt', { where: t(club.work.type === 'book' ? 'clubs.page' : 'clubs.episode', { n: at }) })}
      </p>
      {error && <p className="mt-2 rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p>}
    </div>
  )
}

function ClubPostItem({ post, club, canDelete, onDelete, lang, total }: {
  post: ClubPost; club: ClubDetail; canDelete: boolean; onDelete: () => void; lang: string; total: number | null
}) {
  const { t } = useTranslation()
  const me = club.me!
  const { profile } = useAuth()
  const mine = post.author.id === profile?.id
  const ahead = !mine && !me.finished && post.at_progress > me.progress
  const [revealed, setRevealed] = useState(false)
  const hidden = ahead && !revealed
  return (
    <div className="group flex gap-3">
      <Link to={`/u/${post.author.username}`}><Avatar profile={post.author} size="sm" /></Link>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 text-xs">
          <Link to={`/u/${post.author.username}`} className="bidi font-semibold hover:underline">{post.author.display_name ?? post.author.username}</Link>
          <span className="text-muted">{timeAgo(post.created_at, lang)}</span>
          {post.at_progress > 0 && (
            <span className="rounded-full bg-panel-2 px-2 py-0.5 text-[10px] text-muted">
              {noProgress(club.work) ? t('clubs.afterMovie') : progressLabel(t, club.work, post.at_progress, total)}
            </span>
          )}
          {canDelete && (
            <button className="ml-auto text-muted opacity-0 transition hover:text-red-300 group-hover:opacity-100" title={t('clubs.deletePost')}
              onClick={() => { if (confirm(t('clubs.deletePostConfirm'))) onDelete() }}><Trash2 size={13} /></button>
          )}
        </div>
        <div className="relative mt-1">
          <div className={`bidi whitespace-pre-line break-words text-sm ${hidden ? 'pointer-events-none select-none blur-sm' : ''}`}>
            <RichText text={post.body} />
          </div>
          {hidden && (
            <button className="absolute inset-0 flex items-center justify-center gap-1.5 rounded-lg bg-panel/40 text-xs text-muted hover:text-text"
              onClick={() => setRevealed(true)}>
              <EyeOff size={13} />
              {noProgress(club.work) ? t('clubs.spoilerMovie') : t('clubs.spoiler', { where: progressLabel(t, club.work, post.at_progress, null) })}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
