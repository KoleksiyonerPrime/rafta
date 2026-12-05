import { useTranslation } from 'react-i18next'
import { Copyright, ExternalLink } from 'lucide-react'
import { licenseUrl, type License } from '../../lib/writing'

/** Eserin hakları: kısa etiket + (istenirse) açıklama ve resmi lisans bağlantısı */
export default function LicenseBadge({ license, detailed = false }: { license: License; detailed?: boolean }) {
  const { t } = useTranslation()
  const url = licenseUrl(license)
  const tag = (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${
      license === 'all_rights' ? 'border-amber-400/30 bg-amber-400/10 text-amber-200' : 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300'}`}>
      <Copyright size={12} />{t(`writing.licenses.${license}.short`)}
    </span>
  )
  if (!detailed) return tag
  return (
    <div className="flex flex-col gap-1.5">
      <div>{tag}</div>
      <p className="text-xs leading-relaxed text-muted">{t(`writing.licenses.${license}.desc`)}</p>
      {url && (
        <a href={url} target="_blank" rel="noreferrer" className="flex w-fit items-center gap-1 text-xs text-accent hover:underline">
          {t('writing.licenseLink')}<ExternalLink size={11} />
        </a>
      )}
    </div>
  )
}
