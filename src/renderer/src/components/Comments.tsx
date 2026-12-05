import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { CornerDownRight, Flag, Loader2, Send, Trash2, X } from 'lucide-react'
import ReportModal from './safety/ReportModal'
import Avatar from './Avatar'
import RichText from './RichText'
import MentionInput, { type MentionInputHandle } from './MentionInput'
import { useAuth } from '../lib/auth'
import { errorKey } from '../lib/api'
import { addComment, deleteComment, getComments, type Comment } from '../lib/feed'
import { fullDate, timeAgo } from '../lib/time'

export default function Comments({ postId, postAuthorId, onCountChange }: {
  postId: string
  postAuthorId: string
  onCountChange: (n: number) => void
}) {
  const { t } = useTranslation()
  const { profile } = useAuth()
  const [comments, setComments] = useState<Comment[] | null>(null)
  const [text, setText] = useState('')
  const [replyTo, setReplyTo] = useState<Comment | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const input = useRef<MentionInputHandle>(null)

  const load = () => getComments(postId).then((c) => { setComments(c); onCountChange(c.length) }).catch(() => setComments([]))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load() }, [postId])

  async function send() {
    if (!text.trim() || busy) return
    setBusy(true); setError(null)
    try {
      await addComment(postId, text, replyTo?.parent_id ?? replyTo?.id)
      setText(''); setReplyTo(null)
      await load()
    } catch (e) {
      setError(t(errorKey(e)))
    } finally {
      setBusy(false)
    }
  }

  function startReply(c: Comment) {
    setReplyTo(c)
    // Yanıtlanan kişiyi metne ekle (kendine yanıt değilse)
    if (c.author.id !== profile?.id && !text.includes(`@${c.author.username}`)) setText(`@${c.author.username} ${text}`)
    input.current?.focus()
  }

  async function remove(id: string) {
    await deleteComment(id)
    await load()
  }

  const roots = (comments ?? []).filter((c) => !c.parent_id)
  const replies = (id: string) => (comments ?? []).filter((c) => c.parent_id === id)

  return (
    <div className="border-t border-line pt-3">
      {comments === null ? (
        <div className="py-3 text-center"><Loader2 size={16} className="inline animate-spin text-muted" /></div>
      ) : (
        <div className="flex flex-col gap-3">
          {roots.length === 0 && <p className="text-xs text-muted">{t('comments.empty')}</p>}
          {roots.map((c) => (
            <div key={c.id}>
              <CommentRow c={c} canDelete={c.author.id === profile?.id || postAuthorId === profile?.id} onReply={() => startReply(c)} onDelete={() => remove(c.id)} />
              {replies(c.id).length > 0 && (
                <div className="ml-10 mt-2 flex flex-col gap-2 border-l border-line pl-3">
                  {replies(c.id).map((r) => (
                    <CommentRow key={r.id} c={r} small canDelete={r.author.id === profile?.id || postAuthorId === profile?.id}
                      onReply={() => startReply(r)} onDelete={() => remove(r.id)} />
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <div className="mt-3">
        {replyTo && (
          <div className="mb-1 flex items-center gap-1.5 text-xs text-muted">
            <CornerDownRight size={12} />{t('comments.replyingTo', { name: replyTo.author.username })}
            <button onClick={() => setReplyTo(null)} className="p-0.5 hover:text-text"><X size={12} /></button>
          </div>
        )}
        <div className="flex items-end gap-2">
          <Avatar profile={profile} size="sm" />
          <div className="min-w-0 flex-1 rounded-2xl border border-line bg-panel-2 px-3.5 focus-within:border-accent">
            <MentionInput ref={input} value={text} onChange={setText} onSubmit={send} singleLine maxLength={2000}
              placeholder={t('comments.placeholder')} className="py-2 text-sm" />
          </div>
          <button onClick={send} disabled={!text.trim() || busy} title={t('comments.send')}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-accent text-white transition disabled:opacity-40">
            {busy ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />}
          </button>
        </div>
        {error && <p className="mt-1 text-xs text-red-300">{error}</p>}
      </div>
    </div>
  )
}

function CommentRow({ c, small = false, canDelete, onReply, onDelete }: {
  c: Comment; small?: boolean; canDelete: boolean; onReply: () => void; onDelete: () => void
}) {
  const { t, i18n } = useTranslation()
  const { profile } = useAuth()
  const [reporting, setReporting] = useState(false)
  return (
    <div className="group flex gap-2.5">
      <Link to={`/u/${c.author.username}`}><Avatar profile={c.author} size="sm" className={small ? '!h-6 !w-6 !text-[10px]' : ''} /></Link>
      <div className="min-w-0 flex-1">
        <div className="inline-block max-w-full rounded-2xl bg-panel-2 px-3.5 py-2">
          <Link to={`/u/${c.author.username}`} className="bidi text-xs font-semibold hover:underline">{c.author.display_name}</Link>
          <RichText text={c.body} className="text-sm" />
        </div>
        <div className="mt-0.5 flex items-center gap-3 px-2 text-[11px] text-muted">
          <span title={fullDate(c.created_at, i18n.language)}>{timeAgo(c.created_at, i18n.language)}</span>
          <button onClick={onReply} className="font-medium hover:text-text">{t('comments.reply')}</button>
          {canDelete && (
            <button onClick={onDelete} className="hidden items-center gap-1 hover:text-red-300 group-hover:flex"><Trash2 size={11} />{t('comments.delete')}</button>
          )}
          {c.author.id !== profile?.id && (
            <button onClick={() => setReporting(true)} className="hidden items-center gap-1 hover:text-red-300 group-hover:flex"><Flag size={11} />{t('safety.report')}</button>
          )}
        </div>
        {reporting && <ReportModal kind="comment" id={c.id} onClose={() => setReporting(false)} />}
      </div>
    </div>
  )
}
