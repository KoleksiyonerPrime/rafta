import { useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ImagePlus, Loader2, Trash2, X } from 'lucide-react'
import WritingCover from './WritingCover'
import LicenseBadge from './LicenseBadge'
import { SaveBadge, useAutosave } from './ProseEditor'
import { errorKey } from '../../lib/api'
import { GENRES, LICENSES, updateWriting, uploadWritingCover, type Genre, type License, type WritingDetail, type WritingPatch } from '../../lib/writing'

const LANGS = ['tr', 'en', 'fa', 'ar', 'az', 'ku', 'de', 'fr', 'es', 'it', 'ru', 'ja', 'ko']

/** Eserin bilgileri: kapak, özet, tür, etiketler, dil, haklar, +18, tamamlandı. Otomatik kaydedilir. */
export default function WritingSettings({ writing, onChange }: { writing: WritingDetail; onChange?: (patch: WritingPatch) => void }) {
  const { t, i18n } = useTranslation()
  const [meta, setMeta] = useState<WritingPatch>({
    title: writing.title, summary: writing.summary ?? '', cover_url: writing.cover_url, language: writing.language,
    genre: writing.genre, tags: writing.tags, mature: writing.mature, license: writing.license, completed: writing.completed
  })
  const [tagDraft, setTagDraft] = useState('')
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const file = useRef<HTMLInputElement>(null)
  const clean = useMemo(() => ({ ...meta, title: meta.title?.trim() || writing.title, summary: meta.summary?.trim() || null }), [meta, writing.title])
  const [state] = useAutosave(clean, async (m) => { await updateWriting(writing.id, m); onChange?.(m) }, 900)
  const langName = useMemo(() => { try { return new Intl.DisplayNames([i18n.language], { type: 'language' }) } catch { return null } }, [i18n.language])
  const set = (p: WritingPatch) => setMeta((m) => ({ ...m, ...p }))

  function addTag(raw: string) {
    const tag = raw.trim().replace(/^#/, '').slice(0, 30)
    if (!tag || (meta.tags ?? []).length >= 10 || meta.tags?.includes(tag.toLocaleLowerCase())) return
    set({ tags: [...(meta.tags ?? []), tag.toLocaleLowerCase()] })
  }

  async function pickCover(f: File | undefined) {
    if (!f) return
    setUploading(true); setError(null)
    try { set({ cover_url: await uploadWritingCover(f) }) } catch (e) { setError(t(errorKey(e))) } finally {
      setUploading(false)
      if (file.current) file.current.value = ''
    }
  }

  return (
    <div className="card flex flex-col gap-5">
      <div className="flex items-center justify-between">
        <h2 className="text-lg">{t('writing.settings')}</h2>
        <SaveBadge state={state} />
      </div>

      <div className="flex gap-4">
        <div className="group relative w-28 shrink-0">
          <WritingCover writing={{ ...writing, title: meta.title || writing.title, cover_url: meta.cover_url ?? null }} size="sm" />
          <button type="button" onClick={() => file.current?.click()} disabled={uploading}
            className="absolute inset-0 grid place-items-center rounded-lg bg-black/55 text-xs text-white opacity-0 transition group-hover:opacity-100">
            <span className="flex flex-col items-center gap-1">{uploading ? <Loader2 className="animate-spin" size={18} /> : <ImagePlus size={18} />}{t('writing.cover')}</span>
          </button>
          <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => pickCover(e.target.files?.[0])} />
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-2 text-xs text-muted">
          <p>{t('writing.coverHint')}</p>
          {meta.cover_url && (
            <button type="button" onClick={() => set({ cover_url: null })} className="flex w-fit items-center gap-1 hover:text-red-300"><Trash2 size={12} />{t('writing.removeCover')}</button>
          )}
          {error && <p className="text-red-300">{error}</p>}
        </div>
      </div>

      <div>
        <label className="label">{t('writing.titleLabel')}</label>
        <input className="input font-display text-base" maxLength={200} value={meta.title} onChange={(e) => set({ title: e.target.value })} />
      </div>

      <div>
        <label className="label">{t('writing.summary')}</label>
        <textarea className="input min-h-28 resize-y leading-relaxed" maxLength={3000} value={meta.summary ?? ''}
          placeholder={t('writing.summaryPlaceholder')} onChange={(e) => set({ summary: e.target.value })} />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label">{t('writing.genre')}</label>
          <select className="input" value={meta.genre ?? ''} onChange={(e) => set({ genre: (e.target.value || null) as Genre | null })}>
            <option value="">—</option>
            {GENRES.map((g) => <option key={g} value={g}>{t(`writing.genres.${g}`)}</option>)}
          </select>
        </div>
        <div>
          <label className="label">{t('writing.language')}</label>
          <select className="input" value={meta.language} onChange={(e) => set({ language: e.target.value })}>
            {LANGS.map((l) => <option key={l} value={l}>{langName?.of(l) ?? l}</option>)}
          </select>
        </div>
      </div>

      <div>
        <label className="label">{t('writing.tags')} <span className="font-normal opacity-70">({(meta.tags ?? []).length}/10)</span></label>
        <div className="flex flex-wrap gap-1.5 rounded-xl border border-line/80 bg-panel-2/70 p-2">
          {(meta.tags ?? []).map((tag) => (
            <span key={tag} className="chip text-text">#{tag}
              <button type="button" onClick={() => set({ tags: meta.tags!.filter((x) => x !== tag) })} className="text-muted hover:text-red-300"><X size={11} /></button>
            </span>
          ))}
          <input value={tagDraft} onChange={(e) => setTagDraft(e.target.value)} maxLength={30}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); addTag(tagDraft); setTagDraft('') }
              else if (e.key === 'Backspace' && !tagDraft && meta.tags?.length) set({ tags: meta.tags.slice(0, -1) })
            }}
            onBlur={() => { addTag(tagDraft); setTagDraft('') }}
            placeholder={(meta.tags ?? []).length ? '' : t('writing.tagsPlaceholder')} className="min-w-24 flex-1 bg-transparent px-1 text-sm outline-none placeholder:text-muted/60" />
        </div>
      </div>

      <div>
        <label className="label">{t('writing.rights')}</label>
        <select className="input" value={meta.license} onChange={(e) => set({ license: e.target.value as License })}>
          {LICENSES.map((l) => <option key={l} value={l}>{t(`writing.licenses.${l}.name`)}</option>)}
        </select>
        <div className="mt-2.5"><LicenseBadge license={meta.license as License} detailed /></div>
      </div>

      <div className="flex flex-col gap-2.5">
        <Toggle checked={!!meta.mature} onChange={(v) => set({ mature: v })} label={t('writing.mature')} hint={t('writing.matureHint')} />
        {writing.kind === 'book' && <Toggle checked={!!meta.completed} onChange={(v) => set({ completed: v })} label={t('writing.markCompleted')} hint={t('writing.markCompletedHint')} />}
      </div>
    </div>
  )
}

function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint: string }) {
  return (
    <label className="flex cursor-pointer items-start gap-3 rounded-xl p-1">
      <span className={`relative mt-0.5 h-5 w-9 shrink-0 rounded-full transition ${checked ? 'bg-accent' : 'bg-line'}`}>
        <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${checked ? 'left-[18px]' : 'left-0.5'}`} />
      </span>
      <input type="checkbox" className="hidden" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="text-sm">
        <span className="block font-medium">{label}</span>
        <span className="block text-xs text-muted">{hint}</span>
      </span>
    </label>
  )
}
