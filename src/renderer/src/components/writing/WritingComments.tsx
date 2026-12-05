import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Flag, Loader2, MessageSquare, Send, Trash2 } from 'lucide-react'
import ReportModal from '../safety/ReportModal'
import Avatar from '../Avatar'
import { useAuth } from '../../lib/auth'
import { errorKey } from '../../lib/api'
import { timeAgo } from '../../lib/time'
import { addComment, deleteComment, getComments, type WritingComment } from '../../lib/writing'

/** Bölüm altındaki yorumlar */
export default function WritingComments({ chapterId, authorId, onCount }: { chapterId: string; authorId: string; onCount?: (n: number) => void }) {
  const { t, i18n } = useTranslation()
  const { profile } = useAuth()
  const [items, setItems] = useState<WritingComment[] | null>(null)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [reporting, setReporting] = useState<string | null>(null)

  const load = () => getComments(chapterId).then((c) => { setItems(c); onCount?.(c.length) }).catch(() => setItems([]))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { setItems(null); load() }, [chapterId])

  async function send() {
    if (!text.trim()) return
    setBusy(true); setError(null)
    try { await addComment(chapterId, text.trim()); setText(''); await load() } catch (e) { setError(t(errorKey(e))) } finally { setBusy(false) }
  }

  return (
    <section>
      <h2 className="mb-5 flex items-center gap-2 text-2xl"><MessageSquare size={20} className="text-accent" />{t('writing.comments')}
        {items && items.length > 0 && <span className="text-base text-muted">({items.length})</span>}</h2>
      {profile && (
        <div className="card mb-6 flex gap-3 p-4">
          <Avatar profile={profile} size="sm" />
          <div className="flex-1">
            <textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} rows={text ? 3 : 1}
              onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) send() }}
              placeholder={profile.id === authorId ? t('writing.replyReaders') : t('writing.commentPlaceholder')}
              className="w-full resize-none bg-transparent text-sm leading-relaxed outline-none placeholder:text-muted/70" />
            {error && <p className="mt-1 text-xs text-red-300">{error}</p>}
            {text && (
              <div className="mt-2 flex justify-end">
                <button className="btn btn-primary px-3.5 py-1.5 text-xs" disabled={busy} onClick={send}>
                  {busy ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}{t('writing.send')}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
      {items === null ? (
        <div className="flex flex-col gap-3">{[0, 1].map((i) => <div key={i} className="h-16 animate-pulse rounded-2xl bg-panel/70" />)}</div>
      ) : items.length === 0 ? (
        <p className="text-sm text-muted">{t('writing.noComments')}</p>
      ) : (
        <ul className="flex flex-col gap-4">
          {items.map((c) => {
            const canDelete = profile && (c.author.id === profile.id || profile.id === authorId)
            return (
              <li key={c.id} className="group flex gap-3">
                <Link to={`/u/${c.author.username}`}><Avatar profile={c.author} size="sm" /></Link>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-sm">
                    <Link to={`/u/${c.author.username}`} className="font-semibold hover:underline"><bdi>{c.author.display_name || c.author.username}</bdi></Link>
                    {c.author.id === authorId && <span className="rounded-full bg-accent/15 px-2 text-[10px] font-semibold uppercase tracking-wider text-accent">{t('writing.authorBadge')}</span>}
                    <span className="text-xs text-muted">{timeAgo(c.created_at, i18n.language)}</span>
                    <span className="ml-auto flex gap-2 opacity-0 transition group-hover:opacity-100">
                      {profile && c.author.id !== profile.id && (
                        <button onClick={() => setReporting(c.id)} className="text-muted hover:text-red-300" title={t('safety.report')}><Flag size={13} /></button>
                      )}
                      {canDelete && (
                        <button onClick={() => confirm(t('writing.deleteCommentConfirm')) && deleteComment(c.id).then(load)}
                          className="text-muted hover:text-red-300" title={t('writing.deleteComment')}><Trash2 size={13} /></button>
                      )}
                    </span>
                  </div>
                  <p className="bidi mt-0.5 whitespace-pre-line text-sm leading-relaxed">{c.body}</p>
                </div>
              </li>
            )
          })}
        </ul>
      )}
      {reporting && <ReportModal kind="writing_comment" id={reporting} onClose={() => setReporting(null)} />}
    </section>
  )
}
