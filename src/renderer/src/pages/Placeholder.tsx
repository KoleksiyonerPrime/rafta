import { useTranslation } from 'react-i18next'

export default function Placeholder({ titleKey, step }: { titleKey: string; step: number }) {
  const { t } = useTranslation()
  return (
    <div className="p-10">
      <h1 className="text-3xl font-semibold tracking-tight">{t(titleKey)}</h1>
      <p className="mt-2 text-muted">{t('common.comingSoon', { step })}</p>
    </div>
  )
}
