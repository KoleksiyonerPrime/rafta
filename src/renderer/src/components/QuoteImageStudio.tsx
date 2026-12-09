import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, Copy, Download, Loader2 } from 'lucide-react'
import Modal from './Modal'
import { copyImage, downloadBlob, drawQuote, QUOTE_STYLES, renderQuoteImage, safeFilename, type QuoteImageInput, type QuoteStyle } from '../lib/quoteImage'

const KEY = 'rafta.quoteStyle'
function savedStyle(): QuoteStyle {
  try {
    const v = localStorage.getItem(KEY) as QuoteStyle | null
    return v && QUOTE_STYLES.includes(v) ? v : 'theme'
  } catch { return 'theme' }
}

/** Alıntıyı görsele çevir: şablon seç, önizle, kaydet ya da kopyala */
export default function QuoteImageStudio({ input, onClose }: { input: QuoteImageInput; onClose: () => void }) {
  const { t } = useTranslation()
  const [style, setStyle] = useState<QuoteStyle>(savedStyle)
  const [thumbs, setThumbs] = useState<Partial<Record<QuoteStyle, string>>>({})
  const [preview, setPreview] = useState<string | null>(null)
  const [busy, setBusy] = useState<'save' | 'copy' | null>(null)
  const [done, setDone] = useState<'saved' | 'copied' | null>(null)

  // Küçük önizlemeler (bir kez)
  useEffect(() => {
    let live = true
    ;(async () => {
      for (const s of QUOTE_STYLES) {
        const c = await drawQuote(input, s, 0.2)
        if (!live) return
        setThumbs((m) => ({ ...m, [s]: c.toDataURL('image/png') }))
      }
    })().catch(() => {})
    return () => { live = false }
  }, [input])

  useEffect(() => {
    let live = true
    setPreview(null)
    drawQuote(input, style, 0.5).then((c) => { if (live) setPreview(c.toDataURL('image/png')) }).catch(() => {})
    try { localStorage.setItem(KEY, style) } catch { /* yok say */ }
    return () => { live = false }
  }, [input, style])

  async function act(kind: 'save' | 'copy') {
    setBusy(kind)
    try {
      const blob = await renderQuoteImage(input, style)
      if (kind === 'save') downloadBlob(blob, `${safeFilename(input.title)}-alinti.png`)
      else await copyImage(blob)
      setDone(kind === 'save' ? 'saved' : 'copied')
      setTimeout(() => setDone(null), 2000)
    } catch { /* yok say */ }
    setBusy(null)
  }

  return (
    <Modal title={t('quotes.studio')} onClose={onClose} wide>
      <div className="grid gap-5 md:grid-cols-[1fr_190px]">
        <div className="grid place-items-center rounded-2xl bg-panel-2/60 p-3">
          {preview
            ? <img src={preview} alt="" className="max-h-[56vh] w-auto rounded-lg shadow-xl shadow-black/40" data-testid="quote-preview" />
            : <div className="grid aspect-[4/5] h-[56vh] max-h-[420px] place-items-center"><Loader2 className="animate-spin text-accent" /></div>}
        </div>
        <div>
          <div className="mb-2 text-sm font-medium">{t('quotes.style')}</div>
          <div className="grid grid-cols-3 gap-2 md:grid-cols-2">
            {QUOTE_STYLES.map((s) => (
              <button key={s} type="button" onClick={() => setStyle(s)} title={t(`quotes.styles.${s}`)}
                className={`group flex flex-col items-center gap-1 rounded-xl p-1.5 transition ${style === s ? 'bg-accent/15 ring-2 ring-accent' : 'hover:bg-panel-2'}`}>
                {thumbs[s]
                  ? <img src={thumbs[s]} alt="" className="aspect-[4/5] w-full rounded-md object-cover" />
                  : <span className="aspect-[4/5] w-full animate-pulse rounded-md bg-panel-2" />}
                <span className="text-[11px] text-muted group-hover:text-text">{t(`quotes.styles.${s}`)}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
        {done && <span className="flex items-center gap-1 text-sm text-accent-2"><Check size={15} />{t(`quotes.${done}`)}</span>}
        <button className="btn btn-ghost" disabled={!!busy} onClick={() => act('copy')}>
          {busy === 'copy' ? <Loader2 size={15} className="animate-spin" /> : <Copy size={15} />}{t('quotes.copyImage')}
        </button>
        <button className="btn btn-primary" disabled={!!busy} onClick={() => act('save')}>
          {busy === 'save' ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />}{t('quotes.saveImage')}
        </button>
      </div>
    </Modal>
  )
}
