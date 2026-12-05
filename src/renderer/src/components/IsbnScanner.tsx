import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CameraOff, ImageUp, Loader2, ScanBarcode } from 'lucide-react'
import Modal from './Modal'
import { createDecoder, decodeImageFile, isbnFromBarcode, type Decoder } from '../lib/barcode'

/**
 * Kamerayla kitabın arkasındaki barkodu okut. Kamera yoksa ya da izin verilmezse
 * barkodun fotoğrafını seçerek de okunabilir.
 */
export default function IsbnScanner({ onDetected, onClose }: { onDetected: (isbn: string) => void; onClose: () => void }) {
  const { t } = useTranslation()
  const video = useRef<HTMLVideoElement>(null)
  const file = useRef<HTMLInputElement>(null)
  const decoder = useRef<Decoder | null>(null)
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([])
  const [cameraId, setCameraId] = useState<string | null>(() => {
    try { return localStorage.getItem('scannerCamera') } catch { return null }
  })
  const [state, setState] = useState<'starting' | 'scanning' | 'nocamera' | 'denied'>('starting')
  const [hint, setHint] = useState<string | null>(null)
  const done = useRef(false)

  const finish = (isbn: string) => {
    if (done.current) return
    done.current = true
    onDetected(isbn)
  }

  // Kamera akışı + kare kare okuma
  useEffect(() => {
    let stream: MediaStream | null = null
    let timer: number | undefined
    let alive = true
    ;(async () => {
      try {
        decoder.current ??= await createDecoder()
        if (!navigator.mediaDevices?.getUserMedia) { setState('nocamera'); return }
        stream = await navigator.mediaDevices.getUserMedia({
          video: cameraId
            ? { deviceId: { exact: cameraId }, width: { ideal: 1280 }, height: { ideal: 720 } }
            : { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false
        })
        if (!alive) { stream.getTracks().forEach((tr) => tr.stop()); return }
        const v = video.current!
        v.srcObject = stream
        await v.play()
        setState('scanning')
        navigator.mediaDevices.enumerateDevices().then((d) => alive && setCameras(d.filter((x) => x.kind === 'videoinput'))).catch(() => {})
        let busy = false
        timer = window.setInterval(async () => {
          if (busy || done.current || !decoder.current || v.readyState < 2) return
          busy = true
          try {
            const code = await decoder.current(v)
            if (code) {
              const isbn = isbnFromBarcode(code)
              if (isbn) finish(isbn)
              else setHint(t('scanner.notIsbn'))
            }
          } catch { /* sonraki kare */ } finally {
            busy = false
          }
        }, 180)
      } catch (e) {
        if (!alive) return
        const name = (e as DOMException)?.name
        setState(name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : 'nocamera')
      }
    })()
    return () => {
      alive = false
      clearInterval(timer)
      stream?.getTracks().forEach((tr) => tr.stop())
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cameraId])

  async function fromFile(f: File | undefined) {
    if (!f) return
    setHint(null)
    try {
      decoder.current ??= await createDecoder()
      const code = await decodeImageFile(f, decoder.current)
      const isbn = isbnFromBarcode(code)
      if (isbn) finish(isbn)
      else setHint(code ? t('scanner.notIsbn') : t('scanner.notFoundInPhoto'))
    } catch {
      setHint(t('scanner.notFoundInPhoto'))
    } finally {
      if (file.current) file.current.value = ''
    }
  }

  return (
    <Modal title={t('scanner.title')} onClose={onClose}>
      <div className="relative aspect-video overflow-hidden rounded-xl bg-black">
        <video ref={video} muted playsInline className={`h-full w-full object-cover ${state === 'scanning' ? '' : 'invisible'}`} />
        {state === 'scanning' && (
          <div className="pointer-events-none absolute inset-0 grid place-items-center">
            <div className="relative h-1/2 w-3/4 rounded-xl border-2 border-white/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]">
              <div className="scan-line absolute inset-x-3 h-0.5 rounded-full bg-accent shadow-[0_0_12px_2px] shadow-accent" />
            </div>
          </div>
        )}
        {state === 'starting' && <div className="absolute inset-0 grid place-items-center text-white/70"><Loader2 className="animate-spin" /></div>}
        {(state === 'nocamera' || state === 'denied') && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-6 text-center text-white/80">
            <CameraOff />
            <p className="text-sm">{state === 'denied' ? t('scanner.denied') : t('scanner.noCamera')}</p>
          </div>
        )}
      </div>
      <p className="mt-3 flex items-center gap-2 text-sm text-muted"><ScanBarcode size={16} className="shrink-0 text-accent" />{t('scanner.howto')}</p>
      {hint && <p className="mt-2 rounded-lg bg-amber-500/10 px-3 py-2 text-sm text-amber-200">{hint}</p>}
      <div className="mt-4 flex items-center gap-2">
        {cameras.length > 1 && (
          <select className="input w-auto max-w-[16rem] py-1.5 text-sm" value={cameraId ?? ''}
            onChange={(e) => { const id = e.target.value || null; setCameraId(id); setState('starting'); try { if (id) localStorage.setItem('scannerCamera', id) } catch { /* yok say */ } }}>
            <option value="">{t('scanner.defaultCamera')}</option>
            {cameras.map((c, i) => <option key={c.deviceId} value={c.deviceId}>{c.label || t('scanner.camera', { n: i + 1 })}</option>)}
          </select>
        )}
        <button className="btn btn-ghost ml-auto" onClick={() => file.current?.click()}><ImageUp size={15} />{t('scanner.fromPhoto')}</button>
        <input ref={file} type="file" accept="image/*" className="hidden" onChange={(e) => fromFile(e.target.files?.[0])} />
      </div>
    </Modal>
  )
}
