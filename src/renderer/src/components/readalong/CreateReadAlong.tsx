import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { BookOpen, CalendarDays, Loader2, Plus, Search, Trash2 } from 'lucide-react'
import Modal from '../Modal'
import WorkCover from '../WorkCover'
import WorkPicker from '../WorkPicker'
import { supabase } from '../../lib/supabase'
import { useLibraryActions } from '../LibraryActions'
import {
  createReadAlong, defaultUnit, evenStops, localDate, raErrorKey, scheduleStops, setStops,
  type RaContext, type RaUnit, type ReadAlong, type StopDraft
} from '../../lib/readalong'
import type { Work } from '../../lib/types'

interface Chapter { title: string }

/** Rafta yazısıysa yayınlanmış bölümleri getir (durak = bölüm) */
async function writingChapters(workId: string): Promise<Chapter[] | null> {
  const { data } = await supabase.from('writings').select('id').eq('work_id', workId).maybeSingle()
  if (!data) return null
  const { data: w } = await supabase.rpc('get_writing', { w: (data as { id: string }).id })
  const list = ((w as { chapter_list?: { title: string; published_at: string | null }[] } | null)?.chapter_list ?? [])
    .filter((c) => c.published_at)
  return list.map((c) => ({ title: c.title }))
}

function labelFor(t: TFunction, unit: RaUnit, from: number, to: number, n: number, chapters?: Chapter[] | null): string {
  if (chapters && unit === 'chapter') {
    if (from === to) return chapters[from - 1]?.title?.trim() || t('readalong.label.chapter', { n: from })
    return t('readalong.label.chapters', { from, to })
  }
  switch (unit) {
    case 'page': return t('readalong.label.pages', { from, to })
    case 'chapter': return from === to ? t('readalong.label.chapter', { n: from }) : t('readalong.label.chapters', { from, to })
    case 'episode': return from === to ? t('readalong.label.episode', { n: from }) : t('readalong.label.episodes', { from, to })
    default: return t('readalong.label.minutes', { from: from - 1, to })
  }
}

const STEP_DEFAULT: Record<RaUnit, number> = { page: 50, chapter: 1, episode: 2, minute: 45 }
const TOTAL_DEFAULT: Record<RaUnit, number> = { page: 300, chapter: 10, episode: 10, minute: 120 }

/**
 * Birlikte okuma başlat ya da kalan durakları düzenle.
 * Yeni: eser seç → birim ve toplamdan eşit duraklar üret → istersen tek tek düzenle → istersen tarih koy.
 */
export default function CreateReadAlong({ ctx, defaultWork, existing, onDone, onClose }: {
  ctx: RaContext
  defaultWork?: Work | null
  /** Düzenleme: açık durak ve sonrası */
  existing?: ReadAlong
  onDone: (id: string) => void
  onClose: () => void
}) {
  const { t, i18n } = useTranslation()
  const { myEntries } = useLibraryActions()
  const editing = !!existing
  const [work, setWork] = useState<Work | null>(defaultWork ?? null)
  const [picking, setPicking] = useState(false)
  const [chapters, setChapters] = useState<Chapter[] | null>(null)
  const [unit, setUnit] = useState<RaUnit>(existing?.unit ?? 'page')
  const [total, setTotal] = useState(0)
  const [step, setStep] = useState(STEP_DEFAULT.page)
  const [stops, setStopsDraft] = useState<StopDraft[]>(() =>
    existing ? existing.stops.filter((s) => s.idx >= existing.current_stop).map((s) => ({ label: s.label, end_at: s.end_at, due_on: s.due_on })) : [])
  const [custom, setCustom] = useState(editing)
  const [tempo, setTempo] = useState(false)
  const [days, setDays] = useState(3)
  const [startDay, setStartDay] = useState(localDate(new Date()))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Kütüphanemde okuduğum / okuyacağım eserler: hızlı seçim
  const suggestions = useMemo(() => [...myEntries.values()]
    .filter((e) => e.work && e.work.type !== 'game' && (e.status === 'in_progress' || e.status === 'planned'))
    .sort((a, b) => (a.status === b.status ? 0 : a.status === 'in_progress' ? -1 : 1))
    .slice(0, 6).map((e) => e.work!) as Work[], [myEntries])

  // Eser değişince birimi ve toplamı ayarla
  useEffect(() => {
    if (!work || editing) return
    let live = true
    setChapters(null)
    writingChapters(work.id).then((ch) => {
      if (!live) return
      setChapters(ch)
      const u = defaultUnit(work.type, !!ch)
      setUnit(u)
      setStep(STEP_DEFAULT[u])
      setTotal(ch ? Math.max(1, ch.length) : u === 'page' ? work.page_count ?? TOTAL_DEFAULT.page : u === 'episode' ? work.episode_count ?? TOTAL_DEFAULT.episode : TOTAL_DEFAULT[u])
      setCustom(false)
    }).catch(() => {})
    return () => { live = false }
  }, [work, editing])

  // Otomatik duraklar (elle düzenlenmediyse)
  useEffect(() => {
    if (custom || editing || !work || total < 1) return
    setStopsDraft(evenStops(total, step, unit, (from, to, n) => labelFor(t, unit, from, to, n, chapters)))
  }, [custom, editing, work, total, step, unit, chapters, t])

  const finalStops = tempo ? scheduleStops(stops, new Date(startDay + 'T00:00'), days) : stops
  const lastDue = finalStops[finalStops.length - 1]?.due_on

  function edit(i: number, patch: Partial<StopDraft>) {
    setCustom(true)
    setStopsDraft((list) => list.map((s, k) => (k === i ? { ...s, ...patch } : s)))
  }

  async function submit() {
    if (!stops.length) return
    setBusy(true); setError(null)
    try {
      const clean = finalStops.map((s) => ({ label: s.label.trim() || '—', end_at: Math.max(0, Math.round(s.end_at)), due_on: s.due_on || null }))
      if (existing) { await setStops(existing.id, clean); onDone(existing.id) }
      else onDone(await createReadAlong(ctx, work!.id, unit, clean))
    } catch (e) { setError(t(raErrorKey(e))) }
    setBusy(false)
  }

  const units: RaUnit[] = ['page', 'chapter', 'episode', 'minute']

  return (
    <Modal title={t(editing ? 'readalong.editStops' : 'readalong.start')} onClose={onClose} wide>
      {!editing && (
        <section className="mb-5">
          <div className="mb-2 text-sm font-medium">{t('readalong.whatTogether')}</div>
          {work ? (
            <div className="flex items-center gap-3 rounded-xl bg-panel-2/60 p-2.5">
              <div className="w-11 shrink-0"><WorkCover work={work} small /></div>
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium"><bdi>{work.title}</bdi></div>
                <div className="truncate text-xs text-muted">{chapters ? t('readalong.raftaWriting', { n: chapters.length }) : `${t(`type.${work.type}`)}${work.creators[0] ? ` · ${work.creators[0]}` : ''}`}</div>
              </div>
              <button className="btn btn-ghost text-sm" onClick={() => setPicking(true)}>{t('readalong.change')}</button>
            </div>
          ) : (
            <>
              {suggestions.length > 0 && (
                <div className="mb-2 grid grid-cols-3 gap-2 sm:grid-cols-6">
                  {suggestions.map((w) => (
                    <button key={w.id} onClick={() => setWork(w)} title={w.title} className="rounded-lg p-1 text-left transition hover:bg-panel-2">
                      <WorkCover work={w} small />
                      <div className="mt-1 line-clamp-2 text-[11px] leading-tight text-muted"><bdi>{w.title}</bdi></div>
                    </button>
                  ))}
                </div>
              )}
              <button className="btn btn-ghost w-full justify-center" onClick={() => setPicking(true)} data-testid="ra-pick-work"><Search size={15} />{t('readalong.searchWork')}</button>
            </>
          )}
        </section>
      )}

      {(work || editing) && (
        <>
          {!editing && (
            <section className="mb-4 grid gap-3 sm:grid-cols-3">
              <label className="text-sm">
                <span className="mb-1 block text-muted">{t('readalong.unitLabel')}</span>
                <select className="input" value={unit} disabled={!!chapters}
                  onChange={(e) => { const u = e.target.value as RaUnit; setUnit(u); setStep(STEP_DEFAULT[u]); setTotal(TOTAL_DEFAULT[u]); setCustom(false) }}>
                  {units.map((u) => <option key={u} value={u}>{t(`readalong.unit.${u}`)}</option>)}
                </select>
              </label>
              <label className="text-sm">
                <span className="mb-1 block text-muted">{t(`readalong.total.${unit}`)}</span>
                <input className="input" type="number" min={1} max={100000} value={total || ''} disabled={!!chapters}
                  onChange={(e) => { setTotal(Math.max(0, Math.min(100000, Number(e.target.value) || 0))); setCustom(false) }} />
              </label>
              <label className="text-sm">
                <span className="mb-1 block text-muted">{t(`readalong.step.${unit}`)}</span>
                <input className="input" type="number" min={1} max={100000} value={step || ''}
                  onChange={(e) => { setStep(Math.max(1, Number(e.target.value) || 1)); setCustom(false) }} />
              </label>
            </section>
          )}

          <section className="mb-4">
            <div className="mb-2 flex items-center justify-between text-sm">
              <span className="font-medium">{t('readalong.stopsCount', { count: stops.length })}</span>
              {custom && !editing && <button className="text-xs text-accent hover:underline" onClick={() => setCustom(false)}>{t('readalong.resetStops')}</button>}
            </div>
            <div className="max-h-64 space-y-1.5 overflow-y-auto pr-1" data-testid="ra-stops">
              {finalStops.map((s, i) => (
                <div key={i} className="flex items-center gap-2">
                  <span className="w-6 shrink-0 text-right text-xs tabular-nums text-muted">{(existing ? existing.current_stop : 1) + i}</span>
                  <input className="input flex-1 py-1.5 text-sm" value={s.label} maxLength={80} onChange={(e) => edit(i, { label: e.target.value })} />
                  <input className="input w-20 py-1.5 text-sm tabular-nums" type="number" min={0} value={s.end_at} title={t('readalong.endAt')}
                    onChange={(e) => edit(i, { end_at: Number(e.target.value) || 0 })} />
                  {!tempo && editing && (
                    <input className="input w-36 py-1.5 text-sm" type="date" value={s.due_on ?? ''} onChange={(e) => edit(i, { due_on: e.target.value || null })} />
                  )}
                  {tempo && <span className="w-20 shrink-0 text-xs text-muted">{s.due_on ? new Date(s.due_on + 'T00:00').toLocaleDateString(i18n.language, { day: 'numeric', month: 'short' }) : ''}</span>}
                  <button className="rounded p-1 text-muted hover:text-red-300 disabled:opacity-30" disabled={stops.length <= 1}
                    onClick={() => { setCustom(true); setStopsDraft((l) => l.filter((_, k) => k !== i)) }} title={t('common.remove')}><Trash2 size={14} /></button>
                </div>
              ))}
            </div>
            {stops.length < 200 && (
              <button className="mt-2 flex items-center gap-1 text-xs text-accent hover:underline"
                onClick={() => { setCustom(true); const last = stops[stops.length - 1]; setStopsDraft((l) => [...l, { label: t('readalong.newStop', { n: l.length + 1 }), end_at: (last?.end_at ?? 0) + (step || 1) }]) }}>
                <Plus size={13} />{t('readalong.addStop')}
              </button>
            )}
          </section>

          <section className="mb-2 rounded-xl bg-panel-2/60 p-3">
            <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
              <input type="checkbox" checked={tempo} onChange={(e) => setTempo(e.target.checked)} />
              <CalendarDays size={15} className="text-accent" />{t('readalong.tempo')}
            </label>
            {tempo && (
              <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-muted">
                <span>{t('readalong.tempoFrom')}</span>
                <input className="input w-40 py-1.5" type="date" value={startDay} onChange={(e) => setStartDay(e.target.value || localDate(new Date()))} />
                <span>{t('readalong.tempoEvery')}</span>
                <input className="input w-16 py-1.5" type="number" min={1} max={60} value={days} onChange={(e) => setDays(Math.max(1, Math.min(60, Number(e.target.value) || 1)))} />
                <span>{t('readalong.tempoDays')}</span>
                {lastDue && <span className="w-full text-xs">{t('readalong.tempoEnds', { date: new Date(lastDue + 'T00:00').toLocaleDateString(i18n.language, { day: 'numeric', month: 'long', year: 'numeric' }) })}</span>}
              </div>
            )}
          </section>
        </>
      )}

      {error && <p className="mt-3 rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p>}
      <div className="mt-4 flex justify-end gap-2">
        <button className="btn btn-ghost" onClick={onClose}>{t('common.cancel')}</button>
        <button className="btn btn-primary" disabled={busy || !stops.length || (!editing && !work)} onClick={submit} data-testid="ra-create">
          {busy ? <Loader2 size={15} className="animate-spin" /> : <BookOpen size={15} />}{t(editing ? 'common.save' : 'readalong.startButton')}
        </button>
      </div>
      {picking && <WorkPicker onPick={(w) => { setWork(w); setPicking(false) }} onClose={() => setPicking(false)} />}
    </Modal>
  )
}
