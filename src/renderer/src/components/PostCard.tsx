import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Ban, BellOff, Check, Flag, Image as ImageIcon, Link2, MessageCircle, MoreHorizontal, Pencil, Repeat2, Send, SmilePlus, Trash2, Undo2 } from 'lucide-react'
import ReportModal from './safety/ReportModal'
import { blockUser, muteUser } from '../lib/safety'
import Avatar from './Avatar'
import RichText from './RichText'
import ReviewText from './ReviewText'
import WorkCover from './WorkCover'
import Comments from './Comments'
import Modal from './Modal'
import SendToChatModal from './chat/SendToChatModal'
import AchievementBadge from './AchievementBadge'
import { formatPct, TIER_STYLE } from '../lib/achievements'
import { STATUS_PILL } from './status'
import { useLibraryActions } from './LibraryActions'
import { useAuth } from '../lib/auth'
import { createPost, deletePost, react, REACTIONS, setRepostComment, vote, type FeedPost, type Poll, type Reaction } from '../lib/feed'
import { fullDate, timeAgo, timeLeft } from '../lib/time'
import QuoteImageStudio from './QuoteImageStudio'
import type { Work } from '../lib/types'
import { useWebShare, webPostUrl } from '../lib/share'
import { statusKey } from '../lib/games'

export default function PostCard({ post: initial, defaultOpenComments = false }: { post: FeedPost; defaultOpenComments?: boolean }) {
  const [post, setPost] = useState(initial)
  const [deleted, setDeleted] = useState(false)
  useEffect(() => setPost(initial), [initial])
  if (deleted) return null

  // Düz yeniden paylaşım: paylaşanın kartı, içinde orijinal (tepki ve yorumlar orijinale gider)
  if (post.repost_of && !post.body) {
    return <RepostShell post={post} defaultOpenComments={defaultOpenComments} onChange={setPost} onDeleted={() => setDeleted(true)} />
  }
  return <Card post={post} defaultOpenComments={defaultOpenComments} onDeleted={() => setDeleted(true)} onChange={setPost} />
}

function Unavailable() {
  const { t } = useTranslation()
  return <div className="card text-sm text-muted">{t('feed.unavailable')}</div>
}

/** Yeniden paylaşılan orijinal: tam haliyle ama çok az küçük */
function NestedOriginal({ post, defaultOpenComments = false }: { post: FeedPost | null | undefined; defaultOpenComments?: boolean }) {
  if (!post) return <Unavailable />
  return (
    <div style={{ zoom: 0.95 }} data-testid="nested-original">
      <Card post={post} defaultOpenComments={defaultOpenComments} nested />
    </div>
  )
}

function RepostShell({ post, defaultOpenComments, onChange, onDeleted }: {
  post: FeedPost; defaultOpenComments: boolean; onChange: (p: FeedPost) => void; onDeleted: () => void
}) {
  const { t, i18n } = useTranslation()
  const { profile } = useAuth()
  const [menu, setMenu] = useState(false)
  const [editing, setEditing] = useState(false)
  const mine = post.author.id === profile?.id
  return (
    <article className="card" data-testid="repost">
      <header className="flex items-center gap-3">
        <Link to={`/u/${post.author.username}`}><Avatar profile={post.author} size="md" className="!h-10 !w-10" /></Link>
        <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-1.5">
          <Link to={`/u/${post.author.username}`} className="bidi font-semibold hover:underline">{post.author.display_name}</Link>
          <span className="flex items-center gap-1 self-center text-sm text-muted"><Repeat2 size={14} />{t('feed.repostedShort')}</span>
          <span className="text-sm text-muted">·</span>
          <Link to={`/post/${post.id}`} title={fullDate(post.created_at, i18n.language)} className="text-sm text-muted hover:underline">{timeAgo(post.created_at, i18n.language)}</Link>
        </div>
        {mine && (
          <div className="relative">
            <button onClick={() => setMenu((m) => !m)} className="rounded-lg p-1.5 text-muted hover:bg-panel-2 hover:text-text" title={t('feed.more')}><MoreHorizontal size={16} /></button>
            {menu && (
              <div className="anim-pop absolute right-0 top-full z-20 mt-1 w-56 overflow-hidden rounded-xl border border-line bg-panel shadow-xl" onMouseLeave={() => setMenu(false)}>
                <button onClick={() => { setMenu(false); setEditing(true) }} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-panel-2">
                  <Pencil size={14} />{t('feed.addRepostComment')}
                </button>
                <button onClick={() => { setMenu(false); deletePost(post.id).then(onDeleted) }} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-red-300 hover:bg-panel-2">
                  <Undo2 size={14} />{t('feed.undoRepost')}
                </button>
              </div>
            )}
          </div>
        )}
      </header>
      <div className="mt-3">
        <NestedOriginal post={post.repost} defaultOpenComments={defaultOpenComments} />
      </div>
      {editing && post.repost && (
        <RepostDialog original={post.repost} editId={post.id} initial={null} onClose={() => setEditing(false)}
          onDone={(r) => { setEditing(false); if (r) onChange({ ...post, body: r.body }) }} />
      )}
    </article>
  )
}

/** Yeniden paylaş: isteğe bağlı yorumla (yeni ya da mevcut paylaşımın yorumunu düzenle) */
function RepostDialog({ original, editId, initial, onClose, onDone }: {
  original: FeedPost; editId?: string; initial: string | null
  onClose: () => void; onDone: (r: { id: string; body: string | null } | null) => void
}) {
  const { t } = useTranslation()
  const [text, setText] = useState(initial ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const body = text.trim() || null
  async function submit() {
    if (busy) return
    setBusy(true); setError(false)
    try {
      if (editId) { await setRepostComment(editId, body); onDone({ id: editId, body }) }
      else { const id = await createPost({ repost_of: original.id, body: body ?? undefined }); onDone({ id, body }) }
    } catch { setError(true); setBusy(false) }
  }
  const title = editId ? (initial ? t('feed.editRepostComment') : t('feed.addRepostComment')) : t('feed.repost')
  return (
    <Modal title={title} onClose={onClose} wide>
      <textarea className="input min-h-24 w-full resize-y" autoFocus maxLength={5000} value={text} onChange={(e) => setText(e.target.value)}
        placeholder={t('feed.repostCommentPlaceholder')} aria-label={t('feed.repostCommentPlaceholder')}
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); submit() } }} />
      <div className="mt-3" style={{ zoom: 0.95 }}><Embedded post={original} /></div>
      {error && <p className="mt-2 text-sm text-red-300">{t('errors.generic')}</p>}
      <div className="mt-4 flex items-center justify-end gap-2">
        {editId && initial && (
          <button className="btn mr-auto text-red-300" disabled={busy} onClick={() => { setText(''); setBusy(true); setRepostComment(editId, null).then(() => onDone({ id: editId, body: null }), () => { setError(true); setBusy(false) }) }}>
            {t('feed.removeRepostComment')}
          </button>
        )}
        <button className="btn" onClick={onClose}>{t('common.cancel')}</button>
        <button className="btn btn-primary" disabled={busy} onClick={submit}>
          <Repeat2 size={15} />{editId ? t('common.save') : t('feed.repost')}
        </button>
      </div>
    </Modal>
  )
}

function Card({ post: initial, defaultOpenComments, onDeleted, onChange, nested = false }: {
  post: FeedPost; defaultOpenComments: boolean; onDeleted?: () => void; onChange?: (p: FeedPost) => void; nested?: boolean
}) {
  const { t, i18n } = useTranslation()
  const { profile } = useAuth()
  const [post, setPost] = useState(initial)
  const [showComments, setShowComments] = useState(defaultOpenComments)
  const [reposting, setReposting] = useState(false)
  const [editingComment, setEditingComment] = useState(false)
  const [menu, setMenu] = useState(false)
  const [sharing, setSharing] = useState(false)
  const [reporting, setReporting] = useState(false)
  useEffect(() => setPost(initial), [initial])

  const mine = post.author.id === profile?.id
  const webShare = useWebShare()
  const [note, setNote] = useState<string | null>(null)
  const flash = (m: string) => { setNote(m); setTimeout(() => setNote(null), 2500) }

  async function setReaction(emoji: Reaction | null) {
    const prev = post
    const reactions = { ...post.reactions }
    if (post.my_reaction) reactions[post.my_reaction] = (reactions[post.my_reaction] ?? 1) - 1
    if (emoji) reactions[emoji] = (reactions[emoji] ?? 0) + 1
    setPost({ ...post, reactions, my_reaction: emoji })
    await react(post.id, emoji).catch(() => setPost(prev))
  }

  async function castVote(optionId: string) {
    if (!post.poll) return
    const prev = post
    const next = post.poll.my_vote === optionId ? null : optionId
    const options = post.poll.options.map((o) => ({
      ...o,
      votes: o.votes - (o.id === post.poll!.my_vote ? 1 : 0) + (o.id === next ? 1 : 0)
    }))
    setPost({ ...post, poll: { ...post.poll, my_vote: next, options } })
    await vote(post.id, next).catch(() => setPost(prev))
  }

  const my = post.my_repost ?? null

  async function undoMyRepost() {
    if (!my) return
    await deletePost(my.id)
    setPost((p) => ({ ...p, my_repost: null, reposted_by_me: false, repost_count: Math.max(0, p.repost_count - 1) }))
  }

  function repostDone(r: { id: string; body: string | null } | null) {
    setReposting(false)
    if (!r) return
    setPost((p) => ({ ...p, my_repost: r, reposted_by_me: !r.body, repost_count: p.my_repost ? p.repost_count : p.repost_count + 1 }))
  }

  // Kendi yorumlu paylaşımımın yorumu değişti (boşalırsa düz paylaşım görünümüne geçer)
  function commentDone(r: { id: string; body: string | null } | null) {
    setEditingComment(false)
    if (!r) return
    const next = { ...post, body: r.body }
    setPost(next)
    onChange?.(next)
  }

  const canRepost = !post.author.is_private || mine

  return (
    <article className={nested ? 'rounded-2xl border border-line/80 bg-panel-2/40 p-4' : 'card'}>
      <header className="flex items-start gap-3">
        <Link to={`/u/${post.author.username}`}><Avatar profile={post.author} size="md" className="!h-10 !w-10" /></Link>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-1.5">
            <Link to={`/u/${post.author.username}`} className="bidi font-semibold hover:underline">{post.author.display_name}</Link>
            <span className="text-sm text-muted">@{post.author.username}</span>
            <span className="text-sm text-muted">·</span>
            <Link to={`/post/${post.id}`} title={fullDate(post.created_at, i18n.language)} className="text-sm text-muted hover:underline">
              {timeAgo(post.created_at, i18n.language)}
            </Link>
          </div>
          {post.entry && post.work && (
            <div className="mt-1 flex items-center gap-2 text-xs">
              <span className={`rounded-full border px-2 py-0.5 ${STATUS_PILL[post.entry.status]}`}>{t(statusKey(post.work, post.entry.status))}</span>
              {post.entry.rating != null && <span className="font-semibold tabular-nums">{t('feed.rated', { rating: post.entry.rating })}</span>}
            </div>
          )}
        </div>
        <div className="relative">
          <button onClick={() => setMenu((m) => !m)} className="rounded-lg p-1.5 text-muted hover:bg-panel-2 hover:text-text"><MoreHorizontal size={16} /></button>
          {note && <span role="status" className="anim-pop absolute right-0 top-full z-30 mt-1 w-max max-w-64 rounded-xl border border-line bg-panel px-3 py-2 text-xs shadow-xl">{note}</span>}
          {menu && (
            <div className="anim-pop absolute right-0 top-full z-20 mt-1 w-52 overflow-hidden rounded-xl border border-line bg-panel shadow-xl" onMouseLeave={() => setMenu(false)}>
              {mine ? (
                <>
                  {post.repost_of && (
                    <button onClick={() => { setMenu(false); setEditingComment(true) }} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-panel-2">
                      <Pencil size={14} />{t('feed.editRepostComment')}
                    </button>
                  )}
                  {!post.repost_of && (
                    <button onClick={async () => { const r = await webShare(webPostUrl(post.id)); setMenu(false); if (r === 'copied') flash(t('share.copied')); else if (r === 'private') flash(t('share.privateNo')); else if (r === 'failed') flash(t('share.failed')) }}
                      className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-panel-2" data-testid="post-copy-link">
                      <Link2 size={14} />{t('share.copyLink')}
                    </button>
                  )}
                  <button onClick={() => { if (confirm(t(post.repost_of ? 'feed.undoRepostConfirm' : 'feed.deleteConfirm'))) deletePost(post.id).then(onDeleted) }}
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-red-300 hover:bg-panel-2">
                    {post.repost_of ? <><Undo2 size={14} />{t('feed.undoRepost')}</> : <><Trash2 size={14} />{t('feed.delete')}</>}
                  </button>
                </>
              ) : (
                <>
                  <button onClick={() => { setMenu(false); setReporting(true) }} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-panel-2">
                    <Flag size={14} />{t('safety.reportPost')}
                  </button>
                  <button onClick={() => { setMenu(false); muteUser(post.author.id, true).then(onDeleted) }} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-panel-2">
                    <BellOff size={14} /><span className="truncate">{t('safety.muteUser', { name: post.author.username })}</span>
                  </button>
                  <button onClick={() => { setMenu(false); if (confirm(t('safety.blockConfirm', { name: post.author.display_name }))) blockUser(post.author.id).then(onDeleted) }}
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-red-300 hover:bg-panel-2">
                    <Ban size={14} /><span className="truncate">{t('safety.blockUser', { name: post.author.username })}</span>
                  </button>
                </>
              )}
            </div>
          )}
          {reporting && <ReportModal kind="post" id={post.id} onClose={() => setReporting(false)} />}
        </div>
      </header>

      <div className="mt-3 flex flex-col gap-3 pl-[52px]">
        {post.body && <RichText text={post.body} className="text-[15px] leading-relaxed" />}
        {post.achievement && <AchievementCard a={post.achievement} />}
        {post.quote_text && post.work && <QuoteCard text={post.quote_text} page={post.quote_page} work={post.work} username={post.author.username} />}
        {post.work && !post.quote_text && <WorkChip work={post.work} />}
        {post.entry?.review && <PostReview text={post.entry.review} spoiler={!!post.entry.review_spoiler} />}
        {post.poll && <PollView poll={post.poll} mine={mine} onVote={castVote} />}
        {/* İç içe kartta orijinalin kendi alıntısı yüklenmez: bağlantı göster */}
        {nested && post.repost_of && (
          <Link to={`/post/${post.repost_of}`} className="flex items-center gap-1.5 text-sm text-muted hover:text-text"><Repeat2 size={14} />{t('feed.openReposted')}</Link>
        )}
      </div>

      {/* Yorumlu yeniden paylaşım: orijinal tam haliyle, çok az küçük */}
      {!nested && post.repost_of && <div className="mt-3"><NestedOriginal post={post.repost} /></div>}

      <div className="mt-3 flex flex-col gap-3 pl-[52px]">
        <div className="-ml-2 flex items-center gap-1 text-sm text-muted">
          <ReactionButton mine={post.my_reaction} onPick={setReaction} />
          <ReactionSummary reactions={post.reactions} />
          <button onClick={() => setShowComments((s) => !s)}
            className={`ml-2 flex items-center gap-1.5 rounded-lg px-2 py-1.5 transition hover:bg-panel-2 hover:text-text ${showComments ? 'text-text' : ''}`}>
            <MessageCircle size={16} />{post.comment_count > 0 && <span className="tabular-nums">{post.comment_count}</span>}
          </button>
          <RepostButton post={post} canRepost={canRepost} onRepost={() => setReposting(true)} onEdit={() => setReposting(true)} onUndo={undoMyRepost} />
          <button title={t('chat.sendToChat')} onClick={() => setSharing(true)} className="rounded-lg px-2 py-1.5 transition hover:bg-panel-2 hover:text-text">
            <Send size={15} />
          </button>
        </div>

        {showComments && (
          <Comments postId={post.id} postAuthorId={post.author.id} onCountChange={(n) => setPost((p) => ({ ...p, comment_count: n }))} />
        )}
      </div>

      {sharing && <SendToChatModal postId={post.id} onClose={() => setSharing(false)} />}
      {reposting && <RepostDialog original={post} editId={my?.id} initial={my?.body ?? null} onClose={() => setReposting(false)} onDone={repostDone} />}
      {editingComment && post.repost && (
        <RepostDialog original={post.repost} editId={post.id} initial={post.body} onClose={() => setEditingComment(false)} onDone={commentDone} />
      )}
    </article>
  )
}

function ReactionButton({ mine, onPick }: { mine: Reaction | null; onPick: (r: Reaction | null) => void }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const show = () => { clearTimeout(timer.current); timer.current = setTimeout(() => setOpen(true), 250) }
  const hide = () => { clearTimeout(timer.current); timer.current = setTimeout(() => setOpen(false), 200) }

  return (
    <div className="relative" onMouseEnter={show} onMouseLeave={hide}>
      <button
        onClick={() => { setOpen(false); onPick(mine ? null : '❤️') }}
        title={t('feed.react')}
        className={`flex items-center gap-1.5 rounded-lg px-2 py-1.5 transition hover:bg-panel-2 ${mine ? 'text-text' : 'hover:text-text'}`}
      >
        {mine ? <span className="text-base leading-none">{mine}</span> : <SmilePlus size={16} />}
      </button>
      {open && (
        <div className="absolute bottom-full left-0 z-20 mb-1 flex gap-0.5 rounded-full border border-line bg-panel p-1 shadow-2xl">
          {REACTIONS.map((r) => (
            <button key={r} onClick={() => { setOpen(false); onPick(mine === r ? null : r) }}
              className={`grid h-9 w-9 place-items-center rounded-full text-xl transition hover:scale-125 hover:bg-panel-2 ${mine === r ? 'bg-accent/20' : ''}`}>
              {r}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function ReactionSummary({ reactions }: { reactions: FeedPost['reactions'] }) {
  const entries = Object.entries(reactions).filter(([, n]) => (n ?? 0) > 0).sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0))
  const total = entries.reduce((s, [, n]) => s + (n ?? 0), 0)
  if (!total) return null
  return (
    <span className="flex items-center gap-1 text-xs" title={entries.map(([e, n]) => `${e} ${n}`).join('  ')}>
      <span className="flex -space-x-1">{entries.slice(0, 3).map(([e]) => <span key={e} className="text-sm">{e}</span>)}</span>
      <span className="tabular-nums">{total}</span>
    </span>
  )
}

function RepostButton({ post, canRepost, onRepost, onEdit, onUndo }: {
  post: FeedPost; canRepost: boolean; onRepost: () => void; onEdit: () => void; onUndo: () => void
}) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const my = post.my_repost ?? null
  return (
    <div className="relative">
      <button disabled={!canRepost && !my} title={canRepost || my ? t('feed.repost') : t('feed.noRepostPrivate')}
        onClick={() => (my ? setOpen((o) => !o) : onRepost())}
        className={`flex items-center gap-1.5 rounded-lg px-2 py-1.5 transition hover:bg-panel-2 hover:text-text disabled:opacity-40 ${my ? 'text-accent-2' : ''}`}>
        <Repeat2 size={16} />{post.repost_count > 0 && <span className="tabular-nums">{post.repost_count}</span>}
      </button>
      {open && my && (
        <div className="absolute bottom-full left-0 z-20 mb-1 w-56 overflow-hidden rounded-xl border border-line bg-panel shadow-xl" onMouseLeave={() => setOpen(false)}>
          <button onClick={() => { setOpen(false); onEdit() }} className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm hover:bg-panel-2">
            <Pencil size={15} />{my.body ? t('feed.editRepostComment') : t('feed.addRepostComment')}
          </button>
          <button onClick={() => { setOpen(false); onUndo() }} className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm text-red-300 hover:bg-panel-2">
            <Undo2 size={15} />{t('feed.undoRepost')}
          </button>
        </div>
      )}
    </div>
  )
}

export function QuoteCard({ text, page, work, username }: { text: string; page: number | null; work: Work; username?: string }) {
  const { t } = useTranslation()
  const { openWork } = useLibraryActions()
  const [studio, setStudio] = useState(false)
  const input = useMemo(() => ({ text, title: work.title, author: work.creators[0], page, pageLabel: t('quotes.pageShort'), username }),
    [text, work.title, work.creators, page, username, t])
  return (
    <figure className="group relative overflow-hidden rounded-2xl border border-line bg-gradient-to-br from-accent/10 via-panel-2 to-accent-2/5 px-6 pb-4 pt-7">
      <div className="absolute right-2 top-2 flex gap-1 opacity-0 transition group-hover:opacity-100 [@media(hover:none)]:opacity-100">
        <button type="button" title={t('quotes.studio')} onClick={() => setStudio(true)} data-testid="quote-studio"
          className="rounded-lg bg-panel/80 p-1.5 text-muted hover:text-text"><ImageIcon size={14} /></button>
      </div>
      {studio && <QuoteImageStudio input={input} onClose={() => setStudio(false)} />}
      <span className="pointer-events-none absolute left-4 top-0 font-serif text-6xl leading-none text-accent/40">“</span>
      <blockquote className="bidi whitespace-pre-line font-serif text-lg italic leading-relaxed">{text}</blockquote>
      <figcaption className="mt-3 flex flex-wrap items-center gap-2 text-sm text-muted">
        <span>—</span>
        <button onClick={() => openWork(work)} className="font-medium text-text hover:underline"><bdi>{work.title}</bdi></button>
        {work.creators[0] && <><span>·</span><bdi>{work.creators[0]}</bdi></>}
        {page && <><span>·</span><span>{t('feed.page', { page })}</span></>}
      </figcaption>
    </figure>
  )
}

/** Kütüphane paylaşımındaki inceleme: uzunsa kısaltılır, spoiler ise bulanık */
function PostReview({ text, spoiler }: { text: string; spoiler: boolean }) {
  const { t } = useTranslation()
  const long = text.length > 420 || text.split('\n').length > 6
  const [open, setOpen] = useState(false)
  return (
    <div className="rounded-xl border-l-2 border-accent/60 bg-panel-2/40 py-2 pl-3 pr-3">
      <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted">{t('feed.review')}</div>
      <div className={long && !open ? 'line-clamp-6' : ''}><ReviewText text={text} allSpoiler={spoiler} /></div>
      {long && (
        <button onClick={() => setOpen((o) => !o)} className="mt-1 text-xs font-medium text-accent hover:underline">
          {t(open ? 'feed.readLess' : 'feed.readMore')}
        </button>
      )}
    </div>
  )
}

function WorkChip({ work }: { work: Work }) {
  const { t } = useTranslation()
  const { openWork, myEntries } = useLibraryActions()
  const entry = myEntries.get(work.id)
  return (
    <button onClick={() => openWork(work)} className="flex items-center gap-3 rounded-xl border border-line bg-panel-2/40 p-2.5 pr-4 text-left transition hover:border-accent/50">
      <div className="w-12 shrink-0"><WorkCover work={work} small /></div>
      <div className="min-w-0 flex-1">
        <div className="bidi truncate font-medium">{work.title}</div>
        <div className="bidi truncate text-xs text-muted">{[work.creators.slice(0, 2).join(', '), work.year].filter(Boolean).join(' · ')}</div>
        <div className="mt-1 text-[11px] text-muted">{t(`type.${work.type}`)}</div>
      </div>
      {entry && <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] ${STATUS_PILL[entry.status]}`}>{t(statusKey(work, entry.status))}</span>}
    </button>
  )
}

function PollView({ poll, mine, onVote }: { poll: Poll; mine: boolean; onVote: (id: string) => void }) {
  const { t, i18n } = useTranslation()
  const ended = !!poll.ends_at && new Date(poll.ends_at) < new Date()
  const total = poll.options.reduce((s, o) => s + o.votes, 0)
  const showResults = ended || !!poll.my_vote || mine
  const max = Math.max(...poll.options.map((o) => o.votes))

  return (
    <div className="flex flex-col gap-2">
      {poll.options.map((o) => {
        const pct = total ? Math.round((o.votes / total) * 100) : 0
        const chosen = poll.my_vote === o.id
        return (
          <button key={o.id} disabled={ended} onClick={() => onVote(o.id)}
            className={`relative overflow-hidden rounded-xl border px-4 py-2.5 text-left text-sm transition enabled:hover:border-accent ${chosen ? 'border-accent' : 'border-line'}`}>
            {showResults && (
              <span className={`absolute inset-y-0 left-0 transition-all duration-500 ${o.votes === max && total ? 'bg-accent/25' : 'bg-panel-2'}`} style={{ width: `${pct}%` }} />
            )}
            <span className="relative flex items-center gap-2">
              <span className="bidi flex-1 font-medium">{o.label}</span>
              {chosen && <Check size={14} className="text-accent" />}
              {showResults && <span className="tabular-nums text-muted">%{pct}</span>}
            </span>
          </button>
        )
      })}
      <div className="text-xs text-muted">
        {t('feed.votes', { count: total })} · {ended || !poll.ends_at ? t('feed.pollEnded') : t('feed.pollEnds', { when: timeLeft(poll.ends_at, i18n.language) })}
      </div>
    </div>
  )
}

function Embedded({ post }: { post: FeedPost }) {
  const { i18n } = useTranslation()
  return (
    <Link to={`/post/${post.id}`} className="block rounded-xl border border-line p-3 transition hover:border-accent/50">
      <div className="mb-1.5 flex items-center gap-2 text-sm">
        <Avatar profile={post.author} size="sm" className="!h-5 !w-5 !text-[9px]" />
        <span className="bidi font-medium">{post.author.display_name}</span>
        <span className="text-muted">@{post.author.username} · {timeAgo(post.created_at, i18n.language)}</span>
      </div>
      {post.body && <RichText text={post.body} className="line-clamp-4 text-sm" />}
      {post.quote_text && <p className="bidi mt-1 line-clamp-3 font-serif text-sm italic text-muted">“{post.quote_text}”</p>}
      {post.work && <p className="bidi mt-1 text-xs text-muted">📖 {post.work.title}</p>}
    </Link>
  )
}

function AchievementCard({ a }: { a: NonNullable<FeedPost['achievement']> }) {
  const { t, i18n } = useTranslation()
  const style = TIER_STYLE[a.tier]
  return (
    <div className={`relative flex items-center gap-4 overflow-hidden rounded-2xl border border-line p-4 ring-1 ${style.ring}`}>
      <div className={`absolute inset-0 bg-gradient-to-r opacity-25 ${style.bg}`} />
      <AchievementBadge icon={a.icon} tier={a.tier} earned size="md" />
      <div className="relative min-w-0">
        <div className={`text-[11px] font-semibold uppercase tracking-wider ${style.text}`}>🏆 {t(`achievements.tiers.${a.tier}`)}</div>
        <div className="text-lg font-semibold">{t(`achievements.items.${a.id}.name`)}</div>
        <div className="text-xs text-muted">{t(`achievements.items.${a.id}.desc`)} · {t('achievements.rarity', { pct: formatPct(a.rarity, i18n.language) })}</div>
      </div>
    </div>
  )
}
