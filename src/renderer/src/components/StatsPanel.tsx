import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Flame, Lock, Table2 } from 'lucide-react'
import { languageName } from '../lib/languages'
import { platformLabel } from '../lib/games'
import { minutesText } from '../lib/reading'
import { compact, getReadingStats, niceMax, type MonthStat, type ReadingStats } from '../lib/stats'

type Metric = 'pages' | 'minutes' | 'books' | 'watched' | 'episodes' | 'hours' | 'games'
const METRICS: Metric[] = ['pages', 'minutes', 'books', 'watched', 'episodes']
const GAME_METRICS: Metric[] = ['hours', 'games']

/** Profildeki "İstatistikler" sekmesi: okuma günlüğü, oturumlar ve bitirilenlerden */
export default function StatsPanel({ userId }: { userId: string }) {
  const { t, i18n } = useTranslation()
  const lang = i18n.language
  const [year, setYear] = useState<number | null>(new Date().getFullYear())
  const [data, setData] = useState<ReadingStats | null>(null)
  const [failed, setFailed] = useState(false)
  const [metric, setMetric] = useState<Metric>('pages')

  useEffect(() => {
    let live = true
    setFailed(false)
    getReadingStats(userId, year).then((d) => { if (live) setData(d) }).catch(() => { if (live) setFailed(true) })
    return () => { live = false }
  }, [userId, year])

  const years = useMemo(() => {
    const now = new Date().getFullYear()
    return [...new Set([now, ...(data?.years ?? [])])].sort((a, b) => b - a).slice(0, 8)
  }, [data?.years])

  if (failed) return <div className="card text-sm text-muted">{t('stats.failed')}</div>
  if (!data) return <div className="grid grid-cols-2 gap-3 md:grid-cols-4">{Array.from({ length: 8 }).map((_, i) => <div key={i} className="h-20 animate-pulse rounded-2xl bg-panel" />)}</div>
  if (!data.can_view) return <div className="card flex items-center gap-2 text-sm text-muted"><Lock size={15} />{t('stats.private')}</div>

  const T = data.totals
  const num = (n: number) => compact(n, lang)
  const fmt = (m: Metric, v: number) => (m === 'minutes' ? minutesText(v, lang) : num(v))
  const monthLabel = (m: string, style: 'short' | 'long') =>
    new Date(`${m}-01T12:00:00`).toLocaleDateString(lang, style === 'short' ? { month: 'short' } : { month: 'long', year: 'numeric' })
  const games = T.games ?? 0, hours = T.hours ?? 0, platforms = data.platforms ?? []
  // Oyun kutucukları ve ölçütleri yalnızca oyun kaydı olanlarda (diğerlerinde kalabalık yapmasın)
  const hasGames = games > 0 || hours > 0 || platforms.length > 0
  const empty = !T.books && !T.movies && !T.series && !T.pages && !T.episodes && !T.minutes && !hasGames
  const metrics = hasGames ? [...METRICS, ...GAME_METRICS] : METRICS

  const tiles: { label: string; value: string; sub?: string }[] = [
    { label: t('stats.books'), value: num(T.books) },
    { label: t('stats.pages'), value: num(T.pages), sub: T.book_pages > T.pages ? t('stats.bookPagesSub', { n: num(T.book_pages) }) : undefined },
    { label: t('stats.time'), value: minutesText(T.minutes, lang), sub: T.sessions ? t('stats.sessions', { count: T.sessions }) : undefined },
    { label: t('stats.streak'), value: t('stats.days', { count: data.streak }), sub: t('stats.best', { n: data.best_streak }) },
    { label: t('stats.movies'), value: num(T.movies) },
    { label: t('stats.series'), value: num(T.series) },
    { label: t('stats.episodes'), value: num(T.episodes) },
    ...(hasGames ? [
      { label: t('stats.games'), value: num(games), sub: T.games_full ? t('stats.gamesFullSub', { n: num(T.games_full) }) : undefined },
      { label: t('stats.hours'), value: num(hours) }
    ] : []),
    { label: t('stats.avgRating'), value: T.avg_rating != null ? `${Number(T.avg_rating).toLocaleString(lang)} / 10` : '-' }
  ]

  return (
    <div className="flex flex-col gap-6" data-testid="stats-panel">
      {/* Yıl seçimi */}
      <div className="flex flex-wrap gap-1.5">
        {[null, ...years].map((y) => (
          <button key={y ?? 'all'} onClick={() => setYear(y)}
            className={`rounded-full px-3 py-1 text-sm transition ${year === y ? 'bg-accent text-white' : 'bg-panel text-muted hover:text-text'}`}>
            {y ?? t('stats.allTime')}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {tiles.map((x) => (
          <div key={x.label} className="rounded-2xl border border-line/50 bg-panel p-4">
            <div className="text-xs text-muted">{x.label}</div>
            <div className="mt-1 flex items-center gap-1.5 text-2xl font-semibold">
              {x.label === t('stats.streak') && data.streak > 0 && <Flame size={18} className="text-accent-2" />}{x.value}
            </div>
            {x.sub && <div className="mt-0.5 text-[11px] text-muted">{x.sub}</div>}
          </div>
        ))}
      </div>

      {empty ? (
        <div className="card text-sm text-muted">{t('stats.empty')}</div>
      ) : (
        <>
          {/* Ay ay */}
          <section className="card">
            <div className="mb-4 flex flex-wrap items-center gap-3">
              <h3 className="font-semibold">{year ? t('stats.monthlyYear', { year }) : t('stats.monthlyLast')}</h3>
              <span className="flex-1" />
              <div className="flex flex-wrap gap-1 rounded-xl bg-panel-2/60 p-1">
                {metrics.map((m) => (
                  <button key={m} onClick={() => setMetric(m)}
                    className={`rounded-lg px-2.5 py-1 text-xs transition ${metric === m ? 'bg-panel text-text shadow-sm' : 'text-muted hover:text-text'}`}>
                    {t(`stats.metric.${m}`)}
                  </button>
                ))}
              </div>
            </div>
            <ColumnChart
              label={t(`stats.metric.${metric}`)}
              rows={data.months.map((m: MonthStat) => ({ key: m.month, axis: monthLabel(m.month, 'short'), name: monthLabel(m.month, 'long'), value: m[metric] ?? 0 }))}
              format={(v) => fmt(metric, v)}
              axisFormat={(v) => (metric === 'minutes' ? `${num(Math.round(v / 60))}${lang.startsWith('tr') ? ' sa' : ' h'}` : num(v))}
            />
          </section>

          <div className="grid gap-6 md:grid-cols-2">
            {data.creators.length > 0 && (
              <section className="card">
                <h3 className="mb-4 font-semibold">{t('stats.creators')}</h3>
                <HBarList rows={data.creators.map((c) => ({ key: `${c.name}-${c.type}`, label: c.name, sub: t(`type.${c.type}`), value: c.count }))} format={num} />
              </section>
            )}
            {platforms.length > 0 && (
              <section className="card" data-testid="stats-platforms">
                <h3 className="mb-4 font-semibold">{t('stats.platforms')}</h3>
                <HBarList rows={platforms.map((p) => ({ key: p.platform, label: platformLabel(p.platform, t), value: p.count }))} format={num} />
              </section>
            )}
            {data.ratings.some((r) => r.count > 0) && (
              <section className="card">
                <h3 className="mb-4 font-semibold">{t('stats.ratings')}</h3>
                <ColumnChart label={t('stats.ratingCount')} height={140}
                  rows={data.ratings.map((r) => ({ key: String(r.rating), axis: String(r.rating), name: `${r.rating} / 10`, value: r.count }))}
                  format={num} axisFormat={num} />
              </section>
            )}
            {data.languages.length > 0 && (
              <section className="card">
                <h3 className="mb-4 font-semibold">{t('stats.languages')}</h3>
                <HBarList rows={data.languages.map((l) => ({ key: l.lang, label: languageName(l.lang, lang), value: l.count }))} format={num} />
              </section>
            )}
            {data.decades.length > 0 && (
              <section className="card">
                <h3 className="mb-4 font-semibold">{t('stats.decades')}</h3>
                <ColumnChart label={t('stats.workCount')} height={140}
                  rows={data.decades.map((d) => ({ key: String(d.decade), axis: `${d.decade}`, name: t('stats.decade', { d: d.decade }), value: d.count }))}
                  format={num} axisFormat={num} />
              </section>
            )}
          </div>

          {(data.longest || data.top_rated.length > 0) && (
            <div className="grid gap-6 md:grid-cols-2">
              {data.top_rated.length > 0 && (
                <section className="card">
                  <h3 className="mb-3 font-semibold">{t('stats.topRated')}</h3>
                  <ol className="flex flex-col gap-2 text-sm">
                    {data.top_rated.map((w, i) => (
                      <li key={w.work_id} className="flex items-center gap-3">
                        <span className="w-4 text-right text-xs tabular-nums text-muted">{i + 1}</span>
                        <span className="bidi min-w-0 flex-1 truncate">{w.title}</span>
                        <span className="text-xs text-muted">{t(`type.${w.type}`)}</span>
                        <span className="w-12 text-right font-semibold tabular-nums">{w.rating}/10</span>
                      </li>
                    ))}
                  </ol>
                </section>
              )}
              {data.longest && (
                <section className="card">
                  <h3 className="mb-3 font-semibold">{t('stats.longest')}</h3>
                  <div className="bidi text-lg font-medium">{data.longest.title}</div>
                  <div className="text-sm text-muted">{t('stats.pageCount', { n: num(data.longest.pages) })}</div>
                </section>
              )}
            </div>
          )}
        </>
      )}
    </div>
  )
}

interface Row { key: string; axis: string; name: string; value: number }

/** Tek seri sütun grafiği: üstte 4px yuvarlak uç, ince eksen, üzerine gelince değer; tablo görünümü */
function ColumnChart({ rows, label, format, axisFormat, height = 180 }: {
  rows: Row[]; label: string; format: (v: number) => string; axisFormat: (v: number) => string; height?: number
}) {
  const { t } = useTranslation()
  const [hover, setHover] = useState<string | null>(null)
  const [table, setTable] = useState(false)
  const max = niceMax(Math.max(0, ...rows.map((r) => r.value)))
  const peak = rows.reduce<Row | null>((a, r) => (r.value > 0 && (!a || r.value > a.value) ? r : a), null)

  if (table) {
    return (
      <div>
        <table className="w-full text-sm">
          <thead><tr className="text-left text-xs text-muted"><th className="pb-1.5 font-normal" /><th className="pb-1.5 text-right font-normal">{label}</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} className="border-t border-line/40"><td className="py-1">{r.name}</td><td className="py-1 text-right tabular-nums">{format(r.value)}</td></tr>
            ))}
          </tbody>
        </table>
        <button className="mt-2 flex items-center gap-1 text-xs text-muted hover:text-text" onClick={() => setTable(false)}><Table2 size={13} />{t('stats.showChart')}</button>
      </div>
    )
  }

  return (
    <div>
      <div className="flex gap-2">
        {/* Y ekseni */}
        <div className="relative w-10 shrink-0 text-right text-[10px] tabular-nums text-muted" style={{ height }}>
          {[1, 0.5, 0].map((f) => (
            <span key={f} className="absolute right-0 -translate-y-1/2" style={{ top: `${(1 - f) * 100}%` }}>{axisFormat(max * f)}</span>
          ))}
        </div>
        <div className="relative min-w-0 flex-1" style={{ height }} onMouseLeave={() => setHover(null)}>
          {[1, 0.5].map((f) => (
            <div key={f} className="pointer-events-none absolute inset-x-0 h-px bg-line/50" style={{ top: `${(1 - f) * 100}%` }} />
          ))}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-line" />
          <div className="absolute inset-0 flex">
            {rows.map((r) => {
              const h = (r.value / max) * 100
              const on = hover === r.key
              return (
                <button key={r.key} type="button" aria-label={`${r.name}: ${format(r.value)}`}
                  onMouseEnter={() => setHover(r.key)} onFocus={() => setHover(r.key)} onBlur={() => setHover(null)}
                  className={`relative flex min-w-0 flex-1 items-end justify-center rounded-t-md outline-none transition-colors ${on ? 'bg-panel-2/60' : ''}`}>
                  {r.value > 0 && (
                    <span className="block w-[62%] max-w-6 rounded-t-[4px] bg-accent transition-[height]" style={{ height: `${Math.max(h, 1.5)}%`, opacity: hover && !on ? 0.55 : 1 }} />
                  )}
                  {peak?.key === r.key && !hover && (
                    <span className="pointer-events-none absolute whitespace-nowrap text-[10px] font-medium text-text" style={{ bottom: `calc(${h}% + 4px)` }}>{format(r.value)}</span>
                  )}
                  {on && (
                    <span className="pointer-events-none absolute z-10 whitespace-nowrap rounded-lg border border-line/70 bg-panel px-2 py-1 text-left text-xs shadow-lg"
                      style={{ bottom: `calc(${Math.min(h, 80)}% + 8px)` }}>
                      <span className="block text-[10px] text-muted">{r.name}</span>
                      <span className="font-semibold">{format(r.value)}</span> <span className="text-muted">{label.toLocaleLowerCase()}</span>
                    </span>
                  )}
                </button>
              )
            })}
          </div>
        </div>
      </div>
      <div className="ml-12 mt-1.5 flex">
        {rows.map((r) => <span key={r.key} className="min-w-0 flex-1 truncate text-center text-[10px] text-muted">{r.axis}</span>)}
      </div>
      <button className="mt-2 flex items-center gap-1 text-xs text-muted hover:text-text" onClick={() => setTable(true)}><Table2 size={13} />{t('stats.showTable')}</button>
    </div>
  )
}

/** Sıralı yatay çubuk listesi: değer çubuğun ucunda */
function HBarList({ rows, format }: { rows: { key: string; label: string; sub?: string; value: number }[]; format: (v: number) => string }) {
  const max = Math.max(1, ...rows.map((r) => r.value))
  return (
    <ul className="flex flex-col gap-2.5">
      {rows.map((r) => (
        <li key={r.key} className="grid grid-cols-[minmax(0,9rem)_1fr] items-center gap-3 text-sm max-md:grid-cols-[minmax(0,7rem)_1fr]">
          <span className="min-w-0">
            <span className="bidi block truncate">{r.label}</span>
            {r.sub && <span className="block text-[10px] text-muted">{r.sub}</span>}
          </span>
          <span className="flex items-center gap-2" title={`${r.label}: ${format(r.value)}`}>
            <span className="h-2.5 rounded-r-[4px] bg-accent" style={{ width: `${(r.value / max) * 85}%`, minWidth: 4 }} />
            <span className="text-xs tabular-nums text-muted">{format(r.value)}</span>
          </span>
        </li>
      ))}
    </ul>
  )
}
