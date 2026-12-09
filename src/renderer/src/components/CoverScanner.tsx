import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Camera, CameraOff, ImageUp, Loader2, RotateCcw, Search, ShieldCheck } from 'lucide-react'
import Modal from './Modal'
import { readCover, releaseOcr, snapshot, suggestQuery, type OcrLine, type OcrPhase } from '../lib/coverOcr'

/**
 * Kitabın kapağını çek ya da fotoğrafını seç; yazı cihazda okunur, bulunan satırlarla
 * arama yapılır ve kullanıcı sonuçlardan doğrusunu seçer.
 */
export default function CoverScanner({ onSearch, onClose }: { onSearch: (q: string) => void; onClose: () => void }) {
  const { t } = useTranslation()
  const video = useRef<HTMLVideoElement>(null)
  const file = useRef<HTMLInputElement>(null)
  const [cam, setCam] = useState<'starting' | 'on' | 'off' | 'denied'>('starting')
  const [still, setStill] = useState<string | null>(null)
  const [phase, setPhase] = useState<{ p: OcrPhase; pct: number } | null>(null)
  const [lines, setLines] = useState<OcrLine[] | null>(null)
  const [picked, setPicked] = useState<Set<number>>(new Set())
  const [q, setQ] = useState('')
  const [error, setError] = useState(false)

  // Kamera yalnızca fotoğraf çekilmemişken açık
  useEffect(() => {
    if (still) return
    let stream: MediaStream | null = null
    let alive = true
    ;(async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) { setCam('off'); return }
        let id: string | null = null
        try { id = localStorage.getItem('scannerCamera') } catch { /* yok */ }
        stream = await navigator.mediaDevices.getUserMedia({
          video: id ? { deviceId: { exact: id }, width: { ideal: 1920 }, height: { ideal: 1080 } }
            : { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } },
          audio: false
        })
        if (!alive) { stream.getTracks().forEach((tr) => tr.stop()); return }
        video.current!.srcObject = stream
        await video.current!.play()
        setCam('on')
      } catch (e) {
        if (!alive) return
        const name = (e as DOMException)?.name
        setCam(name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : 'off')
      }
    })()
    return () => { alive = false; stream?.getTracks().forEach((tr) => tr.stop()) }
  }, [still])

  // Pencere kapanınca OCR belleğini bırak
  useEffect(() => () => { void releaseOcr() }, [])

  async function run(src: Blob | HTMLVideoElement) {
    setError(false); setLines(null); setPicked(new Set()); setQ('')
    try {
      const canvas = await snapshot(src)
      setStill(canvas.toDataURL('image/jpeg', 0.85))
      const found = await readCover(canvas, (p, pct) => setPhase({ p, pct }))
      setPhase(null)
      setLines(found)
      const best = suggestQuery(found)
      const sel = new Set(best.map((l) => found.indexOf(l)))
      setPicked(sel)
      setQ(found.filter((_, i) => sel.has(i)).map((l) => l.text).join(' '))
    } catch {
      setPhase(null); setError(true)
    } finally {
      if (file.current) file.current.value = ''
    }
  }

  function toggle(i: number) {
    if (!lines) return
    const next = new Set(picked)
    if (next.has(i)) next.delete(i); else next.add(i)
    setPicked(next)
    setQ(lines.filter((_, k) => next.has(k)).map((l) => l.text).join(' '))
  }

  function retry() { setStill(null); setLines(null); setPhase(null); setError(false); setCam('starting') }

  const ready = q.trim().length >= 2

  return (
    <Modal title={t('coverScan.title')} onClose={onClose}>
      <div className={`relative overflow-hidden rounded-xl bg-black transition-[aspect-ratio] ${lines ? 'aspect-[16/9]' : 'aspect-[4/3]'}`}>
        {still
          ? <img src={still} alt="" className="absolute inset-0 h-full w-full object-contain" />
          : <video ref={video} muted playsInline className={`absolute inset-0 h-full w-full object-cover ${cam === 'on' ? '' : 'invisible'}`} />}
        {!still && cam === 'on' && (
          <div className="pointer-events-none absolute inset-0 grid place-items-center">
            <div className="aspect-[2/3] h-[85%] rounded-lg border-2 border-white/70 shadow-[0_0_0_9999px_rgba(0,0,0,0.4)]" />
          </div>
        )}
        {!still && cam === 'starting' && <div className="absolute inset-0 grid place-items-center text-white/70"><Loader2 className="animate-spin" /></div>}
        {!still && (cam === 'off' || cam === 'denied') && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-6 text-center text-white/80">
            <CameraOff />
            <p className="text-sm">{cam === 'denied' ? t('coverScan.denied') : t('coverScan.noCamera')}</p>
          </div>
        )}
        {phase && (
          <div className="absolute inset-x-0 bottom-0 bg-black/70 px-4 py-3 text-sm text-white" data-testid="ocr-progress">
            <div className="mb-1.5 flex items-center gap-2"><Loader2 size={14} className="animate-spin" />
              {t(phase.p === 'model' ? 'coverScan.loadingModel' : 'coverScan.reading')}<span className="ml-auto tabular-nums">%{phase.pct}</span></div>
            <div className="h-1 overflow-hidden rounded-full bg-white/20"><div className="h-full bg-accent transition-all" style={{ width: `${phase.pct}%` }} /></div>
          </div>
        )}
      </div>

      {!still && (
        <p className="mt-3 flex items-start gap-2 text-sm text-muted"><ShieldCheck size={16} className="mt-0.5 shrink-0 text-accent-2" />{t('coverScan.howto')}</p>
      )}

      {error && <p className="mt-3 rounded-lg bg-amber-500/10 px-3 py-2 text-sm text-amber-200">{t('coverScan.failed')}</p>}

      {lines && (
        <div className="mt-4" data-testid="ocr-result">
          {lines.length === 0
            ? <p className="rounded-lg bg-amber-500/10 px-3 py-2 text-sm text-amber-200">{t('coverScan.nothing')}</p>
            : <>
              <div className="mb-2 text-sm text-muted">{t('coverScan.pickLines')}</div>
              <div className="flex flex-wrap gap-1.5">
                {lines.map((l, i) => (
                  <button key={i} type="button" onClick={() => toggle(i)}
                    className={`bidi max-w-full truncate rounded-full border px-3 py-1 text-sm transition ${picked.has(i) ? 'border-accent bg-accent/15 text-text' : 'border-line text-muted hover:text-text'}`}>
                    {l.text}
                  </button>
                ))}
              </div>
            </>}
          <div className="mt-3 flex gap-2">
            <input className="input bidi flex-1" value={q} onChange={(e) => setQ(e.target.value)} maxLength={120}
              placeholder={t('coverScan.queryPlaceholder')} onKeyDown={(e) => { if (e.key === 'Enter' && ready) onSearch(q.trim()) }} />
          </div>
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        {still
          ? <button className="btn btn-ghost" onClick={retry} disabled={!!phase}><RotateCcw size={15} />{t('coverScan.again')}</button>
          : <button className="btn btn-ghost" onClick={() => file.current?.click()}><ImageUp size={15} />{t('coverScan.fromPhoto')}</button>}
        <input ref={file} type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void run(f) }} />
        {!still && (
          <button className="btn btn-primary ml-auto" disabled={cam !== 'on'} onClick={() => video.current && run(video.current)}>
            <Camera size={15} />{t('coverScan.capture')}
          </button>
        )}
        {lines && (
          <button className="btn btn-primary ml-auto" disabled={!ready} onClick={() => onSearch(q.trim())}>
            <Search size={15} />{t('coverScan.search')}
          </button>
        )}
      </div>
    </Modal>
  )
}
