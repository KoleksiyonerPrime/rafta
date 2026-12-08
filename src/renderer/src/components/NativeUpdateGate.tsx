import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Download, RefreshCw } from 'lucide-react'
import { APP_NAME } from '../config'
import { nativeVersion, onResume, openExternal } from '../lib/native'

const RELEASES = 'https://api.github.com/repos/KoleksiyonerPrime/rafta/releases/latest'

/** 1.12.3 > 1.12.2 ? */
export function newer(a: string, b: string): boolean {
  const pa = a.split('.').map((x) => parseInt(x, 10) || 0)
  const pb = b.split('.').map((x) => parseInt(x, 10) || 0)
  for (let i = 0; i < 3; i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) > (pb[i] ?? 0)
  return false
}

type State = { state: 'checking' } | { state: 'ok' } | { state: 'required'; version: string; url: string }

/**
 * Android: güncellemeler masaüstündeki gibi zorunlu. Açılışta ve uygulama öne geldiğinde GitHub'daki son sürüme bakılır;
 * daha yeni bir APK varsa uygulama kilitlenir ve indirme düğmesi gösterilir. Bağlantı yoksa uygulama açılır.
 */
export default function NativeUpdateGate({ children }: { children: React.ReactNode }) {
  const { t } = useTranslation()
  const [st, setSt] = useState<State>({ state: 'checking' })
  const last = useRef(0)

  const check = useCallback(async (force: boolean) => {
    if (!force && Date.now() - last.current < 10 * 60 * 1000) return
    last.current = Date.now()
    try {
      const [mine, res] = await Promise.all([nativeVersion(), fetch(RELEASES, { headers: { Accept: 'application/vnd.github+json' } })])
      if (!mine || !res.ok) throw new Error('no data')
      const rel = (await res.json()) as { tag_name?: string; assets?: { name: string; browser_download_url: string }[] }
      const version = String(rel.tag_name ?? '').replace(/^v/, '')
      const apk = rel.assets?.find((a) => a.name.endsWith('.apk'))
      if (apk && /^https:\/\/github\.com\//.test(apk.browser_download_url) && newer(version, mine)) {
        setSt({ state: 'required', version, url: apk.browser_download_url })
      } else setSt((cur) => (cur.state === 'required' ? cur : { state: 'ok' }))
    } catch {
      setSt((cur) => (cur.state === 'checking' ? { state: 'ok' } : cur)) // çevrimdışı: açılışı bekletme
    }
  }, [])

  useEffect(() => {
    check(true)
    const timer = setTimeout(() => setSt((cur) => (cur.state === 'checking' ? { state: 'ok' } : cur)), 8000)
    const off = onResume(() => check(false))
    return () => { clearTimeout(timer); off() }
  }, [check])

  if (st.state === 'ok') return <div className="h-full">{children}</div>
  return (
    <div role="dialog" aria-modal="true" data-testid="update-gate" className="fixed inset-0 z-[100] grid place-items-center bg-bg p-6">
      <div className="w-full max-w-sm text-center">
        <div className="mb-5 bg-gradient-to-r from-accent to-accent-2 bg-clip-text font-display text-3xl font-bold text-transparent">{APP_NAME}</div>
        {st.state === 'checking' ? (
          <p className="flex items-center justify-center gap-2 text-sm text-muted"><RefreshCw size={15} className="animate-spin" />{t('update.checking')}</p>
        ) : (
          <>
            <p className="mb-2 font-medium">{t('update.androidTitle', { version: st.version })}</p>
            <p className="mb-5 text-sm text-muted">{t('update.androidBody')}</p>
            <button className="btn btn-primary w-full justify-center py-3" onClick={() => openExternal(st.url)}>
              <Download size={17} />{t('update.androidDownload')}
            </button>
            <p className="mt-4 text-xs text-muted">{t('update.androidHint')}</p>
          </>
        )}
      </div>
    </div>
  )
}
