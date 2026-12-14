import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { ImagePlus, Loader2 } from 'lucide-react'
import Modal from './Modal'
import WorkCover from './WorkCover'
import { PLATFORMS, platformLabel } from '../lib/games'
import { errorKey, searchWorks } from '../lib/api'
import { normalizeIsbn } from '../lib/isbn'
import { LANGUAGES, languageName } from '../lib/languages'
import { createManualWork } from '../lib/library'
import { WORK_TYPES, type Work, type WorkType } from '../lib/types'

const list = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean)

/** Hiçbir kaynakta bulunamayan eserler (ör. az bilinen Farsça kitaplar) için */
export default function ManualWorkForm({ initialTitle = '', initialType = 'book', onCreated, onPickExisting, onClose }: {
  initialTitle?: string
  initialType?: WorkType
  onCreated: (w: Work) => void
  onPickExisting: (w: Work) => void
  onClose: () => void
}) {
  const { t, i18n } = useTranslation()
  const [type, setType] = useState<WorkType>(initialType)
  const [title, setTitle] = useState(initialTitle)
  const [originalTitle, setOriginalTitle] = useState('')
  const [altTitles, setAltTitles] = useState('')
  const [creators, setCreators] = useState('')
  const [year, setYear] = useState('')
  const [language, setLanguage] = useState('')
  const [isbn, setIsbn] = useState('')
  const [publisher, setPublisher] = useState('')
  const [count, setCount] = useState('')
  const [description, setDescription] = useState('')
  const [platforms, setPlatforms] = useState<string[]>([])
  const [story, setStory] = useState<'yes' | 'no' | ''>('')
  const [cover, setCover] = useState<File | null>(null)
  const [similar, setSimilar] = useState<Work[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const coverPreview = useMemo(() => (cover ? URL.createObjectURL(cover) : null), [cover])

  // Kopya eser oluşmasın: yazarken katalogdaki benzerleri göster
  useEffect(() => {
    if (title.trim().length < 3) return setSimilar([])
    const timer = setTimeout(() => searchWorks(title.trim(), type).then((r) => setSimilar(r.slice(0, 4))).catch(() => {}), 400)
    return () => clearTimeout(timer)
  }, [title, type])

  const isbnValue = isbn.trim() ? normalizeIsbn(isbn) : null
  const isbnInvalid = type === 'book' && isbn.trim() !== '' && !isbnValue

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true); setError(null)
    try {
      const n = parseInt(count, 10)
      const y = parseInt(year, 10)
      const work = await createManualWork({
        type,
        title: title.trim(),
        original_title: originalTitle.trim() || undefined,
        alt_titles: list(altTitles),
        creators: list(creators),
        year: Number.isFinite(y) ? y : undefined,
        original_language: language || undefined,
        isbn13: type === 'book' ? isbnValue ?? undefined : undefined,
        publisher: type === 'book' ? publisher.trim() || undefined : undefined,
        page_count: type === 'book' && n > 0 ? n : undefined,
        episode_count: type === 'series' && n > 0 ? n : undefined,
        description: description.trim() || undefined,
        ...(type === 'game' ? { platforms, has_story: story === '' ? null : story === 'yes' } : {})
      }, cover ?? undefined)
      onCreated(work)
    } catch (err) {
      setError(t(errorKey(err)))
      setBusy(false)
    }
  }

  return (
    <Modal title={t('manual.title')} onClose={onClose} wide>
      <form onSubmit={submit} className="grid grid-cols-[140px_1fr] gap-5">
        <div className="flex flex-col gap-2">
          <button type="button" onClick={() => fileRef.current?.click()} className="group relative">
            <WorkCover work={{ type, title: title || '…', cover_url: coverPreview }} />
            <span className="absolute inset-0 grid place-items-center rounded-xl bg-black/50 opacity-0 transition group-hover:opacity-100">
              <ImagePlus size={20} />
            </span>
          </button>
          <span className="text-center text-xs text-muted">{t('manual.pickCover')}</span>
          <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => setCover(e.target.files?.[0] ?? null)} />
        </div>

        <div className="flex flex-col gap-4">
          <div className="flex gap-1.5">
            {WORK_TYPES.map((wt) => (
              <button key={wt} type="button" onClick={() => setType(wt)}
                className={`flex-1 rounded-xl border px-3 py-2 text-sm transition ${type === wt ? 'border-accent bg-accent/15' : 'border-line text-muted hover:text-text'}`}>
                {t(`type.${wt}`)}
              </button>
            ))}
          </div>
          <div>
            <label className="label">{t('manual.titleField')} *</label>
            <input autoFocus className="input bidi" value={title} maxLength={500} onChange={(e) => setTitle(e.target.value)} />
          </div>

          {similar.length > 0 && (
            <div className="rounded-xl border border-amber-400/30 bg-amber-400/5 p-3">
              <p className="mb-2 text-xs text-amber-200">{t('manual.similar')}</p>
              <div className="flex gap-2">
                {similar.map((w) => (
                  <button key={w.id} type="button" onClick={() => onPickExisting(w)} className="w-16 text-left">
                    <WorkCover work={w} small />
                    <div className="bidi mt-1 line-clamp-2 text-[10px]">{w.title}</div>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">{t('manual.originalTitle')}</label>
              <input className="input bidi" value={originalTitle} maxLength={500} onChange={(e) => setOriginalTitle(e.target.value)} />
            </div>
            <div>
              <label className="label">{t(`manual.creators.${type}`)}</label>
              <input className="input bidi" placeholder={t('manual.creatorsHint')} value={creators} onChange={(e) => setCreators(e.target.value)} />
            </div>
          </div>
          <div>
            <label className="label">{t('manual.altTitles')}</label>
            <input className="input bidi" placeholder={t('manual.altHint')} value={altTitles} onChange={(e) => setAltTitles(e.target.value)} />
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="label">{t('manual.year')}</label>
              <input className="input" type="number" min={0} max={2100} value={year} onChange={(e) => setYear(e.target.value)} />
            </div>
            <div>
              <label className="label">{t('manual.language')}</label>
              <select className="input" value={language} onChange={(e) => setLanguage(e.target.value)}>
                <option value="">–</option>
                {LANGUAGES.map((c) => <option key={c} value={c}>{languageName(c, i18n.language)}</option>)}
              </select>
            </div>
            {(type === 'book' || type === 'series') && (
              <div>
                <label className="label">{type === 'book' ? t('manual.pages') : t('manual.episodes')}</label>
                <input className="input" type="number" min={1} value={count} onChange={(e) => setCount(e.target.value)} />
              </div>
            )}
          </div>
          {type === 'game' && (
            <>
              <div>
                <label className="label">{t('games.platforms')} <span className="font-normal text-muted">· {t('manual.platformsHint')}</span></label>
                <div className="flex flex-wrap gap-1.5" data-testid="manual-platforms">
                  {PLATFORMS.map(({ code }) => {
                    const on = platforms.includes(code)
                    return (
                      <button key={code} type="button" onClick={() => setPlatforms((cur) => (on ? cur.filter((c) => c !== code) : [...cur, code]))}
                        className={`rounded-full border px-2.5 py-1 text-xs transition ${on ? 'border-accent bg-accent/15 text-text' : 'border-line text-muted hover:text-text'}`}>
                        {platformLabel(code, t)}
                      </button>
                    )
                  })}
                </div>
              </div>
              <div>
                <label className="label">{t('games.story')}</label>
                <div className="flex gap-1.5">
                  {(['yes', 'no', ''] as const).map((v) => (
                    <button key={v || 'unknown'} type="button" onClick={() => setStory(v)}
                      className={`rounded-xl border px-3 py-1.5 text-xs transition ${story === v ? 'border-accent bg-accent/15 text-text' : 'border-line text-muted hover:text-text'}`}>
                      {v === 'yes' ? t('games.hasStory') : v === 'no' ? t('games.noStory') : t('games.storyUnknown')}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}
          {type === 'book' && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label">{t('manual.publisher')}</label>
                <input className="input bidi" maxLength={200} placeholder={t('manual.publisherHint')} value={publisher} onChange={(e) => setPublisher(e.target.value)} />
              </div>
              <div>
                <label className="label">{t('manual.isbn')}</label>
                <input className={`input ${isbnInvalid ? 'border-red-400' : ''}`} value={isbn} onChange={(e) => setIsbn(e.target.value)} />
                {isbnInvalid && <p className="mt-1 text-xs text-red-300">{t('manual.invalidIsbn')}</p>}
              </div>
            </div>
          )}
          <div>
            <label className="label">{t('manual.description')}</label>
            <textarea className="input bidi h-20 resize-y" maxLength={10000} value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>

          {error && <p className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" className="btn btn-ghost" onClick={onClose}>{t('common.cancel')}</button>
            <button className="btn btn-primary" disabled={busy || !title.trim() || isbnInvalid}>
              {busy && <Loader2 size={16} className="animate-spin" />}{t('manual.create')}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  )
}
