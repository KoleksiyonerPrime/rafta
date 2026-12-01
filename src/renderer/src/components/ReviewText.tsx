import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { EyeOff } from 'lucide-react'
import RichText from './RichText'

/** İnceleme metni: allSpoiler ise tamamı tıklanana kadar bulanık */
export default function ReviewText({ text, allSpoiler = false }: { text: string; allSpoiler?: boolean }) {
  const { t } = useTranslation()
  const [revealed, setRevealed] = useState(!allSpoiler)
  const body = <RichText text={text} className="text-sm leading-relaxed" />
  if (revealed) return body
  return (
    <button onClick={() => setRevealed(true)} className="relative block w-full text-left">
      <div className="pointer-events-none select-none blur-sm">{body}</div>
      <span className="absolute inset-0 grid place-items-center">
        <span className="flex items-center gap-2 rounded-full bg-panel px-3 py-1.5 text-xs text-muted shadow"><EyeOff size={14} />{t('entry.showSpoiler')}</span>
      </span>
    </button>
  )
}
