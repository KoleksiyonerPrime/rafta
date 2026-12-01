import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, Loader2, X } from 'lucide-react'
import { isUsernameAvailable, USERNAME_RE } from '../lib/api'

export type UsernameState = 'idle' | 'checking' | 'available' | 'taken' | 'invalid'

/** Yazarken (400 ms gecikmeyle) "müsait mi?" kontrolü yapan kullanıcı adı alanı */
export default function UsernameField({ value, onChange, onState, original }: {
  value: string
  onChange: (v: string) => void
  onState: (s: UsernameState) => void
  original?: string
}) {
  const { t } = useTranslation()
  const [state, setState] = useState<UsernameState>('idle')

  useEffect(() => {
    let alive = true
    const set = (s: UsernameState) => { if (alive) { setState(s); onState(s) } }
    if (!value) return set('idle')
    if (original && value.toLowerCase() === original.toLowerCase()) return set('available')
    if (!USERNAME_RE.test(value)) return set('invalid')
    set('checking')
    const timer = setTimeout(() => {
      isUsernameAvailable(value).then((ok) => set(ok ? 'available' : 'taken')).catch(() => set('idle'))
    }, 400)
    return () => { alive = false; clearTimeout(timer) }
  }, [value, original, onState])

  const hint = {
    idle: null,
    checking: <span className="flex items-center gap-1 text-muted"><Loader2 size={12} className="animate-spin" />{t('username.checking')}</span>,
    available: <span className="flex items-center gap-1 text-accent-2"><Check size={12} />{t('username.available')}</span>,
    taken: <span className="flex items-center gap-1 text-red-400"><X size={12} />{t('username.taken')}</span>,
    invalid: <span className="text-amber-400">{t('username.invalid')}</span>
  }[state]

  return (
    <div>
      <label className="label">{t('auth.username')}</label>
      <div className="relative">
        <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm text-muted">@</span>
        <input
          className="input pl-8"
          value={value}
          maxLength={30}
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => onChange(e.target.value.replace(/\s/g, ''))}
        />
      </div>
      <div className="mt-1 min-h-4 text-xs">{hint}</div>
    </div>
  )
}
