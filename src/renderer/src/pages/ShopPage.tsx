import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, Coins, Eye, Loader2, PenLine, Sparkles, Store } from 'lucide-react'
import Modal from '../components/Modal'
import WallpaperArt from '../components/WallpaperArt'
import { useAuth } from '../lib/auth'
import { errorKey } from '../lib/api'
import { TIER_STYLE } from '../lib/achievements'
import { buyItem, getShop, myItems, onPointsChanged, setWallpaper, usePoints, type ShopItem } from '../lib/points'

export default function ShopPage() {
  const { t, i18n } = useTranslation()
  const { profile, refreshProfile } = useAuth()
  const points = usePoints()
  const [items, setItems] = useState<ShopItem[] | null>(null)
  const [owned, setOwned] = useState<Set<string>>(new Set())
  const [filter, setFilter] = useState<'all' | 'owned'>('all')
  const [confirm, setConfirm] = useState<ShopItem | null>(null)
  const [preview, setPreview] = useState<ShopItem | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [justBought, setJustBought] = useState<string | null>(null)

  useEffect(() => {
    getShop().then(setItems).catch(() => setItems([]))
    const load = () => myItems().then(setOwned).catch(() => {})
    load()
    return onPointsChanged(load)
  }, [])

  const shown = useMemo(() => (items ?? []).filter((i) => filter === 'all' || owned.has(i.id)), [items, owned, filter])
  const fmt = (n: number) => n.toLocaleString(i18n.language)
  const name = (id: string) => t(`wallpapers.${id}`)

  async function buy(item: ShopItem) {
    setBusy(true); setError(null)
    try {
      await buyItem(item.id)
      setJustBought(item.id)
      setConfirm(null)
    } catch (e) {
      setError(t(errorKey(e)))
    } finally {
      setBusy(false)
    }
  }

  async function use(slot: 'profile_wallpaper' | 'app_wallpaper', id: string) {
    if (!profile) return
    await setWallpaper(profile.id, slot, profile[slot] === id ? null : id)
    await refreshProfile()
  }

  return (
    <div className="mx-auto max-w-6xl p-8">
      {/* Başlık + bakiye */}
      <div className="relative mb-6 overflow-hidden rounded-3xl border border-line">
        <WallpaperArt id="synthwave" />
        <div className="absolute inset-0 bg-gradient-to-r from-bg via-bg/80 to-transparent" />
        <div className="relative flex items-center gap-6 p-8">
          <div className="flex-1">
            <h1 className="flex items-center gap-3 text-3xl font-semibold tracking-tight"><Store size={28} className="text-accent" />{t('shop.title')}</h1>
            <p className="mt-1 text-muted">{t('shop.subtitle')}</p>
          </div>
          <div className="rounded-2xl border border-amber-400/40 bg-bg/70 px-6 py-4 text-right backdrop-blur">
            <div className="text-xs uppercase tracking-wider text-muted">{t('shop.balance')}</div>
            <div className="flex items-center gap-2 text-3xl font-bold tabular-nums text-amber-300"><Coins size={26} />{points ? fmt(points.balance) : '…'}</div>
          </div>
        </div>
      </div>

      {/* Nasıl kazanılır */}
      <div className="card mb-6 flex gap-4">
        <PenLine className="mt-0.5 shrink-0 text-accent-2" />
        <div className="text-sm">
          <h2 className="mb-1 font-semibold">{t('shop.howTitle')}</h2>
          <ul className="list-inside list-disc space-y-0.5 text-muted">
            <li>{t('shop.how1')}</li><li>{t('shop.how2')}</li><li>{t('shop.how3')}</li>
          </ul>
          {points && <p className="mt-2 text-xs text-muted">{points.reviews_today}/{points.daily_limit}</p>}
        </div>
      </div>

      <div className="mb-4 flex gap-1.5">
        {(['all', 'owned'] as const).map((f) => (
          <button key={f} onClick={() => setFilter(f)}
            className={`rounded-full px-3 py-1 text-xs transition ${filter === f ? 'bg-accent text-white' : 'bg-panel-2 text-muted hover:text-text'}`}>
            {t(`shop.filters.${f}`)}{f === 'owned' && ` (${owned.size})`}
          </button>
        ))}
      </div>

      {items === null ? (
        <div className="grid grid-cols-3 gap-5">{Array.from({ length: 6 }).map((_, i) => <div key={i} className="aspect-[16/11] animate-pulse rounded-2xl bg-panel" />)}</div>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-5">
          {shown.map((item) => {
            const has = owned.has(item.id)
            const missing = Math.max(0, item.price - (points?.balance ?? 0))
            const style = TIER_STYLE[item.tier]
            return (
              <div key={item.id} className={`group overflow-hidden rounded-2xl border bg-panel transition ${justBought === item.id ? 'border-amber-400 shadow-[0_0_30px_rgba(251,191,36,.3)]' : 'border-line hover:border-accent/50'}`}>
                <button onClick={() => setPreview(item)} className="relative block aspect-video w-full overflow-hidden">
                  <WallpaperArt id={item.id} className="transition duration-500 group-hover:scale-105" />
                  <span className="absolute inset-0 grid place-items-center bg-black/40 opacity-0 transition group-hover:opacity-100">
                    <span className="flex items-center gap-1.5 rounded-full bg-black/60 px-3 py-1 text-xs text-white"><Eye size={13} />{t('shop.preview')}</span>
                  </span>
                  {item.animated && (
                    <span className="absolute left-2 top-2 flex items-center gap-1 rounded-full bg-black/60 px-2 py-0.5 text-[10px] font-semibold text-fuchsia-200"><Sparkles size={11} />{t('shop.animated')}</span>
                  )}
                  {has && <span className="absolute right-2 top-2 grid h-6 w-6 place-items-center rounded-full bg-accent-2 text-black"><Check size={14} strokeWidth={3} /></span>}
                </button>
                <div className="p-4">
                  <div className="flex items-baseline justify-between gap-2">
                    <h3 className="truncate font-semibold">{name(item.id)}</h3>
                    <span className={`shrink-0 text-[10px] font-semibold uppercase tracking-wider ${style.text}`}>{t(`achievements.tiers.${item.tier}`)}</span>
                  </div>
                  {has ? (
                    <div className="mt-3 flex gap-2">
                      {(['profile_wallpaper', 'app_wallpaper'] as const).map((slot) => {
                        const active = profile?.[slot] === item.id
                        return (
                          <button key={slot} onClick={() => use(slot, item.id)}
                            className={`btn flex-1 px-2 py-1.5 text-xs ${active ? 'btn-primary' : 'btn-ghost'}`}>
                            {active && <Check size={12} />}{slot === 'profile_wallpaper' ? t('shop.useProfile') : t('shop.useApp')}
                          </button>
                        )
                      })}
                    </div>
                  ) : (
                    <button disabled={missing > 0} onClick={() => setConfirm(item)}
                      className="btn mt-3 w-full border border-amber-400/40 bg-amber-400/10 py-1.5 text-sm text-amber-200 hover:bg-amber-400/20">
                      <Coins size={15} />{fmt(item.price)}
                      <span className="text-xs opacity-80">· {missing > 0 ? t('shop.missing', { amount: fmt(missing) }) : t('shop.buy')}</span>
                    </button>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}

      {confirm && (
        <Modal title={t('shop.buy')} onClose={() => setConfirm(null)}>
          <div className="relative mb-4 aspect-video overflow-hidden rounded-xl"><WallpaperArt id={confirm.id} /></div>
          <p className="mb-4 text-sm">{t('shop.confirm', { name: name(confirm.id), price: fmt(confirm.price) })}</p>
          {error && <p className="mb-3 rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p>}
          <div className="flex justify-end gap-2">
            <button className="btn btn-ghost" onClick={() => setConfirm(null)}>{t('common.cancel')}</button>
            <button className="btn btn-primary" disabled={busy} onClick={() => buy(confirm)}>
              {busy ? <Loader2 size={15} className="animate-spin" /> : <Coins size={15} />}{t('shop.buy')}
            </button>
          </div>
        </Modal>
      )}

      {preview && (
        <div className="fixed inset-0 z-50 bg-black/80 p-10" onClick={() => setPreview(null)}>
          <div className="relative h-full w-full overflow-hidden rounded-3xl border border-line">
            <WallpaperArt id={preview.id} />
            <div className="absolute bottom-6 left-6 rounded-2xl bg-black/60 px-5 py-3 text-white backdrop-blur">
              <div className="text-lg font-semibold">{name(preview.id)}</div>
              <div className="flex items-center gap-1.5 text-sm text-amber-200"><Coins size={14} />{fmt(preview.price)} · {t(`achievements.tiers.${preview.tier}`)}</div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
