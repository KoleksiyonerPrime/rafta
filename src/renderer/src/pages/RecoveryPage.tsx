import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Loader2 } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { errorKey } from '../lib/api'
import PasswordField from '../components/PasswordField'

export default function RecoveryPage() {
  const { t } = useTranslation()
  const { finishRecovery } = useAuth()
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true); setError(null)
    const { error } = await supabase.auth.updateUser({ password })
    setBusy(false)
    if (error) return setError(t(errorKey(error)))
    finishRecovery()
  }

  return (
    <div className="grid h-full place-items-center p-8">
      <form onSubmit={submit} className="card flex w-full max-w-sm flex-col gap-4">
        <h1 className="text-xl font-semibold">{t('auth.newPasswordTitle')}</h1>
        <PasswordField label={t('auth.newPassword')} value={password} onChange={setPassword} showStrength autoComplete="new-password" />
        {error && <p className="text-sm text-red-300">{error}</p>}
        <button className="btn btn-primary" disabled={password.length < 8 || busy}>
          {busy && <Loader2 size={16} className="animate-spin" />}{t('common.save')}
        </button>
      </form>
    </div>
  )
}
