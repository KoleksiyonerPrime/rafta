import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Loader2, Timer } from 'lucide-react'
import Modal from '../Modal'
import WorkCover from '../WorkCover'
import { checkAchievements } from '../../lib/achievements'
import { updateEntry } from '../../lib/library'
import { addReadingSession, clockText, deleteReadingSession, localDay, minutesText, stopReadingSession, type ReadingSession } from '../../lib/reading'
import type { LibraryItem, Work } from '../../lib/types'

const totalOf = (w: Work) => (w.type === 'book' ? w.page_count : w.type === 'series' ? w.episode_count : null)
const unitOf = (w: Work) => (w.type === 'book' ? 'page' : w.type === 'series' ? 'episode' : null)

/** "Şu an kaçıncı sayfadasın?" alanı: ilerleme değiştiyse kütüphaneye yazar */
function ProgressField({ work, value, onChange }: { work: Work; value: string; onChange: (v: string) => void }) {
  const { t } = useTranslation()
  const unit = unitOf(work)
  const total = totalOf(work)
  if (!unit) return null
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium">{t(`reading.where.${unit}`)}</span>
      <div className="flex items-center gap-2">
        <input type="number" inputMode="numeric" min={0} max={total ?? undefined} value={value} onChange={(e) => onChange(e.target.value)}
          className="input w-28 tabular-nums" autoFocus />
        {total ? <span className="text-sm text-muted">/ {total}</span> : null}
      </div>
    </label>
  )
}

async function saveProgress(entry: LibraryItem | null, work: Work, raw: string) {
  if (!entry || !unitOf(work) || raw.trim() === '') return
  const total = totalOf(work)
  const v = Math.max(0, Math.min(total ?? 100000, Math.round(Number(raw) || 0)))
  if (v !== (entry.progress ?? 0)) await updateEntry(entry.id, { progress: v })
}

function Head({ work }: { work: Work | null }) {
  if (!work) return null
  return (
    <div className="mb-5 flex items-center gap-3">
      <div className="w-11 shrink-0"><WorkCover work={work} small /></div>
      <div className="min-w-0">
        <div className="bidi truncate font-medium">{work.title}</div>
        {work.creators[0] && <div className="bidi truncate text-sm text-muted">{work.creators[0]}</div>}
      </div>
    </div>
  )
}

/** Sayacı bitir: süre gösterilir, sayfa sorulur */
export function StopSessionDialog({ session, work, entry, next, onClose, onDone, onGone }: {
  session: ReadingSession
  work: Work | null
  entry: LibraryItem | null
  /** Bitince sayacı başlatılacak eser */
  next: Work | null
  onClose: () => void
  onDone: (next: Work | null) => void
  onGone: () => void
}) {
  const { t, i18n } = useTranslation()
  const [now, setNow] = useState(Date.now())
  const [page, setPage] = useState(String(entry?.progress ?? ''))
  const [busy, setBusy] = useState<'save' | 'discard' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [short, setShort] = useState(false)

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [])
  const elapsed = now - new Date(session.started_at).getTime()

  async function save() {
    setBusy('save')
    setError(null)
    try {
      const s = await stopReadingSession()
      if (work) await saveProgress(entry, work, page)
      checkAchievements()
      if (!s && elapsed < 60_000) { setShort(true); setBusy(null); return }
      if (!s) return onGone()
      onDone(next)
    } catch {
      setError(t('reading.saveFailed'))
      setBusy(null)
    }
  }

  async function discard() {
    setBusy('discard')
    setError(null)
    try {
      await deleteReadingSession(session.id)
      onDone(next)
    } catch {
      setError(t('reading.saveFailed'))
      setBusy(null)
    }
  }

  if (short) {
    return (
      <Modal title={t('reading.stopTitle')} onClose={() => onDone(next)}>
        <p className="text-sm text-muted">{t('reading.tooShort')}</p>
        <div className="mt-5 flex justify-end"><button className="btn btn-primary" onClick={() => onDone(next)}>{t('common.ok')}</button></div>
      </Modal>
    )
  }

  return (
    <Modal title={t('reading.stopTitle')} onClose={onClose}>
      {next && <p className="mb-4 rounded-xl bg-accent/10 px-3 py-2 text-sm">{t('reading.switchHint', { title: next.title })}</p>}
      <Head work={work} />
      <div className="mb-5 flex items-center gap-2.5 rounded-2xl bg-panel-2/70 px-4 py-3">
        <Timer size={20} className="text-accent" />
        <span className="font-display text-3xl font-semibold tabular-nums">{clockText(elapsed)}</span>
        {elapsed >= 600 * 60_000 && <span className="text-xs text-muted">{t('reading.capped', { time: minutesText(600, i18n.language) })}</span>}
      </div>
      {work && <ProgressField work={work} value={page} onChange={setPage} />}
      {error && <p className="mt-3 text-sm text-red-300">{error}</p>}
      <div className="mt-6 flex flex-wrap items-center gap-2">
        <button className="btn btn-ghost text-red-300" onClick={discard} disabled={!!busy}>
          {busy === 'discard' && <Loader2 size={15} className="animate-spin" />}{t('reading.discard')}
        </button>
        <span className="flex-1" />
        <button className="btn btn-ghost" onClick={onClose} disabled={!!busy}>{t('reading.keepGoing')}</button>
        <button className="btn btn-primary" onClick={save} disabled={!!busy}>
          {busy === 'save' && <Loader2 size={15} className="animate-spin" />}{t('reading.saveStop')}
        </button>
      </div>
    </Modal>
  )
}

/** Elle süre ekle (son 30 gün) */
export function ManualSessionDialog({ work, entry, onClose }: { work: Work; entry: LibraryItem | null; onClose: () => void }) {
  const { t } = useTranslation()
  const today = localDay()
  const min = localDay(new Date(Date.now() - 30 * 86400_000))
  const [day, setDay] = useState(today)
  const [hours, setHours] = useState('0')
  const [mins, setMins] = useState('30')
  const [page, setPage] = useState(String(entry?.progress ?? ''))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const total = (Number(hours) || 0) * 60 + (Number(mins) || 0)
  const valid = total >= 1 && total <= 600 && day >= min && day <= today

  async function save() {
    if (!valid) return
    setBusy(true)
    setError(null)
    try {
      await addReadingSession(work.id, day, Math.round(total))
      await saveProgress(entry, work, page)
      checkAchievements()
      onClose()
    } catch (e) {
      const msg = (e as { message?: string })?.message ?? ''
      setError(t(msg.includes('too many minutes') ? 'reading.dayFull' : 'reading.saveFailed'))
      setBusy(false)
    }
  }

  return (
    <Modal title={t('reading.manualTitle')} onClose={onClose}>
      <Head work={work} />
      <div className="flex flex-col gap-4">
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium">{t('reading.day')}</span>
          <input type="date" className="input w-44" min={min} max={today} value={day} onChange={(e) => setDay(e.target.value)} />
        </label>
        <div>
          <span className="mb-1.5 block text-sm font-medium">{t('reading.duration')}</span>
          <div className="flex items-center gap-2 text-sm">
            <input type="number" min={0} max={10} className="input w-20 tabular-nums" value={hours} onChange={(e) => setHours(e.target.value)} aria-label={t('reading.hours')} />
            <span className="text-muted">{t('reading.hours')}</span>
            <input type="number" min={0} max={59} className="input w-20 tabular-nums" value={mins} onChange={(e) => setMins(e.target.value)} aria-label={t('reading.minutes')} />
            <span className="text-muted">{t('reading.minutes')}</span>
          </div>
          {total > 600 && <p className="mt-1.5 text-xs text-red-300">{t('reading.tooLong')}</p>}
        </div>
        <ProgressField work={work} value={page} onChange={setPage} />
        <p className="text-xs text-muted">{t('reading.manualHint')}</p>
      </div>
      {error && <p className="mt-3 text-sm text-red-300">{error}</p>}
      <div className="mt-6 flex justify-end gap-2">
        <button className="btn btn-ghost" onClick={onClose} disabled={busy}>{t('common.cancel')}</button>
        <button className="btn btn-primary" onClick={save} disabled={busy || !valid}>
          {busy && <Loader2 size={15} className="animate-spin" />}{t('common.save')}
        </button>
      </div>
    </Modal>
  )
}
