import { useCallback, useEffect, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, Check, ExternalLink, Flag, Loader2, Trash2, X } from 'lucide-react'
import Avatar from '../components/Avatar'
import { adminReports, handleReport, type AdminReport } from '../lib/safety'
import { isAppAdmin } from '../lib/library'
import { errorKey } from '../lib/api'
import { timeAgo } from '../lib/time'

/** Yönetici: şikayetleri incele, içeriği kaldır ya da kapat */
export default function AdminReportsPage() {
  const { t, i18n } = useTranslation()
  const [admin, setAdmin] = useState<boolean | null>(null)
  const [filter, setFilter] = useState<'open' | 'all'>('open')
  const [items, setItems] = useState<AdminReport[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => { isAppAdmin().then(setAdmin).catch(() => setAdmin(false)) }, [])
  const load = useCallback(() => {
    setItems(null)
    adminReports(filter).then(setItems).catch((e) => { setError(t(errorKey(e))); setItems([]) })
  }, [filter, t])
  useEffect(() => { if (admin) load() }, [admin, load])

  if (admin === false) return <Navigate to="/settings" replace />
  if (admin === null) return <div className="grid h-full place-items-center"><Loader2 className="animate-spin text-muted" /></div>

  async function act(r: AdminReport, action: 'dismiss' | 'resolve' | 'remove') {
    if (action === 'remove' && !confirm(t('safety.admin.removeConfirm'))) return
    setBusy(r.id); setError(null)
    try { await handleReport(r.id, action); load() } catch (e) { setError(t(errorKey(e))) } finally { setBusy(null) }
  }

  const linkOf = (r: AdminReport): string | null => {
    if (r.post_id) return `/post/${r.post_id}`
    if (r.writing_id) return r.chapter_id ? `/read/${r.writing_id}/${r.chapter_id}` : `/read/${r.writing_id}`
    if (r.target_kind === 'user' && r.target_user) return `/u/${r.target_user.username}`
    return null
  }

  return (
    <div className="mx-auto max-w-4xl p-8">
      <Link to="/settings" className="mb-6 flex w-fit items-center gap-1.5 text-sm text-muted hover:text-text"><ArrowLeft size={16} />{t('nav.settings')}</Link>
      <div className="mb-6 flex items-center gap-3">
        <Flag className="text-accent" />
        <h1 className="text-3xl tracking-tight">{t('safety.admin.title')}</h1>
        <div className="ml-auto flex gap-1 rounded-full bg-panel-2/70 p-1 text-xs">
          {(['open', 'all'] as const).map((f) => (
            <button key={f} onClick={() => setFilter(f)}
              className={`rounded-full px-3 py-1 transition ${filter === f ? 'bg-accent text-white' : 'text-muted hover:text-text'}`}>{t(`safety.admin.${f}`)}</button>
          ))}
        </div>
      </div>
      {error && <p className="mb-4 rounded-xl bg-red-500/10 px-4 py-2.5 text-sm text-red-300">{error}</p>}
      {items === null ? (
        <div className="grid place-items-center py-16"><Loader2 className="animate-spin text-muted" /></div>
      ) : !items.length ? (
        <div className="card py-12 text-center text-muted">{t('safety.admin.empty')}</div>
      ) : (
        <div className="flex flex-col gap-3">
          {items.map((r) => {
            const link = linkOf(r)
            return (
              <div key={r.id} className="card">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="rounded-full bg-accent/15 px-2 py-0.5 font-semibold text-accent">{t(`safety.kinds.${r.target_kind}`)}</span>
                  <span className="rounded-full bg-red-500/15 px-2 py-0.5 font-semibold text-red-300">{t(`safety.reasons.${r.reason}`)}</span>
                  {r.same_target > 1 && <span className="rounded-full bg-amber-400/15 px-2 py-0.5 font-semibold text-amber-200">{t('safety.admin.sameTarget', { count: r.same_target })}</span>}
                  {r.status !== 'open' && <span className="rounded-full bg-panel-2 px-2 py-0.5 text-muted">{t(`safety.admin.status.${r.status}`)}</span>}
                  {!r.exists && <span className="text-muted">· {t('safety.admin.gone')}</span>}
                  <span className="ml-auto text-muted">{timeAgo(r.created_at, i18n.language)}</span>
                </div>
                <div className="mt-3 flex items-center gap-2 text-sm">
                  {r.target_user && (
                    <Link to={`/u/${r.target_user.username}`} className="flex items-center gap-2 hover:text-accent">
                      <Avatar profile={r.target_user} size="sm" /><span className="font-medium"><bdi>{r.target_user.display_name}</bdi></span>
                      <span className="text-muted">@{r.target_user.username}</span>
                    </Link>
                  )}
                  {link && <Link to={link} className="ml-auto flex items-center gap-1 text-xs text-accent hover:underline">{t('safety.admin.open')}<ExternalLink size={11} /></Link>}
                </div>
                {r.snapshot && <blockquote className="mt-3 whitespace-pre-line rounded-xl border-l-2 border-line bg-panel-2/50 px-3 py-2 text-sm"><bdi>{r.snapshot}</bdi></blockquote>}
                {r.details && <p className="mt-2 text-sm text-muted"><span className="font-medium text-text">{t('safety.admin.note')}:</span> <bdi>{r.details}</bdi></p>}
                <div className="mt-2 text-xs text-muted">{t('safety.admin.by', { name: r.reporter?.username ?? '?' })}</div>
                {r.status === 'open' && (
                  <div className="mt-4 flex flex-wrap gap-2">
                    {r.exists && r.target_kind !== 'user' && (
                      <button className="btn bg-red-500/90 py-1.5 text-xs text-white hover:bg-red-500" disabled={busy === r.id} onClick={() => act(r, 'remove')}>
                        <Trash2 size={13} />{t('safety.admin.remove')}
                      </button>
                    )}
                    <button className="btn btn-ghost py-1.5 text-xs" disabled={busy === r.id} onClick={() => act(r, 'resolve')}><Check size={13} />{t('safety.admin.resolve')}</button>
                    <button className="btn btn-ghost py-1.5 text-xs" disabled={busy === r.id} onClick={() => act(r, 'dismiss')}><X size={13} />{t('safety.admin.dismiss')}</button>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
