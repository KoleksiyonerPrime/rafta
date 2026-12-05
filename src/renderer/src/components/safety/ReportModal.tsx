import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CheckCircle2, Loader2 } from 'lucide-react'
import Modal from '../Modal'
import { errorKey } from '../../lib/api'
import { REPORT_REASONS, report, type ReportKind, type ReportReason } from '../../lib/safety'

/** Kullanıcı, paylaşım, yorum, yazı veya mesaj şikayeti */
export default function ReportModal({ kind, id, onClose }: { kind: ReportKind; id: string; onClose: () => void }) {
  const { t } = useTranslation()
  const [reason, setReason] = useState<ReportReason | null>(null)
  const [details, setDetails] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function send() {
    if (!reason) return
    setBusy(true); setError(null)
    try { await report(kind, id, reason, details); setDone(true) } catch (e) { setError(t(errorKey(e))) } finally { setBusy(false) }
  }

  return (
    <Modal title={t(`safety.reportTitle.${kind}`)} onClose={onClose}>
      {done ? (
        <div className="flex flex-col items-center gap-3 py-6 text-center">
          <CheckCircle2 size={36} className="text-emerald-400" />
          <p className="font-display text-lg">{t('safety.reportThanks')}</p>
          <p className="text-sm text-muted">{t('safety.reportThanksBody')}</p>
          <button className="btn btn-ghost mt-2" onClick={onClose}>{t('common.close')}</button>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <p className="text-sm text-muted">{t('safety.reportIntro')}</p>
          <div className="flex flex-col gap-1.5">
            {REPORT_REASONS.filter((r) => kind === 'writing' || kind === 'user' || r !== 'copyright').map((r) => (
              <label key={r} className={`flex cursor-pointer items-start gap-3 rounded-xl border px-3.5 py-2.5 transition ${reason === r ? 'border-accent bg-accent/10' : 'border-line/60 hover:border-line'}`}>
                <input type="radio" name="reason" className="mt-1 accent-[var(--color-accent)]" checked={reason === r} onChange={() => setReason(r)} />
                <span>
                  <span className="block text-sm font-medium">{t(`safety.reasons.${r}`)}</span>
                  <span className="block text-xs text-muted">{t(`safety.reasonHints.${r}`)}</span>
                </span>
              </label>
            ))}
          </div>
          <div>
            <label className="label">{t('safety.details')}</label>
            <textarea className="input min-h-20" maxLength={1000} value={details} onChange={(e) => setDetails(e.target.value)} placeholder={t('safety.detailsPlaceholder')} />
          </div>
          {error && <p className="text-sm text-red-300">{error}</p>}
          <div className="flex justify-end gap-2">
            <button className="btn btn-ghost" onClick={onClose}>{t('common.cancel')}</button>
            <button className="btn btn-primary" disabled={!reason || busy} onClick={send}>
              {busy && <Loader2 size={15} className="animate-spin" />}{t('safety.sendReport')}
            </button>
          </div>
        </div>
      )}
    </Modal>
  )
}
