import { useEffect, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Check, Headphones, Moon, Palette, ShieldCheck, SlidersHorizontal, Store, Sun, SunMoon } from 'lucide-react'
import WallpaperArt from '../components/WallpaperArt'
import { useAuth } from '../lib/auth'
import { updateProfile } from '../lib/api'
import { myItems, onPointsChanged, setWallpaper } from '../lib/points'
import { setShowMature, showMature } from '../lib/writing'
import { autoOf, saveAppearance, saveAutoTheme, saveScale, systemIsDark, THEMES, type AutoTheme, type Scale, type ThemeId } from '../lib/theme'
import { discordAvailable, isDiscordEnabled, setDiscordEnabled } from '../lib/discord'
import { setShowCommunityCovers, useCoverPrefs } from '../lib/coverPrefs'
import { NowPlayingSection, PeopleSafetySection } from '../components/safety/SafetySettings'
import AudioSettings from '../components/call/AudioSettings'
import { getPresenceHidden, setPresenceHidden } from '../lib/chat'
import ShareLinkButton from '../components/ShareLinkButton'
import { webProfileUrl } from '../lib/share'
import { setWallpaperMotion, useWallpaperMotion } from '../lib/motion'

export default function SettingsPage() {
  const { t, i18n } = useTranslation()
  const { profile, refreshProfile } = useAuth()
  const [owned, setOwned] = useState<string[]>([])
  const [sysDark, setSysDark] = useState(systemIsDark)
  const [params, setParams] = useSearchParams()
  const tab: Tab = (TABS.find((x) => x.key === params.get('tab'))?.key) ?? 'appearance'
  const setTab = (k: Tab) => setParams(k === 'appearance' ? {} : { tab: k }, { replace: true })

  useEffect(() => {
    const mq = matchMedia('(prefers-color-scheme: dark)')
    const on = () => setSysDark(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])

  useEffect(() => {
    const load = () => myItems().then((s) => setOwned([...s])).catch(() => {})
    load()
    return onPointsChanged(load)
  }, [])

  if (!profile) return null
  const theme = profile.ui_theme ?? 'night'
  const scale = profile.ui_scale ?? 'md'

  const auto = autoOf(profile)
  const isLight = (id: ThemeId) => !!THEMES.find((x) => x.id === id)?.light

  async function setAppearance(th: ThemeId, sc: Scale) {
    await saveAppearance(profile!.id, th, sc)
    await refreshProfile()
  }

  async function setScale(sc: Scale) {
    await saveScale(profile!.id, theme, sc, auto)
    await refreshProfile()
  }

  async function setAuto(a: AutoTheme | null) {
    await saveAutoTheme(profile!.id, theme, scale, a)
    await refreshProfile()
  }

  async function pickWallpaper(slot: 'profile_wallpaper' | 'app_wallpaper', id: string | null) {
    await setWallpaper(profile!.id, slot, id)
    await refreshProfile()
  }

  const appearance = (
    <>
      <section className="card mb-5">
        <h2 className="mb-4 font-semibold">{t('settings.theme')}</h2>
        <div className="mb-5 flex items-center justify-between gap-4 rounded-xl bg-panel-2/60 p-3">
          <div>
            <div className="flex items-center gap-2 font-medium"><SunMoon size={17} className="text-accent" />{t('settings.autoTheme')}</div>
            <p className="mt-0.5 text-sm text-muted">{t('settings.autoThemeHint')}</p>
          </div>
          <Toggle on={!!auto} label={t('settings.autoTheme')} testId="auto-theme"
            onChange={() => setAuto(auto ? null : { dark: isLight(theme) ? 'night' : theme, light: isLight(theme) ? theme : 'paper' })} />
        </div>
        {auto ? (
          (['dark', 'light'] as const).map((mode) => (
            <div key={mode} className="mb-5 last:mb-0">
              <div className="mb-2 flex items-center gap-2 text-sm font-medium">
                {mode === 'dark' ? <Moon size={15} /> : <Sun size={15} />}{t(`settings.autoFor.${mode}`)}
                {sysDark === (mode === 'dark') && <span className="rounded-full bg-accent/15 px-2 py-0.5 text-[11px] text-accent">{t('settings.autoNow')}</span>}
              </div>
              <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
                {THEMES.filter((th) => !!th.light === (mode === 'light')).map((th) => (
                  <ThemeCard key={th.id} th={th} small active={auto[mode] === th.id} label={t(`settings.themes.${th.id}`)}
                    onClick={() => setAuto({ ...auto, [mode]: th.id })} />
                ))}
              </div>
            </div>
          ))
        ) : (
          <div className="grid grid-cols-3 gap-3 lg:grid-cols-4">
            {THEMES.map((th) => (
              <ThemeCard key={th.id} th={th} small active={theme === th.id} label={t(`settings.themes.${th.id}`)} onClick={() => setAppearance(th.id, scale)} />
            ))}
          </div>
        )}
      </section>

      <section className="card mb-5 divide-y divide-line/60 !py-1">
        <Row title={t('settings.scale')}>
          <div className="flex gap-1 rounded-xl bg-panel-2 p-1">
            {(['sm', 'md', 'lg'] as const).map((s) => (
              <button key={s} onClick={() => setScale(s)}
                className={`rounded-lg px-3 py-1 transition ${scale === s ? 'bg-accent text-white' : 'text-muted hover:text-text'} ${s === 'sm' ? 'text-xs' : s === 'lg' ? 'text-base' : 'text-sm'}`}>
                {t(`settings.scales.${s}`)}
              </button>
            ))}
          </div>
        </Row>
        <Row title={t('common.language')}>
          <select className="input w-40" value={i18n.language} onChange={(e) => { i18n.changeLanguage(e.target.value); updateProfile(profile.id, { locale: e.target.value as 'tr' | 'en' }) }}>
            <option value="tr">Türkçe</option><option value="en">English</option>
          </select>
        </Row>
      </section>

      <section className="card">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-semibold">{t('settings.wallpapers')}</h2>
          <Link to="/shop" className="flex items-center gap-1.5 text-sm text-accent hover:underline"><Store size={14} />{t('settings.getMore')}</Link>
        </div>
        <div className="mb-5 border-b border-line/60 pb-1"><WallpaperMotionRow /></div>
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
    </>
  )

  const body = tab === 'appearance' ? appearance
    : tab === 'privacy' ? (
      <>
        <section className="card mb-5 divide-y divide-line/60 !py-1"><PresenceRow /><WebProfileRow /></section>
        <NowPlayingSection />
        <PeopleSafetySection />
      </>
    ) : tab === 'content' ? (
      <section className="card divide-y divide-line/60 !py-1"><CommunityCoverRow /><MatureRow /></section>
    ) : (
      <>
        <section className="card mb-5">
          <h2 className="font-semibold">{t('audio.title')}</h2>
          <p className="mb-2 mt-1 text-sm text-muted">{t('audio.settingsHint')}</p>
          <AudioSettings />
        </section>
        <section className="card divide-y divide-line/60 !py-1"><DiscordRow /></section>
      </>
    )

  return (
    <div className="mx-auto max-w-5xl p-8 max-md:p-4">
      <h1 className="mb-6 text-3xl font-semibold tracking-tight max-md:mb-4 max-md:text-2xl">{t('settings.title')}</h1>
      <div className="flex gap-8 max-md:flex-col max-md:gap-4">
        <nav className="flex w-48 shrink-0 flex-col gap-0.5 max-md:w-auto max-md:flex-row max-md:overflow-x-auto max-md:[scrollbar-width:none]" data-testid="settings-tabs">
          {TABS.map(({ key, icon: Icon }) => (
            <button key={key} onClick={() => setTab(key)}
              className={`flex shrink-0 items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm transition ${
                tab === key ? 'bg-accent/12 font-medium text-text [&_svg]:text-accent' : 'text-muted hover:bg-panel-2/70 hover:text-text'}`}>
              <Icon size={16} />{t(`settings.tabs.${key}`)}
            </button>
          ))}
        </nav>
        <div key={tab} className="anim-rise min-w-0 flex-1">{body}</div>
      </div>
    </div>
  )
}

const TABS = [
  { key: 'appearance', icon: Palette },
  { key: 'privacy', icon: ShieldCheck },
  { key: 'content', icon: SlidersHorizontal },
  { key: 'devices', icon: Headphones }
] as const
type Tab = (typeof TABS)[number]['key']

/** Aç/kapa düğmesi */
function Toggle({ on, onChange, label, disabled, testId }: { on: boolean; onChange: () => void; label: string; disabled?: boolean; testId?: string }) {
  return (
    <button role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={onChange} data-testid={testId}
      className={`relative h-6 w-11 shrink-0 rounded-full transition disabled:opacity-40 ${on ? 'bg-accent' : 'bg-line'}`}>
      <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${on ? 'left-[1.375rem]' : 'left-0.5'}`} />
    </button>
  )
}

/** Ayar satırı: solda başlık + açıklama, sağda denetim */
function Row({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 py-3.5">
      <div className="min-w-0">
        <div className="font-medium">{title}</div>
        {hint && <p className="mt-0.5 text-sm text-muted">{hint}</p>}
      </div>
      {children}
    </div>
  )
}

/** Tema önizleme kartı: kenar çubuğu + kart + düğme */
function ThemeCard({ th, active, label, onClick, small = false }: {
  th: (typeof THEMES)[number]; active: boolean; label: string; onClick: () => void; small?: boolean
}) {
  return (
    <button onClick={onClick}
      className={`overflow-hidden rounded-2xl border-2 text-left transition ${active ? 'border-accent' : 'border-line hover:border-muted'}`}>
      <div className={`flex gap-2 p-2 ${small ? 'h-16' : 'h-24'}`} style={{ background: th.bg }}>
        <div className="w-1/4 rounded-md" style={{ background: th.panel }} />
        <div className="flex flex-1 flex-col gap-1.5 rounded-md p-2" style={{ background: th.panel }}>
          <div className="h-2 w-3/4 rounded" style={{ background: th.text, opacity: 0.8 }} />
          {!small && <div className="h-2 w-1/2 rounded" style={{ background: th.text, opacity: 0.35 }} />}
          <div className="mt-auto flex gap-1.5">
            <div className={`rounded ${small ? 'h-3 w-8' : 'h-4 w-12'}`} style={{ background: th.accent }} />
            <div className={`rounded-full ${small ? 'h-3 w-3' : 'h-4 w-4'}`} style={{ background: th.accent2 }} />
          </div>
        </div>
      </div>
      <div className={`flex items-center justify-between bg-panel-2 px-3 ${small ? 'py-1.5 text-xs' : 'py-2 text-sm'}`}>
        {label}
        {active && <Check size={small ? 13 : 15} className="text-accent" />}
      </div>
    </button>
  )
}

function PresenceRow() {
  const { t } = useTranslation()
  const [hidden, setHidden] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { getPresenceHidden().then(setHidden).catch(() => setHidden(false)) }, [])
  const toggle = async () => {
    setBusy(true)
    try { await setPresenceHidden(!hidden); setHidden(!hidden) } catch { /* yok say */ } finally { setBusy(false) }
  }
  return (
    <Row title={t('presence.hide')} hint={t('presence.hideHint')}>
      <Toggle on={!!hidden} label={t('presence.hide')} disabled={busy || hidden === null} onChange={toggle} />
    </Row>
  )
}

function DiscordRow() {
  const { t } = useTranslation()
  const [available, setAvailable] = useState<boolean | null>(null)
  const [on, setOn] = useState(isDiscordEnabled)
  useEffect(() => { discordAvailable().then(setAvailable).catch(() => setAvailable(false)) }, [])
  return (
    <Row title={t('settings.discord')} hint={available === false ? t('settings.discordUnavailable') : t('settings.discordHint')}>
      <Toggle on={on && !!available} label={t('settings.discord')} disabled={!available} onChange={() => { setDiscordEnabled(!on); setOn(!on) }} />
    </Row>
  )
}

function CommunityCoverRow() {
  const { t } = useTranslation()
  const { show } = useCoverPrefs()
  return (
    <Row title={t('cover.showCommunity')} hint={t('cover.showCommunityHint')}>
      <Toggle on={show} label={t('cover.showCommunity')} onChange={() => setShowCommunityCovers(!show)} />
    </Row>
  )
}

function WebProfileRow() {
  const { t } = useTranslation()
  const { profile, refreshProfile } = useAuth()
  const [busy, setBusy] = useState(false)
  if (!profile) return null
  const on = !!profile.web_visible && !profile.is_private
  const toggle = async () => {
    setBusy(true)
    try { await updateProfile(profile.id, { web_visible: !profile.web_visible }); await refreshProfile() } catch { /* yok say */ } finally { setBusy(false) }
  }
  return (
    <div>
      <Row title={t('share.webVisible')} hint={profile.is_private ? t('share.webPrivate') : t('share.webVisibleHint')}>
        <Toggle on={on} label={t('share.webVisible')} disabled={busy || profile.is_private} onChange={toggle} testId="web-visible" />
      </Row>
      {on && <div className="-mt-1 flex justify-end pb-3"><ShareLinkButton url={webProfileUrl(profile.username)} label={t('share.copyLink')} className="btn btn-ghost !py-1.5 text-xs" /></div>}
    </div>
  )
}

function WallpaperMotionRow() {
  const { t } = useTranslation()
  const on = useWallpaperMotion()
  return (
    <Row title={t('settings.wallpaperMotion')} hint={t('settings.wallpaperMotionHint')}>
      <Toggle on={on} label={t('settings.wallpaperMotion')} onChange={() => setWallpaperMotion(!on)} testId="wallpaper-motion" />
    </Row>
  )
}

function MatureRow() {
  const { t } = useTranslation()
  const [on, setOn] = useState(showMature)
  return (
    <Row title={t('writing.showMature')} hint={t('writing.showMatureHint')}>
      <Toggle on={on} label={t('writing.showMature')} onChange={() => { setShowMature(!on); setOn(!on) }} />
    </Row>
  )
}
