import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Flag, ImagePlus, Loader2, ShieldAlert, Undo2 } from 'lucide-react'
import WorkCover from './WorkCover'
import { useAuth } from '../lib/auth'
import { errorKey } from '../lib/api'
import { hideCover } from '../lib/coverPrefs'
import {
  coverUploadStatus, isAppAdmin, moderateCover, removeCommunityCover, reportCover, uploadCommunityCover,
  type CoverReportReason, type CoverUploadStatus
} from '../lib/library'
import type { Work } from '../lib/types'

const REASONS: CoverReportReason[] = ['inappropriate', 'wrong', 'low_quality']

/**
 * Eser kapağı; kapak yoksa şartları sağlayan herkes topluluk kapağı ekleyebilir.
 * Topluluk kapakları bildirilebilir (yeterli bildirimde kendiliğinden kalkar),
 * yöneticiler anında kaldırabilir.
 */
export default function CoverUpload({ work, className = '' }: { work: Work; className?: string }) {
  const { t } = useTranslation()
  const { profile } = useAuth()
  const input = useRef<HTMLInputElement>(null)
  const [cover, setCover] = useState(work.cover_url)
  const [coverBy, setCoverBy] = useState(work.cover_by ?? null)
  const [status, setStatus] = useState<CoverUploadStatus | null>(null)
  const [admin, setAdmin] = useState(false)
  const [reporting, setReporting] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const mine = !!profile && coverBy === profile.id
  const community = !!cover && !!coverBy
  const canUpload = (!cover || mine) && status?.allowed === true

  useEffect(() => {
    if (!cover || mine) coverUploadStatus().then(setStatus).catch(() => setStatus(null))
    if (community) isAppAdmin().then(setAdmin)
  }, [cover, mine, community])

  async function run(fn: () => Promise<void>) {
    setBusy(true)
    setError(null)
    try { await fn() } catch (e) { setError(t(errorKey(e))) } finally { setBusy(false) }
  }

  const pick = (file: File | undefined) => file && run(async () => {
    try {
      setCover(await uploadCommunityCover(work.id, file))
      setCoverBy(profile?.id ?? null)
    } finally {
      if (input.current) input.current.value = ''
    }
  })

  const report = (reason: CoverReportReason) => run(async () => {
    const removed = await reportCover(work.id, reason)
    hideCover(cover!) // bildiren kişi için hemen gizle
    setReporting(false)
    if (removed) { setCover(null); setCoverBy(null) }
    setNotice(removed ? t('cover.reportRemoved') : t('cover.reported'))
  })

  const moderate = (ban: boolean) => {
    if (!confirm(ban ? t('cover.banConfirm') : t('cover.moderateConfirm'))) return
    run(async () => { await moderateCover(work.id, ban); setCover(null); setCoverBy(null); setNotice(t('cover.moderated')) })
  }

  return (
    <div>
      <div className="group relative">
        <WorkCover key={cover ?? 'none'} work={{ ...work, cover_url: cover, cover_by: coverBy }} className={className} />
        {canUpload && (
          <button type="button" disabled={busy} onClick={() => input.current?.click()}
            className={`absolute inset-0 flex flex-col items-center justify-center gap-1.5 rounded-xl text-xs font-medium transition
              ${cover ? 'bg-black/60 text-white opacity-0 group-hover:opacity-100' : 'border-2 border-dashed border-accent/50 bg-panel-2 text-accent hover:border-accent'}`}>
            {busy ? <Loader2 size={20} className="animate-spin" /> : <ImagePlus size={20} />}
            {cover ? t('cover.change') : t('cover.add')}
          </button>
        )}
        <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
      </div>

      {!cover && status?.allowed === true && <p className="mt-1.5 text-[11px] leading-snug text-muted">{t('cover.hint')}</p>}
      {!cover && status && !status.allowed && <p className="mt-1.5 text-[11px] leading-snug text-muted">{t(`cover.notAllowed.${status.reason}`)}</p>}

      {community && (
        <div className="mt-1.5 text-[11px] text-muted">
          <div className="flex items-center gap-1">
            {mine ? t('cover.byYou') : t('cover.community')}
            {mine && <button type="button" onClick={() => run(async () => { await removeCommunityCover(work.id); setCover(null); setCoverBy(null) })} disabled={busy} className="ml-auto flex items-center gap-0.5 hover:text-red-300"><Undo2 size={11} />{t('cover.remove')}</button>}
            {!mine && !reporting && <button type="button" onClick={() => setReporting(true)} className="ml-auto flex items-center gap-0.5 hover:text-red-300"><Flag size={11} />{t('cover.report')}</button>}
          </div>
          {reporting && (
            <div className="mt-1.5 flex flex-col gap-1 rounded-lg border border-line bg-panel-2 p-1.5">
              <span className="px-1 text-muted">{t('cover.reportWhy')}</span>
              {REASONS.map((r) => (
                <button key={r} type="button" disabled={busy} onClick={() => report(r)}
                  className="rounded-md px-2 py-1 text-left text-text hover:bg-panel">{t(`cover.reasons.${r}`)}</button>
              ))}
              <button type="button" onClick={() => setReporting(false)} className="px-2 py-0.5 text-left hover:text-text">{t('common.cancel')}</button>
            </div>
          )}
          {admin && !mine && (
            <div className="mt-1.5 flex flex-col gap-1 rounded-lg border border-red-500/30 bg-red-500/5 p-1.5">
              <span className="flex items-center gap-1 px-1 text-red-300"><ShieldAlert size={11} />{t('cover.admin')}</span>
              <button type="button" disabled={busy} onClick={() => moderate(false)} className="rounded-md px-2 py-1 text-left text-text hover:bg-panel">{t('cover.moderate')}</button>
              <button type="button" disabled={busy} onClick={() => moderate(true)} className="rounded-md px-2 py-1 text-left text-red-300 hover:bg-panel">{t('cover.moderateBan')}</button>
            </div>
          )}
        </div>
      )}
      {notice && <p className="mt-1.5 text-[11px] text-accent-2">{notice}</p>}
      {error && <p className="mt-1.5 text-[11px] text-red-300">{error}</p>}
    </div>
  )
}
