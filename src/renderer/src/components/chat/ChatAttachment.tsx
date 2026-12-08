import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { Download, FileText, FileX, ImageOff, Loader2, X } from 'lucide-react'
import { pushBack } from '../../lib/backStack'
import { attachmentExpired, daysLeft, downloadChatFile, formatSize, signedUrl, type Attachment } from '../../lib/chatFiles'

/** Mesajdaki fotoğraf ya da dosya */
export default function ChatAttachment({ a, mine }: { a: Attachment; mine: boolean }) {
  const { t } = useTranslation()
  const expired = attachmentExpired(a)

  if (a.kind === 'image') return <ChatImage a={a} />

  const left = daysLeft(a)
  return (
    <FileCard a={a} mine={mine} expired={expired}
      note={expired ? t('chat.file.expired') : left !== null ? t('chat.file.daysLeft', { count: left }) : null} />
  )
}

function FileCard({ a, mine, expired, note }: { a: Attachment; mine: boolean; expired: boolean; note: string | null }) {
  const { t } = useTranslation()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  // Gönderen, dosya silinene kadar indirebilir
  const canDownload = !a.purged && (!expired || mine)

  async function download() {
    if (!canDownload || busy) return
    setBusy(true); setFailed(false)
    const ok = await downloadChatFile(a).catch(() => false)
    setBusy(false)
    if (!ok) setFailed(true)
  }

  return (
    <button onClick={download} disabled={!canDownload} title={canDownload ? t('chat.file.download') : undefined}
      className={`m-1.5 flex w-64 max-w-[calc(100%-12px)] items-center gap-3 rounded-xl p-2.5 text-left transition ${mine ? 'bg-white/10 enabled:hover:bg-white/15' : 'bg-black/20 enabled:hover:bg-black/30'} disabled:cursor-default`}>
      <div className={`grid h-10 w-10 shrink-0 place-items-center rounded-lg ${mine ? 'bg-white/15' : 'bg-accent/15 text-accent-2'}`}>
        {expired ? <FileX size={19} /> : <FileText size={19} />}
      </div>
      <div className="min-w-0 flex-1">
        <div className={`truncate text-sm font-medium ${expired ? 'line-through opacity-70' : ''}`}><bdi>{a.name}</bdi></div>
        <div className="truncate text-[11px] opacity-70">
          {formatSize(a.size)}{note ? ` · ${note}` : ''}{failed ? ` · ${t('chat.file.failed')}` : ''}
        </div>
      </div>
      {canDownload && (busy ? <Loader2 size={17} className="shrink-0 animate-spin opacity-80" /> : <Download size={17} className="shrink-0 opacity-80" />)}
    </button>
  )
}

function ChatImage({ a }: { a: Attachment }) {
  const { t } = useTranslation()
  const [url, setUrl] = useState<string | null | undefined>(undefined)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    let alive = true
    signedUrl(a.path).then((u) => alive && setUrl(u))
    return () => { alive = false }
  }, [a.path])

  // Kutunun boyutu resim gelmeden belli olsun (kaydırma zıplamasın)
  const maxW = 280, maxH = 320
  const ratio = a.w && a.h ? a.w / a.h : 4 / 3
  let w = Math.min(maxW, a.w ?? maxW)
  let h = w / ratio
  if (h > maxH) { h = maxH; w = h * ratio }
  const box = { width: Math.max(80, Math.round(w)), height: Math.max(60, Math.round(h)) }

  if (url === null) {
    return (
      <div style={box} className="m-1 grid place-items-center rounded-xl bg-black/20 text-xs opacity-70">
        <div className="flex flex-col items-center gap-1"><ImageOff size={18} />{t('chat.file.unavailable')}</div>
      </div>
    )
  }
  return (
    <>
      <button onClick={() => url && setOpen(true)} style={box} className="m-1 block overflow-hidden rounded-xl bg-black/20" title={t('chat.file.open')}>
        {url ? <img src={url} alt={a.name} draggable={false} className="h-full w-full object-cover" />
          : <div className="grid h-full w-full place-items-center"><Loader2 size={18} className="animate-spin opacity-60" /></div>}
      </button>
      {open && url && <Lightbox a={a} url={url} onClose={() => setOpen(false)} />}
    </>
  )
}

function Lightbox({ a, url, onClose }: { a: Attachment; url: string; onClose: () => void }) {
  const { t } = useTranslation()
  useEffect(() => pushBack(onClose), [onClose])
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [onClose])
  return createPortal(
    <div className="fixed inset-0 z-[200] flex flex-col bg-black/90 backdrop-blur-sm" onClick={onClose}>
      <div className="flex items-center gap-2 px-4 pb-2 pt-[calc(var(--safe-top,0px)+12px)] text-white" onClick={(e) => e.stopPropagation()}>
        <span className="min-w-0 flex-1 truncate text-sm opacity-80"><bdi>{a.name}</bdi></span>
        <button title={t('chat.file.download')} onClick={() => downloadChatFile(a).catch(() => {})}
          className="grid h-10 w-10 place-items-center rounded-full hover:bg-white/10"><Download size={19} /></button>
        <button title={t('common.close')} onClick={onClose} className="grid h-10 w-10 place-items-center rounded-full hover:bg-white/10"><X size={20} /></button>
      </div>
      <div className="flex min-h-0 flex-1 items-center justify-center p-4 pb-[calc(var(--safe-bottom,0px)+16px)]">
        <img src={url} alt={a.name} onClick={(e) => e.stopPropagation()} className="max-h-full max-w-full rounded-lg object-contain shadow-2xl" />
      </div>
    </div>,
    document.body
  )
}
