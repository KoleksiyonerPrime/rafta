import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Bold, Eye, Heading, Italic, PenLine, Sparkle } from 'lucide-react'
import Prose from './Prose'

export type SaveState = 'saved' | 'dirty' | 'saving' | 'error'

/**
 * Değer değişince bir süre bekleyip kaydeder; sayfa kapanırken bekleyen kaydı yapar.
 * Döndürür: kayıt durumu ve hemen kaydetme fonksiyonu.
 */
export function useAutosave<T>(value: T, save: (v: T) => Promise<void>, delay = 1200): [SaveState, () => Promise<void>] {
  const [state, setState] = useState<SaveState>('saved')
  const saved = useRef(value)
  const latest = useRef(value)
  const saveRef = useRef(save)
  saveRef.current = save
  latest.current = value

  const flush = useRef(async () => {
    const v = latest.current
    if (JSON.stringify(v) === JSON.stringify(saved.current)) { setState('saved'); return }
    setState('saving')
    try {
      await saveRef.current(v)
      saved.current = v
      setState(JSON.stringify(latest.current) === JSON.stringify(v) ? 'saved' : 'dirty')
    } catch {
      setState('error')
    }
  }).current

  useEffect(() => {
    if (JSON.stringify(value) === JSON.stringify(saved.current)) return
    setState('dirty')
    const t = setTimeout(flush, delay)
    return () => clearTimeout(t)
  }, [value, delay, flush])

  // Sayfadan çıkarken kaydedilmemiş değişiklik kalmasın
  useEffect(() => () => { void flush() }, [flush])

  return [state, flush]
}

export const countWords = (s: string) => (s.trim() ? s.trim().split(/\s+/).length : 0)

export default function ProseEditor({ value, onChange, onSave, poem = false, placeholder }: {
  value: string
  onChange: (v: string) => void
  onSave?: () => void
  poem?: boolean
  placeholder?: string
}) {
  const { t } = useTranslation()
  const ref = useRef<HTMLTextAreaElement>(null)
  const [preview, setPreview] = useState(false)

  // Metin uzadıkça kutu da uzasın (sayfa kayar, kutu değil)
  useLayoutEffect(() => {
    const ta = ref.current
    if (!ta) return
    ta.style.height = 'auto'
    ta.style.height = `${Math.max(ta.scrollHeight, 420)}px`
  }, [value, preview])

  function wrap(marker: string) {
    const ta = ref.current!
    const { selectionStart: a, selectionEnd: b } = ta
    const sel = value.slice(a, b) || t('writing.editor.sample')
    onChange(value.slice(0, a) + marker + sel + marker + value.slice(b))
    requestAnimationFrame(() => { ta.focus(); ta.setSelectionRange(a + marker.length, a + marker.length + sel.length) })
  }

  function insertLine(text: string) {
    const ta = ref.current!
    const a = ta.selectionStart
    const before = value.slice(0, a).replace(/\n*$/, '')
    const after = value.slice(a).replace(/^\n*/, '')
    const insert = (before ? '\n\n' : '') + text + '\n\n'
    onChange(before + insert + after)
    requestAnimationFrame(() => { ta.focus(); const p = before.length + insert.length; ta.setSelectionRange(p, p) })
  }

  function onKey(e: React.KeyboardEvent) {
    if (!(e.ctrlKey || e.metaKey)) return
    const k = e.key.toLowerCase()
    if (k === 'b') { e.preventDefault(); wrap('**') }
    else if (k === 'i') { e.preventDefault(); wrap('*') }
    else if (k === 's') { e.preventDefault(); onSave?.() }
  }

  const tool = 'grid h-8 w-8 place-items-center rounded-full text-muted transition hover:bg-panel-2 hover:text-text disabled:opacity-40'
  return (
    <div>
      <div className="sticky top-0 z-10 -mx-2 mb-4 flex items-center gap-1 rounded-full border border-line/60 bg-panel/90 px-2 py-1 backdrop-blur">
        <button type="button" className={tool} title={`${t('writing.editor.bold')} (Ctrl+B)`} disabled={preview} onClick={() => wrap('**')}><Bold size={15} /></button>
        <button type="button" className={tool} title={`${t('writing.editor.italic')} (Ctrl+I)`} disabled={preview} onClick={() => wrap('*')}><Italic size={15} /></button>
        <button type="button" className={tool} title={t('writing.editor.heading')} disabled={preview} onClick={() => insertLine('# ' + t('writing.editor.sample'))}><Heading size={15} /></button>
        <button type="button" className={tool} title={t('writing.editor.scene')} disabled={preview} onClick={() => insertLine('* * *')}><Sparkle size={15} /></button>
        <span className="mx-1 h-5 w-px bg-line" />
        <button type="button" onClick={() => setPreview((p) => !p)}
          className={`flex h-8 items-center gap-1.5 rounded-full px-3 text-xs transition ${preview ? 'bg-accent/15 text-accent' : 'text-muted hover:bg-panel-2 hover:text-text'}`}>
          {preview ? <PenLine size={14} /> : <Eye size={14} />}{preview ? t('writing.editor.write') : t('writing.editor.preview')}
        </button>
        <span className="ml-auto hidden pr-2 text-[11px] text-muted/80 lg:block">{t('writing.editor.hint')}</span>
      </div>
      {preview ? (
        <Prose text={value || t('writing.editor.empty')} poem={poem} className="min-h-[420px] text-[19px] leading-[1.8]" />
      ) : (
        <textarea ref={ref} value={value} onChange={(e) => onChange(e.target.value)} onKeyDown={onKey} spellCheck
          placeholder={placeholder ?? t('writing.editor.placeholder')}
          className="font-reading block w-full resize-none overflow-hidden bg-transparent text-[19px] leading-[1.8] text-text outline-none placeholder:text-muted/50" />
      )}
    </div>
  )
}

export function SaveBadge({ state }: { state: SaveState }) {
  const { t } = useTranslation()
  const color = state === 'error' ? 'text-red-300' : state === 'saved' ? 'text-muted' : 'text-accent-2'
  return (
    <span className={`flex items-center gap-1.5 text-xs ${color}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${state === 'saved' ? 'bg-emerald-400' : state === 'error' ? 'bg-red-400' : 'animate-pulse bg-accent-2'}`} />
      {t(`writing.save.${state}`)}
    </span>
  )
}
