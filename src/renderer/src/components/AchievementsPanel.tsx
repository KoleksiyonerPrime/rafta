import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronRight, Trophy } from 'lucide-react'
import Modal from './Modal'
import AchievementBadge from './AchievementBadge'
import { formatPct, getAchievements, onAchievementsEarned, TIER_STYLE, type Achievement, type AchievementCategory } from '../lib/achievements'

const TIER_ORDER = { legendary: 0, gold: 1, silver: 2, bronze: 3 }

/** Profildeki başarım vitrini: en nadir kazanılanlar + "Tümünü gör" */
export default function AchievementsPanel({ userId }: { userId: string }) {
  const { t, i18n } = useTranslation()
  const [list, setList] = useState<Achievement[] | null>(null)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    const load = () => getAchievements(userId).then(setList).catch(() => setList([]))
    load()
    return onAchievementsEarned(load)
  }, [userId])

  const earned = useMemo(
    () => (list ?? []).filter((a) => a.earned_at).sort((a, b) => TIER_ORDER[a.tier] - TIER_ORDER[b.tier] || a.rarity - b.rarity),
    [list]
  )
  const total = list?.length ?? 0
  const pct = total ? Math.round((earned.length / total) * 100) : 0

  return (
    <section className="card col-span-3">
      <div className="mb-4 flex items-center gap-3">
        <h2 className="flex items-center gap-2 font-semibold"><Trophy size={16} className="text-amber-400" />{t('achievements.title')}</h2>
        {list && <span className="text-sm text-muted">{t('achievements.summary', { earned: earned.length, total })} · %{pct}</span>}
        <button onClick={() => setOpen(true)} className="ml-auto flex items-center gap-1 text-sm text-accent hover:underline">
          {t('achievements.all')}<ChevronRight size={14} />
        </button>
      </div>
      {list && (
        <div className="mb-4 h-1.5 overflow-hidden rounded-full bg-line">
          <div className="h-full rounded-full bg-gradient-to-r from-amber-500 via-accent to-accent-2 transition-all" style={{ width: `${pct}%` }} />
        </div>
      )}
      {list === null ? (
        <div className="flex gap-3">{Array.from({ length: 8 }).map((_, i) => <div key={i} className="h-14 w-14 animate-pulse rounded-2xl bg-panel-2" />)}</div>
      ) : earned.length === 0 ? (
        <p className="text-sm text-muted">{t('achievements.none')}</p>
      ) : (
        <div className="flex flex-wrap gap-3">
          {earned.slice(0, 10).map((a) => (
            <div key={a.id} title={`${t(`achievements.items.${a.id}.name`)} · ${t('achievements.rarity', { pct: formatPct(a.rarity, i18n.language) })}`}>
              <AchievementBadge icon={a.icon} tier={a.tier} earned />
            </div>
          ))}
          {earned.length > 10 && (
            <button onClick={() => setOpen(true)} className="grid h-14 w-14 place-items-center rounded-2xl border border-line text-sm text-muted hover:text-text">+{earned.length - 10}</button>
          )}
        </div>
      )}
      {open && list && <AchievementsModal list={list} onClose={() => setOpen(false)} />}
    </section>
  )
}

function AchievementsModal({ list, onClose }: { list: Achievement[]; onClose: () => void }) {
  const { t, i18n } = useTranslation()
  const [cat, setCat] = useState<'all' | AchievementCategory>('all')
  const shown = list
    .filter((a) => cat === 'all' || a.category === cat)
    // kazanılanlar önce, sonra en yakın olanlar
    .sort((a, b) => Number(!!b.earned_at) - Number(!!a.earned_at) || ((b.progress ?? 0) / b.target) - ((a.progress ?? 0) / a.target))

  return (
    <Modal title={t('achievements.title')} onClose={onClose} wide="xl">
      <div className="mb-4 flex flex-wrap gap-1.5">
        {(['all', 'milestone', 'culture', 'secret', 'social'] as const).map((c) => {
          const items = list.filter((a) => c === 'all' || a.category === c)
          return (
            <button key={c} onClick={() => setCat(c)}
              className={`rounded-full px-3 py-1 text-xs transition ${cat === c ? 'bg-accent text-white' : 'bg-panel-2 text-muted hover:text-text'}`}>
              {t(`achievements.categories.${c}`)} <span className="opacity-70">{items.filter((a) => a.earned_at).length}/{items.length}</span>
            </button>
          )
        })}
      </div>
      <div className="grid grid-cols-2 gap-3">
        {shown.map((a) => {
          const secret = a.hidden && !a.earned_at
          const pct = a.progress != null ? Math.round((a.progress / a.target) * 100) : 0
          return (
            <div key={a.id} className={`flex gap-3 rounded-2xl border p-3 ${a.earned_at ? 'border-line bg-panel-2/60' : 'border-line/60'}`}>
              <AchievementBadge icon={a.icon} tier={a.tier} earned={!!a.earned_at} hidden={secret} />
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline gap-2">
                  <span className={`truncate font-semibold ${a.earned_at ? '' : 'text-muted'}`}>{secret ? t('achievements.hiddenName') : t(`achievements.items.${a.id}.name`)}</span>
                  <span className={`shrink-0 text-[10px] font-semibold uppercase tracking-wide ${TIER_STYLE[a.tier].text}`}>{t(`achievements.tiers.${a.tier}`)}</span>
                </div>
                <p className="text-xs text-muted">{secret ? t('achievements.hiddenDesc') : t(`achievements.items.${a.id}.desc`)}</p>
                {a.earned_at ? (
                  <p className="mt-1.5 text-[11px] text-muted">
                    {t('achievements.earnedOn', { date: new Date(a.earned_at).toLocaleDateString(i18n.language, { day: 'numeric', month: 'long', year: 'numeric' }) })}
                  </p>
                ) : a.progress != null && a.target > 1 && (
                  <div className="mt-2 flex items-center gap-2">
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-line"><div className="h-full rounded-full bg-accent" style={{ width: `${pct}%` }} /></div>
                    <span className="text-[11px] tabular-nums text-muted">{a.progress.toLocaleString(i18n.language)}/{a.target.toLocaleString(i18n.language)}</span>
                  </div>
                )}
                <p className="mt-1 text-[11px] text-muted/80">{t('achievements.rarity', { pct: formatPct(a.rarity, i18n.language) })}</p>
              </div>
            </div>
          )
        })}
      </div>
    </Modal>
  )
}
