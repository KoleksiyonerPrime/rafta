import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Camera, Loader2, Plus, X } from 'lucide-react'
import Modal from './Modal'
import Avatar from './Avatar'
import WorkCover from './WorkCover'
import FavoritePicker from './FavoritePicker'
import UsernameField, { type UsernameState } from './UsernameField'
import { errorKey, setFavorite, setGoal, updateProfile, uploadProfileImage } from '../lib/api'
import { WORK_TYPES, type Favorite, type Profile, type WorkType, type YearlyGoal } from '../lib/types'

export default function EditProfileModal({ profile, favorites, goals, year, onClose, onSaved }: {
  profile: Profile
  favorites: Favorite[]
  goals: YearlyGoal[]
  year: number
  onClose: () => void
  onSaved: () => Promise<void>
}) {
  const { t, i18n } = useTranslation()
  const [displayName, setDisplayName] = useState(profile.display_name ?? '')
  const [username, setUsername] = useState(profile.username)
  const [usernameState, setUsernameState] = useState<UsernameState>('available')
  const [bio, setBio] = useState(profile.bio ?? '')
  const [isPrivate, setIsPrivate] = useState(profile.is_private)
  const [locale, setLocale] = useState(profile.locale)
  const [avatarUrl, setAvatarUrl] = useState(profile.avatar_url)
  const [coverUrl, setCoverUrl] = useState(profile.cover_url)
  const [goalInputs, setGoalInputs] = useState<Record<WorkType, string>>(() =>
    Object.fromEntries(WORK_TYPES.map((wt) => [wt, String(goals.find((g) => g.work_type === wt)?.target ?? '')])) as Record<WorkType, string>
  )
  const [favs, setFavs] = useState(favorites)
  const [picking, setPicking] = useState<number | null>(null)
  const [uploading, setUploading] = useState<'avatar' | 'cover' | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const avatarInput = useRef<HTMLInputElement>(null)
  const coverInput = useRef<HTMLInputElement>(null)

  async function upload(kind: 'avatar' | 'cover', file: File | undefined) {
    if (!file) return
    if (file.size > 10 * 1024 * 1024) return setError(t('errors.imageTooLarge'))
    setUploading(kind); setError(null)
    try {
      const url = await uploadProfileImage(profile.id, file, kind)
      if (kind === 'avatar') setAvatarUrl(url)
      else setCoverUrl(url)
    } catch (e) {
      setError(t(errorKey(e)))
    } finally {
      setUploading(null)
    }
  }

  async function pickFavorite(position: number, work: Favorite['work'] | null) {
    setPicking(null)
    try {
      await setFavorite(position, work?.id ?? null)
      setFavs((cur) => {
        const rest = cur.filter((f) => f.position !== position && f.work.id !== work?.id)
        return work ? [...rest, { position, work }].sort((a, b) => a.position - b.position) : rest
      })
    } catch (e) {
      setError(t(errorKey(e)))
    }
  }

  async function save() {
    setBusy(true); setError(null)
    try {
      await updateProfile(profile.id, {
        display_name: displayName.trim() || username,
        username,
        bio: bio.trim() || null,
        is_private: isPrivate,
        locale,
        avatar_url: avatarUrl,
        cover_url: coverUrl
      })
      for (const wt of WORK_TYPES) {
        const n = parseInt(goalInputs[wt], 10)
        const old = goals.find((g) => g.work_type === wt)?.target
        const next = Number.isFinite(n) && n > 0 ? n : null
        if ((old ?? null) !== next) await setGoal(year, wt, next)
      }
      if (locale !== i18n.language) i18n.changeLanguage(locale)
      await onSaved()
      onClose()
    } catch (e) {
      setError(t(errorKey(e)))
      setBusy(false)
    }
  }

  return (
    <Modal title={t('editProfile.title')} onClose={onClose} wide>
      <div className="flex flex-col gap-5">
        {/* Kapak + avatar */}
        <div className="relative">
          <button onClick={() => coverInput.current?.click()}
            className="group relative block h-32 w-full overflow-hidden rounded-xl bg-gradient-to-r from-accent/40 to-accent-2/30">
            {coverUrl && <img src={coverUrl} className="h-full w-full object-cover" />}
            <span className="absolute inset-0 grid place-items-center bg-black/40 opacity-0 transition group-hover:opacity-100">
              {uploading === 'cover' ? <Loader2 className="animate-spin" /> : <span className="flex items-center gap-2 text-sm"><Camera size={16} />{t('editProfile.cover')}</span>}
            </span>
          </button>
          <button onClick={() => avatarInput.current?.click()} className="group absolute -bottom-8 left-5 rounded-full ring-4 ring-panel">
            <Avatar profile={{ ...profile, avatar_url: avatarUrl, display_name: displayName }} size="lg" className="!h-20 !w-20" />
            <span className="absolute inset-0 grid place-items-center rounded-full bg-black/50 opacity-0 transition group-hover:opacity-100">
              {uploading === 'avatar' ? <Loader2 className="animate-spin" size={18} /> : <Camera size={18} />}
            </span>
          </button>
          <input ref={coverInput} type="file" accept="image/*" hidden onChange={(e) => upload('cover', e.target.files?.[0])} />
          <input ref={avatarInput} type="file" accept="image/*" hidden onChange={(e) => upload('avatar', e.target.files?.[0])} />
        </div>

        <div className="mt-10 grid grid-cols-2 gap-4">
          <div>
            <label className="label">{t('auth.displayName')}</label>
            <input className="input" value={displayName} maxLength={60} onChange={(e) => setDisplayName(e.target.value)} />
          </div>
          <UsernameField value={username} onChange={setUsername} onState={setUsernameState} original={profile.username} />
        </div>

        <div>
          <label className="label flex justify-between"><span>{t('editProfile.bio')}</span><span>{bio.length}/500</span></label>
          <textarea className="input bidi h-24 resize-none" maxLength={500} value={bio} onChange={(e) => setBio(e.target.value)} />
        </div>

        <div className="grid grid-cols-2 gap-4">
          <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-line p-3">
            <input type="checkbox" className="mt-1 accent-[var(--color-accent)]" checked={isPrivate} onChange={(e) => setIsPrivate(e.target.checked)} />
            <span>
              <span className="block text-sm font-medium">{t('editProfile.privateAccount')}</span>
              <span className="text-xs text-muted">{t('editProfile.privateHint')}</span>
            </span>
          </label>
          <div>
            <label className="label">{t('common.language')}</label>
            <select className="input" value={locale} onChange={(e) => setLocale(e.target.value as 'tr' | 'en')}>
              <option value="tr">Türkçe</option>
              <option value="en">English</option>
            </select>
          </div>
        </div>

        <div>
          <h3 className="mb-2 text-sm font-semibold">{t('editProfile.goalsTitle', { year })}</h3>
          <div className="grid grid-cols-4 gap-3 max-sm:grid-cols-2">
            {WORK_TYPES.map((wt) => (
              <div key={wt}>
                <label className="label">{t(`type.${wt}`)}</label>
                <input className="input" type="number" min={0} max={10000} placeholder={t('editProfile.goalPlaceholder')}
                  value={goalInputs[wt]} onChange={(e) => setGoalInputs((g) => ({ ...g, [wt]: e.target.value }))} />
              </div>
            ))}
          </div>
        </div>

        <div>
          <h3 className="text-sm font-semibold">{t('editProfile.favoritesTitle')}</h3>
          <p className="mb-2 text-xs text-muted">{t('editProfile.favoritesHint')}</p>
          <div className="grid grid-cols-4 gap-3">
            {[1, 2, 3, 4].map((pos) => {
              const fav = favs.find((f) => f.position === pos)
              return fav ? (
                <div key={pos} className="group relative">
                  <WorkCover work={fav.work} />
                  <button onClick={() => pickFavorite(pos, null)} title={t('common.remove')}
                    className="absolute right-1.5 top-1.5 rounded-full bg-black/70 p-1 opacity-0 transition group-hover:opacity-100"><X size={14} /></button>
                </div>
              ) : (
                <button key={pos} onClick={() => setPicking(pos)}
                  className="grid aspect-[2/3] place-items-center rounded-xl border border-dashed border-line text-muted transition hover:border-accent hover:text-accent">
                  <Plus size={20} />
                </button>
              )
            })}
          </div>
        </div>

        {error && <p className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p>}

        <div className="flex justify-end gap-2">
          <button className="btn btn-ghost" onClick={onClose}>{t('common.cancel')}</button>
          <button className="btn btn-primary" onClick={save} disabled={busy || !!uploading || usernameState !== 'available'}>
            {busy && <Loader2 size={16} className="animate-spin" />}{t('common.save')}
          </button>
        </div>
      </div>

      {picking !== null && <FavoritePicker onClose={() => setPicking(null)} onPick={(w) => pickFavorite(picking, w)} />}
    </Modal>
  )
}
