import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Download, RefreshCw } from 'lucide-react'
import { APP_NAME } from '../config'
import { isNative } from '../lib/platform'
import NativeUpdateGate from './NativeUpdateGate'

/**
 * Güncellemeler zorunlu: açılışta yeni sürüm denetlenir ve varsa uygulama açılmadan kurulur (giriş ekranı dahil).
 * Uygulama açıkken yeni sürüm gelirse ekran kilitlenir, iner ve kendiliğinden yeniden başlar.
 */
export default function UpdateGate({ children }: { children: React.ReactNode }) {
  if (isNative) return <NativeUpdateGate>{children}</NativeUpdateGate>
  return <DesktopUpdateGate>{children}</DesktopUpdateGate>
}

function DesktopUpdateGate({ children }: { children: React.ReactNode }) {
  const { t } = useTranslation()
  const bridge = typeof window !== 'undefined' ? window.desktop : undefined
  const [st, setSt] = useState<UpdateStatus | null>(bridge?.updateStatus ? null : { state: 'none', startup: false })

  useEffect(() => {
    if (!bridge?.updateStatus) return
    let alive = true
    bridge.updateStatus().then((s) => { if (alive) setSt((cur) => cur ?? s) }).catch(() => setSt({ state: 'none', startup: false }))
    const off = bridge.onUpdateStatus?.((s) => setSt(s))
    return () => { alive = false; off?.() }
  }, [bridge])

  // Durum gelmeden ya da açılış denetimi sürerken uygulamayı açma
  const checking = !st || (st.state === 'checking' && st.startup)
  const locked = !!st && (st.state === 'downloading' || st.state === 'ready')
  // Açılışta uygulamayı hiç gösterme; açıkken arkada kalsın ama kullanılamasın (sarmalayıcı sabit: yeniden yüklenmez)
  const hideApp = checking || (locked && !!st?.startup)
  const pct = st?.percent ?? 0
  return (
    <>
      {!hideApp && (
        <div className={`h-full ${locked ? 'pointer-events-none select-none blur-sm' : ''}`} aria-hidden={locked || undefined}>{children}</div>
      )}
      {(checking || locked) && (
      <div role="dialog" aria-modal="true" aria-live="polite" data-testid="update-gate"
        className="fixed inset-0 z-[100] grid place-items-center bg-bg/85 p-6 backdrop-blur-md">
        <div className="w-full max-w-sm text-center">
          <div className="mb-5 bg-gradient-to-r from-accent to-accent-2 bg-clip-text font-display text-3xl font-bold text-transparent">{APP_NAME}</div>
          {checking ? (
            <p className="flex items-center justify-center gap-2 text-sm text-muted">
              <RefreshCw size={15} className="animate-spin" />{t('update.checking')}
            </p>
          ) : (
            <>
              <p className="mb-1 flex items-center justify-center gap-2 font-medium">
                {st?.state === 'ready' ? <RefreshCw size={16} className="animate-spin text-accent" /> : <Download size={16} className="text-accent" />}
                {st?.state === 'ready' ? t('update.restarting') : t('update.downloading', { version: st?.version ?? '' })}
              </p>
              <p className="mb-4 text-xs text-muted">{st?.startup ? t('update.requiredStartup') : t('update.requiredRunning')}</p>
              <div className="h-2 overflow-hidden rounded-full bg-panel-2" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
                <div className="h-full rounded-full transition-[width] duration-300" style={{ width: `${st?.state === 'ready' ? 100 : pct}%`, background: 'linear-gradient(90deg, var(--color-accent), var(--color-accent-2))' }} />
              </div>
              <div className="mt-2 flex items-center justify-between text-[11px] tabular-nums text-muted">
                <span>%{st?.state === 'ready' ? 100 : pct}</span>
                {st?.state === 'ready' && (
                  <button className="btn btn-primary px-3 py-1 text-xs" onClick={() => bridge?.installUpdate()}>{t('update.restartNow')}</button>
                )}
              </div>
            </>
          )}
        </div>
      </div>
      )}
    </>
  )
}
