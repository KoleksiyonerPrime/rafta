import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, Link2 } from 'lucide-react'
import { useWebShare, type ShareResult } from '../lib/share'

/** Kendi profilinin web bağlantısını kopyalar (gerekirse web görünürlüğünü açmayı sorar) */
export default function ShareLinkButton({ url, className = 'btn btn-ghost', label }: { url: string; className?: string; label?: string }) {
  const { t } = useTranslation()
  const share = useWebShare()
  const [res, setRes] = useState<ShareResult | null>(null)

  async function go() {
    const r = await share(url)
    if (r === 'cancelled') return
    setRes(r)
    setTimeout(() => setRes(null), r === 'copied' ? 1800 : 4000)
  }

  return (
    <span className="relative">
      <button className={className} onClick={go} data-testid="share-link" title={t('share.copyLink')}>
        {res === 'copied' ? <Check size={15} /> : <Link2 size={15} />}{label ?? t('share.share')}
      </button>
      {res && (
        <span role="status" className="anim-pop absolute right-0 top-full z-30 mt-2 w-max max-w-64 rounded-xl border border-line bg-panel px-3 py-2 text-xs shadow-xl">
          {res === 'copied' ? t('share.copied') : res === 'private' ? t('share.privateNo') : t('share.failed')}
        </span>
      )}
    </span>
  )
}
