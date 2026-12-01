import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Eye, EyeOff } from 'lucide-react'

export function passwordScore(p: string): number {
  if (p.length < 8) return 0
  let s = 1
  if (p.length >= 12) s++
  if (/[a-zçğıöşü]/.test(p) && /[A-ZÇĞİÖŞÜ]/.test(p)) s++
  if (/\d/.test(p) && /[^A-Za-z0-9]/.test(p)) s++
  return Math.min(s, 4)
}

export default function PasswordField({ value, onChange, label, showStrength = false, autoComplete }: {
  value: string
  onChange: (v: string) => void
  label: string
  showStrength?: boolean
  autoComplete: string
}) {
  const { t } = useTranslation()
  const [visible, setVisible] = useState(false)
  const score = passwordScore(value)
  const colors = ['bg-red-500', 'bg-red-400', 'bg-amber-400', 'bg-accent-2', 'bg-accent-2']

  return (
    <div>
      <label className="label">{label}</label>
      <div className="relative">
        <input
          className="input pr-10"
          type={visible ? 'text' : 'password'}
          value={value}
          autoComplete={autoComplete}
          onChange={(e) => onChange(e.target.value)}
        />
        <button
          type="button"
          title={visible ? t('auth.hidePassword') : t('auth.showPassword')}
          onClick={() => setVisible((v) => !v)}
          className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted hover:text-text"
        >
          {visible ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>
      </div>
      {showStrength && (
        <div className="mt-2 flex items-center gap-2">
          <div className="flex flex-1 gap-1">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className={`h-1 flex-1 rounded-full ${value && i < Math.max(score, 1) ? colors[score] : 'bg-line'}`} />
            ))}
          </div>
          <span className="w-16 text-right text-xs text-muted">
            {value ? t(`auth.strength.${Math.max(score, 0)}`) : t('auth.passwordHint')}
          </span>
        </div>
      )}
    </div>
  )
}
