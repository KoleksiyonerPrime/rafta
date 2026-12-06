import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Check, Store } from 'lucide-react'
import WallpaperArt from '../components/WallpaperArt'
import { useAuth } from '../lib/auth'
import { updateProfile } from '../lib/api'
import { myItems, onPointsChanged, setWallpaper } from '../lib/points'
import { setShowMature, showMature } from '../lib/writing'
import { saveAppearance, THEMES, type Scale, type ThemeId } from '../lib/theme'
import { discordAvailable, isDiscordEnabled, setDiscordEnabled } from '../lib/discord'
import { setShowCommunityCovers, useCoverPrefs } from '../lib/coverPrefs'
import { NowPlayingSection, PeopleSafetySection } from '../components/safety/SafetySettings'
import AudioSettings from '../components/call/AudioSettings'
import { getPresenceHidden, setPresenceHidden } from '../lib/chat'

export default function SettingsPage() {
  const { t, i18n } = useTranslation()
  const { profile, refreshProfile } = useAuth()
  const [owned, setOwned] = useState<string[]>([])

  useEffect(() => {
    const load = () => myItems().then((s) => setOwned([...s])).catch(() => {})
    load()
    return onPointsChanged(load)
  }, [])

  if (!profile) return null
  const theme = profile.ui_theme ?? 'night'
  const scale = profile.ui_scale ?? 'md'

  async function setAppearance(th: ThemeId, sc: Scale) {
    await saveAppearance(profile!.id, th, sc)
    await refreshProfile()
  }

  async function pickWallpaper(slot: 'profile_wallpaper' | 'app_wallpaper', id: string | null) {
    await setWallpaper(profile!.id, slot, id)
    await refreshProfile()
  }

  return (
    <div className="mx-auto max-w-4xl p-8">
      <h1 className="mb-6 text-3xl font-semibold tracking-tight">{t('settings.title')}</h1>

      <section className="card mb-6">
        <h2 className="mb-4 font-semibold">{t('settings.theme')}</h2>
        <div className="grid grid-cols-3 gap-4">
          {THEMES.map((th) => (
            <button key={th.id} onClick={() => setAppearance(th.id, scale)}
              className={`overflow-hidden rounded-2xl border-2 text-left transition ${theme === th.id ? 'border-accent' : 'border-line hover:border-muted'}`}>
              {/* Küçük önizleme: kenar çubuğu + kart + düğme */}
              <div className="flex h-24 gap-2 p-2" style={{ background: th.bg }}>
                <div className="w-1/4 rounded-md" style={{ background: th.panel }} />
                <div className="flex flex-1 flex-col gap-1.5 rounded-md p-2" style={{ background: th.panel }}>
                  <div className="h-2 w-3/4 rounded" style={{ background: th.text, opacity: 0.8 }} />
                  <div className="h-2 w-1/2 rounded" style={{ background: th.text, opacity: 0.35 }} />
                  <div className="mt-auto flex gap-1.5">
                    <div className="h-4 w-12 rounded" style={{ background: th.accent }} />
                    <div className="h-4 w-4 rounded-full" style={{ background: th.accent2 }} />
                  </div>
                </div>
              </div>
              <div className="flex items-center justify-between bg-panel-2 px-3 py-2 text-sm">
                {t(`settings.themes.${th.id}`)}
                {theme === th.id && <Check size={15} className="text-accent" />}
              </div>
            </button>
          ))}
        </div>

        <h2 className="mb-3 mt-6 font-semibold">{t('settings.scale')}</h2>
        <div className="flex w-fit gap-1 rounded-xl bg-panel-2 p-1">
          {(['sm', 'md', 'lg'] as const).map((s) => (
            <button key={s} onClick={() => setAppearance(theme, s)}
              className={`rounded-lg px-4 py-1.5 transition ${scale === s ? 'bg-accent text-white' : 'text-muted hover:text-text'} ${s === 'sm' ? 'text-xs' : s === 'lg' ? 'text-base' : 'text-sm'}`}>
              {t(`settings.scales.${s}`)}
            </button>
          ))}
        </div>

        <h2 className="mb-3 mt-6 font-semibold">{t('common.language')}</h2>
        <select className="input w-48" value={i18n.language} onChange={(e) => { i18n.changeLanguage(e.target.value); updateProfile(profile.id, { locale: e.target.value as 'tr' | 'en' }) }}>
          <option value="tr">Türkçe</option><option value="en">English</option>
        </select>
      </section>

      <section className="card mb-6">
        <h2 className="font-semibold">{t('audio.title')}</h2>
        <p className="mb-2 mt-1 text-sm text-muted">{t('audio.settingsHint')}</p>
        <AudioSettings />
      </section>
      <DiscordSection />
      <NowPlayingSection />
      <PresenceSection />
      <CommunityCoverSection />
      <MatureSection />
      <PeopleSafetySection />

      <section className="card">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-semibold">{t('settings.wallpapers')}</h2>
          <Link to="/shop" className="flex items-center gap-1.5 text-sm text-accent hover:underline"><Store size={14} />{t('settings.getMore')}</Link>
        </div>
        {(['profile_wallpaper', 'app_wallpaper'] as const).map((slot) => (
          <div key={slot} className="mb-5 last:mb-0">
            <div className="mb-2 text-sm font-medium">{slot === 'profile_wallpaper' ? t('settings.profileWallpaper') : t('settings.appWallpaper')}
              <span className="ml-2 text-xs font-normal text-muted">{slot === 'profile_wallpaper' ? t('settings.profileWallpaperHint') : t('settings.appWallpaperHint')}</span>
            </div>
            <div className="flex flex-wrap gap-3">
              <button onClick={() => pickWallpaper(slot, null)}
                className={`grid h-20 w-32 place-items-center rounded-xl border-2 text-xs text-muted ${!profile[slot] ? 'border-accent' : 'border-line'}`}>{t('settings.none')}</button>
              {owned.map((id) => (
                <button key={id} onClick={() => pickWallpaper(slot, id)} title={t(`wallpapers.${id}`)}
                  className={`relative h-20 w-32 overflow-hidden rounded-xl border-2 ${profile[slot] === id ? 'border-accent' : 'border-line'}`}>
                  <WallpaperArt id={id} />
                  <span className="absolute inset-x-0 bottom-0 bg-black/50 px-1.5 py-0.5 text-[10px] text-white">{t(`wallpapers.${id}`)}</span>
                </button>
              ))}
            </div>
          </div>
        ))}
      </section>
    </div>
  )
}

function PresenceSection() {
  const { t } = useTranslation()
  const [hidden, setHidden] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { getPresenceHidden().then(setHidden).catch(() => setHidden(false)) }, [])
  if (hidden === null) return null
  const toggle = async () => {
    setBusy(true)
    try { await setPresenceHidden(!hidden); setHidden(!hidden) } catch { /* yok say */ } finally { setBusy(false) }
  }
  return (
    <section className="card mb-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 className="font-semibold">{t('presence.hide')}</h2>
          <p className="mt-1 text-sm text-muted">{t('presence.hideHint')}</p>
        </div>
        <button role="switch" aria-checked={hidden} aria-label={t('presence.hide')} disabled={busy} onClick={toggle}
          className={`relative h-6 w-11 shrink-0 rounded-full transition disabled:opacity-60 ${hidden ? 'bg-accent' : 'bg-line'}`}>
          <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${hidden ? 'left-[1.375rem]' : 'left-0.5'}`} />
        </button>
      </div>
    </section>
  )
}

function DiscordSection() {
  const { t } = useTranslation()
  const [available, setAvailable] = useState<boolean | null>(null)
  const [on, setOn] = useState(isDiscordEnabled)
  useEffect(() => { discordAvailable().then(setAvailable).catch(() => setAvailable(false)) }, [])
  if (available === null) return null
  const toggle = () => { setDiscordEnabled(!on); setOn(!on) }
  return (
    <section className="card mb-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 className="font-semibold">{t('settings.discord')}</h2>
          <p className="mt-1 text-sm text-muted">{available ? t('settings.discordHint') : t('settings.discordUnavailable')}</p>
        </div>
        <button role="switch" aria-checked={on && available} disabled={!available} onClick={toggle}
          className={`relative h-6 w-11 shrink-0 rounded-full transition disabled:opacity-40 ${on && available ? 'bg-accent' : 'bg-line'}`}>
          <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${on && available ? 'left-[1.375rem]' : 'left-0.5'}`} />
        </button>
      </div>
    </section>
  )
}

function CommunityCoverSection() {
  const { t } = useTranslation()
  const { show } = useCoverPrefs()
  return (
    <section className="card mb-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 className="font-semibold">{t('cover.showCommunity')}</h2>
          <p className="mt-1 text-sm text-muted">{t('cover.showCommunityHint')}</p>
        </div>
        <button role="switch" aria-checked={show} onClick={() => setShowCommunityCovers(!show)}
          className={`relative h-6 w-11 shrink-0 rounded-full transition ${show ? 'bg-accent' : 'bg-line'}`}>
          <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${show ? 'left-[1.375rem]' : 'left-0.5'}`} />
        </button>
      </div>
    </section>
  )
}

function MatureSection() {
  const { t } = useTranslation()
  const [on, setOn] = useState(showMature)
  return (
    <section className="card mb-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 className="font-semibold">{t('writing.showMature')}</h2>
          <p className="mt-1 text-sm text-muted">{t('writing.showMatureHint')}</p>
        </div>
        <button role="switch" aria-checked={on} onClick={() => { setShowMature(!on); setOn(!on) }}
          className={`relative h-6 w-11 shrink-0 rounded-full transition ${on ? 'bg-accent' : 'bg-line'}`}>
          <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${on ? 'left-[1.375rem]' : 'left-0.5'}`} />
        </button>
      </div>
    </section>
  )
}
