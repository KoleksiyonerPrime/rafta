import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ClockPlus, Loader2, Square, Timer } from 'lucide-react'
import WorkCover from '../WorkCover'
import { clockText } from '../../lib/reading'
import type { Work } from '../../lib/types'
import { useReading, useReadingOptional } from './ReadingProvider'

function useClock(since: string | null): number {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    if (!since) return
    setNow(Date.now())
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [since])
  return since ? now - new Date(since).getTime() : 0
}

/** Kenar çubuğunda çalışan sayaç kartı */
export function SidebarReading() {
  const { t } = useTranslation()
  const r = useReadingOptional()
  const ms = useClock(r?.running?.started_at ?? null)
  if (!r?.running) return null
  const w = r.runningWork
  return (
    <div className="mt-4 flex items-center gap-2.5 rounded-2xl border border-accent/30 bg-accent/[.07] p-2.5" data-testid="reading-timer">
      {w ? <div className="w-8 shrink-0"><WorkCover work={w} small /></div> : <Timer size={18} className="shrink-0 text-accent" />}
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-accent"><Timer size={11} />{t('reading.running')}</div>
        <div className="bidi truncate text-xs text-muted">{w?.title ?? ''}</div>
        <div className="font-display text-lg font-semibold leading-tight tabular-nums">{clockText(ms)}</div>
      </div>
      <button onClick={r.requestStop} title={t('reading.stop')}
        className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-accent text-white shadow transition hover:brightness-110">
        <Square size={13} fill="currentColor" />
      </button>
    </div>
  )
}

/** Telefonda: alt sekmelerin üstünde küçük sayaç hapı */
export function PhoneReadingPill() {
  const { t } = useTranslation()
  const r = useReadingOptional()
  const ms = useClock(r?.running?.started_at ?? null)
  if (!r?.running) return null
  return (
    <button onClick={r.requestStop} className="fixed bottom-3 left-3 z-30 flex items-center gap-2 rounded-full border border-accent/40 bg-panel/95 py-1.5 pl-3 pr-1.5 text-sm shadow-lg backdrop-blur"
      title={t('reading.stop')}>
      <Timer size={15} className="text-accent" />
      <span className="font-semibold tabular-nums">{clockText(ms)}</span>
      <span className="grid h-7 w-7 place-items-center rounded-full bg-accent text-white"><Square size={11} fill="currentColor" /></span>
    </button>
  )
}

/** Okuyorum satırı: sayaç başlat / durdur + elle süre ekle (yalnızca kitaplar) */
export function RowReadingButtons({ work }: { work: Work }) {
  const { t } = useTranslation()
  const r = useReading()
  const mine = r.running?.work_id === work.id
  const ms = useClock(mine ? r.running!.started_at : null)
  if (work.type !== 'book') return null
  return (
    <div className="flex items-center gap-1">
      {mine ? (
        <button onClick={r.requestStop} className="btn btn-primary py-1.5 text-sm tabular-nums" title={t('reading.stop')}>
          <Square size={12} fill="currentColor" />{clockText(ms)}
        </button>
      ) : (
        <button onClick={() => r.start(work)} disabled={r.busy} className="btn btn-ghost py-1.5 text-sm" title={t('reading.startHint')}>
          {r.busy ? <Loader2 size={15} className="animate-spin" /> : <Timer size={15} />}{t('reading.start')}
        </button>
      )}
      <button onClick={() => r.openManual(work)} title={t('reading.manualTitle')}
        className="grid h-8 w-8 place-items-center rounded-full text-muted transition hover:bg-panel-2 hover:text-text">
        <ClockPlus size={16} />
      </button>
    </div>
  )
}
