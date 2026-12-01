import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Loader2 } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { errorKey, updateProfile } from '../lib/api'
import Avatar from '../components/Avatar'
import UsernameField, { type UsernameState } from '../components/UsernameField'

/** Google ile ilk kez giren kullanıcıya kullanıcı adı seçtirir */
export default function Onboarding() {
  const { t } = useTranslation()
  const { profile, refreshProfile } = useAuth()
  const [username, setUsername] = useState(profile?.username ?? '')
  const [displayName, setDisplayName] = useState(profile?.display_name ?? '')
  const [state, setState] = useState<UsernameState>('idle')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!profile) return
    setBusy(true); setError(null)
    try {
      await updateProfile(profile.id, { username, display_name: displayName.trim() || username, onboarded: true })
      await refreshProfile()
    } catch (err) {
      setError(t(errorKey(err)))
      setBusy(false)
    }
  }

  return (
    <div className="grid h-full place-items-center p-8">
      <form onSubmit={submit} className="card flex w-full max-w-sm flex-col gap-4">
        <div className="flex flex-col items-center gap-3 text-center">
          <Avatar profile={profile} size="lg" />
          <h1 className="text-2xl font-semibold">{t('onboarding.title')}</h1>
          <p className="text-sm text-muted">{t('onboarding.body')}</p>
        </div>
        <div>
          <label className="label">{t('auth.displayName')}</label>
          <input className="input" value={displayName} maxLength={60} onChange={(e) => setDisplayName(e.target.value)} />
        </div>
        <UsernameField value={username} onChange={setUsername} onState={setState} original={profile?.username} />
        {error && <p className="text-sm text-red-300">{error}</p>}
        <button className="btn btn-primary" disabled={state !== 'available' || busy}>
          {busy && <Loader2 size={16} className="animate-spin" />}{t('onboarding.continue')}
        </button>
      </form>
    </div>
  )
}
