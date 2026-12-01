import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { RefreshCw, X } from 'lucide-react'

/** Yeni sürüm indirildiğinde altta çıkan şerit */
export default function UpdateBanner() {
  const { t } = useTranslation()
  const [version, setVersion] = useState<string | null>(null)
  useEffect(() => window.desktop?.onUpdateReady(setVersion), [])
  if (!version) return null
  return (
    <div className="fixed bottom-5 right-5 z-[55] flex items-center gap-3 rounded-2xl border border-accent/40 bg-panel px-4 py-3 shadow-2xl">
      <RefreshCw size={18} className="text-accent" />
      <span className="text-sm">{t('update.ready', { version })}</span>
      <button className="btn btn-primary px-3 py-1.5 text-xs" onClick={() => window.desktop?.installUpdate()}>{t('update.restart')}</button>
      <button title={t('update.later')} className="p-1 text-muted hover:text-text" onClick={() => setVersion(null)}><X size={15} /></button>
    </div>
  )
}
