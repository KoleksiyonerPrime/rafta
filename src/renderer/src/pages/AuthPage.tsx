import { useEffect, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Loader2, MailCheck } from 'lucide-react'
import { AUTH_REDIRECT, enabledProviders, supabase } from '../lib/supabase'
import { errorKey } from '../lib/api'
import { useAuth } from '../lib/auth'
import { APP_NAME } from '../config'
import UsernameField, { type UsernameState } from '../components/UsernameField'
import PasswordField from '../components/PasswordField'
import { openExternal } from '../lib/native'

/** code: şifre sıfırlama kodu, verify: kayıt doğrulama kodu */
type Mode = 'login' | 'signup' | 'forgot' | 'code' | 'verify'

function GoogleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  )
}

export default function AuthPage() {
  const { t, i18n } = useTranslation()
  const { callbackError } = useAuth()
  const [mode, setMode] = useState<Mode>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [username, setUsername] = useState('')
  const [usernameState, setUsernameState] = useState<UsernameState>('idle')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [code, setCode] = useState('')
  const [googleWaiting, setGoogleWaiting] = useState(false)
  // Google girişi Supabase'de açık değilse düğme hiç gösterilmez (yoksa tarayıcıda hata sayfası açılıyordu)
  const [googleEnabled, setGoogleEnabled] = useState(false)
  useEffect(() => { enabledProviders().then((p) => setGoogleEnabled(p.google)) }, [])

  // Giriş/sıfırlama bağlantısından gelen hata (ör. süresi dolmuş bağlantı) anlaşılır dille
  const cbKey = callbackError ? errorKey({ message: callbackError }) : null
  const cbError = callbackError ? (cbKey === 'errors.generic' ? callbackError : t(cbKey!)) : null
  const switchMode = (m: Mode) => { setMode(m); setError(null); setNotice(null); setCode('') }

  // Kodu yeniden gönderme: Supabase aynı adrese 60 sn'de bir izin verir
  const [cooldown, setCooldown] = useState(0)
  useEffect(() => {
    if (cooldown <= 0) return
    const id = setTimeout(() => setCooldown((c) => c - 1), 1000)
    return () => clearTimeout(id)
  }, [cooldown])
  const [unconfirmed, setUnconfirmed] = useState(false)

  async function resend() {
    if (cooldown > 0) return
    setError(null); setNotice(null)
    try {
      if (mode === 'verify') {
        const { error } = await supabase.auth.resend({ type: 'signup', email: email.trim(), options: { emailRedirectTo: AUTH_REDIRECT } })
        if (error) throw error
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: AUTH_REDIRECT })
        if (error) throw error
      }
      setCooldown(60); setCode('')
      setNotice(t('auth.codeResent'))
    } catch (err) { setError(t(errorKey(err))) }
  }

  /** Doğrulanmamış hesapla giriş denenince: kodu gönder, kod ekranına geç */
  async function confirmNow() {
    setMode('verify'); setUnconfirmed(false); setError(null); setCode('')
    const { error } = await supabase.auth.resend({ type: 'signup', email: email.trim(), options: { emailRedirectTo: AUTH_REDIRECT } })
    if (error) setError(t(errorKey(error))); else setCooldown(60)
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true); setError(null); setNotice(null); setUnconfirmed(false)
    try {
      if (mode === 'login') {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
        if (error && error.message.includes('Email not confirmed')) setUnconfirmed(true)
        if (error) throw error
      } else if (mode === 'signup') {
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            emailRedirectTo: AUTH_REDIRECT,
            data: { username, display_name: displayName.trim() || username, locale: i18n.language === 'en' ? 'en' : 'tr' }
          }
        })
        if (error) throw error
        // E-posta onayı açıksa kod ekranına geç (bağlantı da çalışır)
        if (!data.session) { setMode('verify'); setCode(''); setCooldown(60) }
      } else if (mode === 'forgot') {
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: AUTH_REDIRECT })
        if (error) throw error
        setMode('code'); setCode(''); setCooldown(60)
      } else if (mode === 'verify') {
        // Kayıt kodu doğrulanınca oturum açılır, uygulama kendiliğinden açılır
        const { error } = await supabase.auth.verifyOtp({ email: email.trim(), token: code, type: 'signup' })
        if (error) throw error
      } else {
        // E-postadaki kod: doğrulanınca oturum açılır ve yeni şifre ekranı gelir (PASSWORD_RECOVERY)
        const { error } = await supabase.auth.verifyOtp({ email: email.trim(), token: code, type: 'recovery' })
        if (error) throw error
      }
    } catch (err) {
      setError(t(errorKey(err)))
    } finally {
      setBusy(false)
    }
  }

  async function google() {
    setError(null)
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: AUTH_REDIRECT, skipBrowserRedirect: true, queryParams: { prompt: 'select_account' } }
    })
    if (error || !data.url) return setError(t(errorKey(error)))
    setGoogleWaiting(true)
    await openExternal(data.url)
  }

  const canSubmit =
    email.includes('@') &&
    (mode === 'forgot' || (mode === 'code' || mode === 'verify' ? /^\d{6,10}$/.test(code) : password.length >= (mode === 'signup' ? 8 : 1))) &&
    (mode !== 'signup' || usernameState === 'available')

  return (
    <div className="grid h-full grid-cols-1 lg:grid-cols-2">
      {/* Sol: tanıtım */}
      <div className="relative hidden overflow-hidden bg-gradient-to-br from-accent/30 via-bg to-accent-2/20 p-12 lg:flex lg:flex-col lg:justify-end">
        <div className="absolute -left-20 -top-20 h-80 w-80 rounded-full bg-accent/30 blur-3xl" />
        <div className="absolute -bottom-24 right-0 h-80 w-80 rounded-full bg-accent-2/20 blur-3xl" />
        <div className="relative">
          <div className="mb-3 text-4xl font-bold tracking-tight">{APP_NAME}</div>
          <p className="max-w-sm text-lg text-muted">{t('auth.tagline')}</p>
        </div>
      </div>

      {/* Sağ: form */}
      <div className="flex items-center justify-center p-8">
        <div className="w-full max-w-sm">
          <div className="mb-6 flex justify-end gap-1 text-xs">
            {(['tr', 'en'] as const).map((l) => (
              <button key={l} onClick={() => i18n.changeLanguage(l)}
                className={`rounded-lg px-2.5 py-1 uppercase ${i18n.language === l ? 'bg-panel-2 text-text' : 'text-muted'}`}>{l}</button>
            ))}
          </div>

          <h1 className="mb-6 text-2xl font-semibold tracking-tight">
            {mode === 'login' ? t('auth.login') : mode === 'signup' ? t('auth.signup') : mode === 'verify' ? t('auth.verifyTitle') : t('auth.forgot')}
          </h1>
          {(mode === 'code' || mode === 'verify') && <p className="-mt-3 mb-5 text-sm text-muted">{t('auth.codeSent', { email: email.trim() })}</p>}

          {notice && (mode === 'code' || mode === 'verify') && (
            <p className="anim-pop mb-4 flex items-center gap-2 rounded-lg bg-accent-2/10 px-3 py-2 text-sm text-accent-2"><MailCheck size={15} />{notice}</p>
          )}
          {notice && mode !== 'code' && mode !== 'verify' ? (
            <div className="card flex gap-3 text-sm">
              <MailCheck className="shrink-0 text-accent-2" size={20} />
              <div>
                <p>{notice}</p>
                <button className="mt-3 text-accent hover:underline" onClick={() => switchMode('login')}>{t('auth.login')}</button>
              </div>
            </div>
          ) : (
            <>
              {mode !== 'forgot' && mode !== 'code' && mode !== 'verify' && googleEnabled && (
                <>
                  <button onClick={google} className="btn btn-ghost w-full">
                    <GoogleIcon /> {t('auth.google')}
                  </button>
                  {googleWaiting && <p className="mt-2 text-xs text-muted">{t('auth.googleWaiting')}</p>}
                  <div className="my-5 flex items-center gap-3 text-xs text-muted">
                    <div className="h-px flex-1 bg-line" />{t('common.or')}<div className="h-px flex-1 bg-line" />
                  </div>
                </>
              )}

              <form onSubmit={submit} className="flex flex-col gap-4">
                {mode === 'signup' && (
                  <>
                    <div>
                      <label className="label">{t('auth.displayName')}</label>
                      <input className="input" value={displayName} maxLength={60} onChange={(e) => setDisplayName(e.target.value)} />
                    </div>
                    <UsernameField value={username} onChange={setUsername} onState={setUsernameState} />
                  </>
                )}
                {mode === 'code' || mode === 'verify' ? (
                  <div>
                    <label className="label">{t('auth.code')}</label>
                    <input className="input text-center text-xl tracking-[0.5em] tabular-nums" inputMode="numeric" autoComplete="one-time-code" autoFocus
                      maxLength={10} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} placeholder="••••••" />
                    <p className="mt-1.5 text-xs text-muted">{t(mode === 'verify' ? 'auth.verifyHint' : 'auth.codeHint')}</p>
                  </div>
                ) : (
                  <div>
                    <label className="label">{t('auth.email')}</label>
                    <input className="input" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
                  </div>
                )}
                {mode !== 'forgot' && mode !== 'code' && mode !== 'verify' && (
                  <PasswordField
                    label={t('auth.password')}
                    value={password}
                    onChange={setPassword}
                    showStrength={mode === 'signup'}
                    autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                  />
                )}
                {mode === 'login' && (
                  <button type="button" onClick={() => switchMode('forgot')} className="-mt-2 self-end text-xs text-muted hover:text-text">
                    {t('auth.forgot')}
                  </button>
                )}

                {(error || cbError) && (
                  <div className="anim-pop rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-300">
                    {error ?? cbError}
                    {unconfirmed && <button type="button" className="mt-1 block font-medium text-accent hover:underline" onClick={confirmNow}>{t('auth.confirmNow')}</button>}
                  </div>
                )}

                <button className="btn btn-primary" disabled={!canSubmit || busy}>
                  {busy && <Loader2 size={16} className="animate-spin" />}
                  {mode === 'login' ? t('auth.login') : mode === 'signup' ? t('auth.signup') : mode === 'code' || mode === 'verify' ? t('auth.verifyCode') : t('auth.sendReset')}
                </button>
                {(mode === 'code' || mode === 'verify') && (
                  <div className="-mt-1 flex items-center justify-between text-xs text-muted">
                    <button type="button" onClick={resend} disabled={cooldown > 0} className="hover:text-text disabled:hover:text-muted" data-testid="resend">
                      {cooldown > 0 ? t('auth.resendIn', { s: cooldown }) : t('auth.resendCode')}
                    </button>
                    <button type="button" onClick={() => switchMode(mode === 'verify' ? 'signup' : 'forgot')} className="hover:text-text">{t('auth.changeEmail')}</button>
                  </div>
                )}
              </form>
            </>
          )}

          <p className="mt-6 text-center text-sm text-muted">
            {mode === 'login' ? (
              <>{t('auth.noAccount')} <button className="text-accent hover:underline" onClick={() => switchMode('signup')}>{t('auth.signup')}</button></>
            ) : (
              <>{t('auth.haveAccount')} <button className="text-accent hover:underline" onClick={() => switchMode('login')}>{t('auth.login')}</button></>
            )}
          </p>
        </div>
      </div>
    </div>
  )
}
