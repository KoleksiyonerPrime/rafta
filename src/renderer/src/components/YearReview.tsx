import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronLeft, ChevronRight, Copy, Download, Loader2, X } from 'lucide-react'
import WorkCover from './WorkCover'
import { busiestMonth, getYearReview, persona, totalDone, type YearReview } from '../lib/yearReview'
import { renderYearImage } from '../lib/yearImage'
import { copyImage, downloadBlob } from '../lib/quoteImage'
import { languageName } from '../lib/languages'

const PERSONA_EMOJI: Record<string, string> = {
  bookworm: '📚', reader: '📖', binger: '📺', serieslover: '🍿', cinephile: '🎬', moviegoer: '🎟️', gamer: '🎮', omnivore: '🌈', globetrotter: '🌍', none: '🌱'
}

/** "Rafta Yılın": hikâye tarzı kaydırmalı yıllık özet */
export default function YearReviewStory({ userId, name, username, year, onClose }: {
  userId: string
  name: string
  username: string
  year: number
  onClose: () => void
}) {
  const { t, i18n } = useTranslation()
  const [data, setData] = useState<YearReview | null>(null)
  const [error, setError] = useState(false)
  const [i, setI] = useState(0)
  const [shareState, setShareState] = useState<'saved' | 'copied' | 'busy' | null>(null)

  useEffect(() => { getYearReview(userId, year).then(setData).catch(() => setError(true)) }, [userId, year])

  const months = useMemo(
    () => Array.from({ length: 12 }, (_, m) => new Intl.DateTimeFormat(i18n.language, { month: 'long' }).format(new Date(2024, m, 1))),
    [i18n.language]
  )
  const fmt = (n: number) => new Intl.NumberFormat(i18n.language).format(n)

  const slides: ReactNode[] = useMemo(() => {
    if (!data || !data.can_view) return []
    const r = data
    const p = persona(r)
    const out: ReactNode[] = []
    out.push(
      <Slide key="intro">
        <div className="text-sm uppercase tracking-[0.3em] text-muted">{t('wrapped.intro')}</div>
        <div className="my-4 bg-gradient-to-r from-accent to-accent-2 bg-clip-text text-[7rem] font-extrabold leading-none text-transparent">{r.year}</div>
        <div className="text-xl">{t('wrapped.hello', { name })}</div>
      </Slide>
    )
    if (totalDone(r) === 0) {
      out.push(<Slide key="empty"><div className="text-5xl">🌱</div><p className="mt-4 max-w-sm text-lg">{t('wrapped.empty')}</p></Slide>)
      return out
    }
    out.push(
      <Slide key="counts">
        <p className="mb-8 text-lg text-muted">{t('wrapped.countsTitle')}</p>
        <div className="flex gap-10">
          {(['book', 'movie', 'series', 'game'] as const).filter((k) => k !== 'game' || (r.counts.game ?? 0) > 0).map((k) => (
            <div key={k}>
              <div className="text-6xl font-extrabold tabular-nums">{r.counts[k] ?? 0}</div>
              <div className="mt-1 text-sm text-muted">{t(`typePlural.${k}`)}</div>
            </div>
          ))}
        </div>
      </Slide>
    )
    if ((r.hours ?? 0) > 0) {
      out.push(
        <Slide key="hours">
          <div className="text-6xl font-extrabold tabular-nums text-accent">{fmt(r.hours!)}</div>
          <div className="mt-1 text-lg">{t('wrapped.hours')}</div>
          {(r.full_completions ?? 0) > 0 && <div className="text-sm text-muted">🏆 {t('wrapped.hoursFun', { count: r.full_completions })}</div>}
        </Slide>
      )
    }
    if (r.pages > 0 || r.episodes > 0) {
      out.push(
        <Slide key="volume">
          {r.pages > 0 && (
            <div className="mb-8">
              <div className="text-6xl font-extrabold tabular-nums text-accent">{fmt(r.pages)}</div>
              <div className="mt-1 text-lg">{t('wrapped.pages')}</div>
              <div className="text-sm text-muted">{t('wrapped.pagesFun', { cm: fmt(Math.round(r.pages * 0.01)) })}</div>
            </div>
          )}
          {r.episodes > 0 && (
            <div>
              <div className="text-6xl font-extrabold tabular-nums text-accent-2">{fmt(r.episodes)}</div>
              <div className="mt-1 text-lg">{t('wrapped.episodes')}</div>
              <div className="text-sm text-muted">{t('wrapped.episodesFun', { hours: fmt(Math.round(r.episodes * 0.75)) })}</div>
            </div>
          )}
        </Slide>
      )
    }
    const bm = busiestMonth(r)
    if (bm >= 0) {
      const max = Math.max(...r.months)
      out.push(
        <Slide key="months">
          <p className="text-lg text-muted">{t('wrapped.busiest')}</p>
          <div className="mb-8 mt-2 text-5xl font-extrabold capitalize">{months[bm]}</div>
          <div className="flex h-40 w-full max-w-md items-end gap-1.5">
            {r.months.map((n, m) => (
              <div key={m} className="flex flex-1 flex-col items-center gap-1">
                <div className={`w-full rounded-md ${m === bm ? 'bg-accent' : 'bg-accent/30'}`} style={{ height: `${Math.max(4, (n / max) * 140)}px` }} />
                <span className="text-[10px] uppercase text-muted">{months[m].slice(0, 1)}</span>
              </div>
            ))}
          </div>
        </Slide>
      )
    }
    if (r.top_creator) {
      out.push(
        <Slide key="creator">
          <p className="text-lg text-muted">{t('wrapped.creatorTitle')}</p>
          <div className="bidi my-4 text-5xl font-extrabold">{r.top_creator.name}</div>
          <p className="text-muted">{t('wrapped.creatorCount', { count: r.top_creator.count })}</p>
        </Slide>
      )
    }
    if (r.top_rated.length > 0) {
      out.push(
        <Slide key="top">
          <p className="mb-6 text-lg text-muted">{t('wrapped.topRated')}</p>
          <div className="flex items-end justify-center gap-4">
            {r.top_rated.slice(0, 3).map((w, k) => (
              <div key={w.id} className={k === 0 ? 'w-36' : 'w-28'}>
                <WorkCover work={w} className="shadow-2xl shadow-black/50" />
                <div className="bidi mt-2 truncate text-sm font-medium">{w.title}</div>
                <div className="text-xs text-amber-300">★ {w.rating}/10</div>
              </div>
            ))}
          </div>
        </Slide>
      )
    }
    if (r.language_count >= 2) {
      out.push(
        <Slide key="langs">
          <p className="text-lg text-muted">{t('wrapped.langsTitle')}</p>
          <div className="my-4 text-6xl font-extrabold text-accent-2">{t('wrapped.langsCount', { count: r.language_count })}</div>
          <div className="flex max-w-md flex-wrap justify-center gap-2">
            {r.languages.map((l) => (
              <span key={l.lang} className="rounded-full bg-panel-2 px-3 py-1 text-sm">{languageName(l.lang, i18n.language)} · {l.count}</span>
            ))}
          </div>
        </Slide>
      )
    }
    out.push(
      <Slide key="persona">
        <p className="text-lg text-muted">{t('wrapped.personaTitle')}</p>
        <div className="my-4 text-7xl">{PERSONA_EMOJI[p]}</div>
        <div className="text-4xl font-extrabold">{t(`wrapped.persona.${p}.name`)}</div>
        <p className="mt-3 max-w-sm text-muted">{t(`wrapped.persona.${p}.desc`)}</p>
      </Slide>
    )
    out.push(
      <Slide key="summary">
        <div className="text-5xl font-extrabold text-accent">{r.year}</div>
        <div className="mt-6 grid grid-cols-3 gap-3 text-left">
          {summaryStats(r).map((s) => (
            <div key={s.key} className="rounded-xl bg-panel-2/80 px-4 py-3">
              <div className="text-2xl font-bold tabular-nums">{fmt(s.value)}</div>
              <div className="text-xs text-muted">{t(`wrapped.stat.${s.key}`)}</div>
            </div>
          ))}
        </div>
        <div className="mt-6 flex gap-2">
          <button className="btn btn-primary" disabled={shareState === 'busy'} onClick={() => share('save')}>
            {shareState === 'busy' ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />}
            {shareState === 'saved' ? t('quotes.saved') : t('wrapped.saveImage')}
          </button>
          <button className="btn btn-ghost" disabled={shareState === 'busy'} onClick={() => share('copy')}>
            <Copy size={15} />{shareState === 'copied' ? t('quotes.copied') : t('wrapped.copyImage')}
          </button>
        </div>
      </Slide>
    )
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, i18n.language, shareState])

  async function share(action: 'save' | 'copy') {
    if (!data) return
    setShareState('busy')
    try {
      const p = persona(data)
      const bm = busiestMonth(data)
      const blob = await renderYearImage({
        year: data.year,
        name,
        username,
        persona: PERSONA_EMOJI[p],
        personaLabel: t(`wrapped.persona.${p}.name`),
        stats: summaryStats(data).map((s) => ({ value: fmt(s.value), label: t(`wrapped.stat.${s.key}`) })),
        lines: [
          data.top_creator ? t('wrapped.lineCreator', { name: data.top_creator.name, count: data.top_creator.count }) : '',
          bm >= 0 ? t('wrapped.lineMonth', { month: months[bm] }) : '',
          data.top_rated[0] ? t('wrapped.lineTop', { title: data.top_rated[0].title }) : ''
        ].filter(Boolean),
        months: data.months,
        monthInitials: months.map((m) => m.slice(0, 1).toLocaleUpperCase(i18n.language))
      })
      if (action === 'save') downloadBlob(blob, `rafta-${data.year}.png`)
      else await copyImage(blob)
      setShareState(action === 'save' ? 'saved' : 'copied')
    } catch {
      setShareState(null)
      return
    }
    setTimeout(() => setShareState(null), 2000)
  }

  const count = slides.length
  const next = () => setI((x) => Math.min(x + 1, count - 1))
  const prev = () => setI((x) => Math.max(x - 1, 0))

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
      if (e.key === 'ArrowRight' || e.key === ' ') next()
      if (e.key === 'ArrowLeft') prev()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  return (
    <div className="fixed inset-0 z-[60] grid place-items-center bg-black/80 backdrop-blur-md" onMouseDown={onClose}>
      <div className="relative flex h-[min(46rem,92vh)] w-[min(30rem,94vw)] flex-col overflow-hidden rounded-3xl border border-line bg-gradient-to-br from-panel-2 via-panel to-bg shadow-2xl"
        onMouseDown={(e) => e.stopPropagation()}>
        <div className="pointer-events-none absolute -left-24 -top-24 h-72 w-72 rounded-full bg-accent/25 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 -right-24 h-72 w-72 rounded-full bg-accent-2/20 blur-3xl" />
        {/* İlerleme çubukları */}
        <div className="relative z-10 flex gap-1 p-3">
          {slides.map((_, k) => (
            <div key={k} className="h-1 flex-1 overflow-hidden rounded-full bg-line">
              <div className={`h-full bg-text transition-all duration-300 ${k <= i ? 'w-full' : 'w-0'}`} />
            </div>
          ))}
          <button onClick={onClose} className="ml-2 rounded-lg p-0.5 text-muted hover:text-text"><X size={16} /></button>
        </div>
        <div className="relative z-10 min-h-0 flex-1">
          {!data && !error && <div className="grid h-full place-items-center"><Loader2 className="animate-spin text-accent" /></div>}
          {error && <div className="grid h-full place-items-center text-sm text-muted">{t('errors.generic')}</div>}
          {data && !data.can_view && <div className="grid h-full place-items-center text-sm text-muted">{t('wrapped.private')}</div>}
          {slides[i] && <div key={i} className="h-full animate-[fadeIn_.35s_ease]">{slides[i]}</div>}
        </div>
        {count > 1 && (
          <div className="relative z-10 flex items-center justify-between p-3">
            <button onClick={prev} disabled={i === 0} className="rounded-full p-2 text-muted hover:bg-panel-2 hover:text-text disabled:opacity-30"><ChevronLeft size={20} /></button>
            <span className="text-xs text-muted">{i + 1} / {count}</span>
            <button onClick={next} disabled={i === count - 1} className="rounded-full p-2 text-muted hover:bg-panel-2 hover:text-text disabled:opacity-30"><ChevronRight size={20} /></button>
          </div>
        )}
      </div>
    </div>
  )
}

function Slide({ children }: { children: ReactNode }) {
  return <div className="flex h-full flex-col items-center justify-center px-8 text-center">{children}</div>
}

function summaryStats(r: YearReview): { key: string; value: number }[] {
  return [
    { key: 'books', value: r.counts.book },
    { key: 'movies', value: r.counts.movie },
    { key: 'series', value: r.counts.series },
    ...((r.counts.game ?? 0) > 0 ? [{ key: 'games', value: r.counts.game }] : []),
    { key: 'pages', value: r.pages },
    { key: 'reviews', value: r.reviews },
    { key: 'quotes', value: r.quotes }
  ].slice(0, 6)
}
