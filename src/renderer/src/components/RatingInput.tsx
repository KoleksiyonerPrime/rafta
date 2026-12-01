import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { X } from 'lucide-react'

/** 1-10 puan seçici: üzerine gelince önizler, aynı puana tekrar tıklayınca kaldırır */
export default function RatingInput({ value, onChange }: { value: number | null; onChange: (v: number | null) => void }) {
  const { t } = useTranslation()
  const [hover, setHover] = useState<number | null>(null)
  const shown = hover ?? value ?? 0

  return (
    <div className="flex items-center gap-3">
      <div className="flex gap-1" onMouseLeave={() => setHover(null)}>
        {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
          <button
            key={n}
            type="button"
            onMouseEnter={() => setHover(n)}
            onClick={() => onChange(value === n ? null : n)}
            className={`h-8 w-7 rounded-md text-xs font-semibold tabular-nums transition ${
              n <= shown
                ? 'bg-gradient-to-b from-accent to-[#5b4ee0] text-white'
                : 'bg-panel-2 text-muted hover:bg-line'
            }`}
          >
            {n}
          </button>
        ))}
      </div>
      <div className="w-14 text-lg font-semibold tabular-nums">{shown ? `${shown}/10` : '–'}</div>
      {value != null && (
        <button type="button" title={t('entry.clearRating')} onClick={() => onChange(null)} className="rounded-md p-1 text-muted hover:text-text">
          <X size={14} />
        </button>
      )}
    </div>
  )
}
