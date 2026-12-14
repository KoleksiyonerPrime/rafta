import { useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CheckCircle2, FileUp, Loader2 } from 'lucide-react'
import Modal from './Modal'
import { strFromU8, unzipSync } from 'fflate'
import { parseGoodreads, parseImdb, parseLetterboxd, parseStoryGraph, parseTextList, runImport, type ImportRow, type ImportSummary } from '../lib/importers'
import { ENTRY_STATUSES, WORK_TYPES, type EntryStatus, type WorkType } from '../lib/types'

type Source = 'goodreads' | 'storygraph' | 'letterboxd' | 'imdb' | 'text'
const SOURCES: { id: Source; label: string }[] = [
  { id: 'text', label: '1000Kitap' },
  { id: 'goodreads', label: 'Goodreads' },
  { id: 'storygraph', label: 'StoryGraph' },
  { id: 'letterboxd', label: 'Letterboxd' },
  { id: 'imdb', label: 'IMDb' }
]
const LETTERBOXD_FILES = ['watched', 'ratings', 'diary', 'reviews', 'watchlist']

/** Seçilen CSV'leri okur; zip seçildiyse içindeki CSV'leri çıkarır (Letterboxd dışa aktarımı zip gelir) */
async function readFiles(files: File[], source: Source): Promise<{ name: string; text: string }[]> {
  const out: { name: string; text: string }[] = []
  for (const f of files) {
    const name = f.name.toLowerCase()
    if (!name.endsWith('.zip')) { out.push({ name, text: await f.text() }); continue }
    const entries = unzipSync(new Uint8Array(await f.arrayBuffer()), {
      filter: (e) => e.name.toLowerCase().endsWith('.csv') && !/(^|\/)(deleted|orphaned|likes|lists)\//i.test(e.name)
    })
    for (const [path, data] of Object.entries(entries)) out.push({ name: path.toLowerCase().split('/').pop()!, text: strFromU8(data) })
  }
  return source === 'letterboxd' ? out.filter((f) => LETTERBOXD_FILES.includes(f.name.replace(/\.csv$/, ''))) : out
}

function parse(source: Source, files: { name: string; text: string }[]): ImportRow[] {
  if (source === 'letterboxd') return parseLetterboxd(files)
  if (source === 'imdb') return parseImdb(files)
  const text = files[0]?.text ?? ''
  return source === 'goodreads' ? parseGoodreads(text) : parseStoryGraph(text)
}

export default function ImportModal({ onClose }: { onClose: () => void }) {
  const { t, i18n } = useTranslation()
  const [source, setSource] = useState<Source>('goodreads')
  const [rows, setRows] = useState<ImportRow[] | null>(null)
  const [fileNames, setFileNames] = useState<string[]>([])
  const [progress, setProgress] = useState<{ done: number; current: string } | null>(null)
  const [summary, setSummary] = useState<ImportSummary | null>(null)
  const abort = useRef<AbortController | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const [readError, setReadError] = useState(false)
  // Yapıştırılan liste (1000Kitap'ta dışa aktarma yok)
  const [listText, setListText] = useState('')
  const [listType, setListType] = useState<WorkType>('book')
  const [listStatus, setListStatus] = useState<EntryStatus>('completed')
  const [excluded, setExcluded] = useState<Set<string>>(new Set())
  const listRows = useMemo(() => parseTextList(listText, listType, listStatus), [listText, listType, listStatus])
  const toImport = source === 'text' ? listRows.filter((r) => !excluded.has(r.key)) : rows

  async function pick(files: FileList | null) {
    if (!files?.length) return
    setReadError(false)
    try {
      const read = await readFiles([...files], source)
      setFileNames([...files].map((f) => f.name))
      setRows(parse(source, read))
    } catch {
      setRows(null)
      setReadError(true)
    }
    if (fileRef.current) fileRef.current.value = ''
  }

  async function start() {
    if (!toImport?.length) return
    abort.current = new AbortController()
    setProgress({ done: 0, current: '' })
    const result = await runImport(toImport, i18n.language, (done, current) => setProgress({ done, current }), abort.current.signal)
    setSummary(result)
    setProgress(null)
  }

  const running = progress !== null

  return (
    <Modal title={t('import.title')} onClose={() => { abort.current?.abort(); onClose() }} wide>
      {summary ? (
        <div className="flex flex-col gap-3">
          <h3 className="flex items-center gap-2 font-semibold"><CheckCircle2 className="text-accent-2" size={20} />{t('import.doneTitle')}</h3>
          <ul className="flex flex-col gap-1 text-sm">
            <li>✓ {t('import.added', { count: summary.added })}</li>
            {summary.skipped > 0 && <li className="text-muted">↷ {t('import.skipped', { count: summary.skipped })}</li>}
            {summary.notFound.length > 0 && <li className="text-amber-300">? {t('import.notFound', { count: summary.notFound.length })}</li>}
            {summary.failed.length > 0 && <li className="text-red-300">✗ {t('import.failed', { count: summary.failed.length })}</li>}
          </ul>
          {[...summary.notFound, ...summary.failed].length > 0 && (
            <div className="max-h-40 overflow-y-auto rounded-xl bg-panel-2 p-3 text-xs text-muted">
              {[...summary.notFound, ...summary.failed].map((title, i) => <div key={i} className="bidi">{title}</div>)}
            </div>
          )}
          <button className="btn btn-primary self-end" onClick={onClose}>{t('common.close')}</button>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-5 gap-1.5">
            {SOURCES.map((s) => (
              <button key={s.id} disabled={running} onClick={() => { setSource(s.id); setRows(null); setFileNames([]); setReadError(false) }}
                className={`rounded-xl border px-2 py-2.5 text-sm font-medium transition ${source === s.id ? 'border-accent bg-accent/15' : 'border-line text-muted hover:text-text'}`}>
                {s.label}
                <span className="block text-[10px] font-normal text-muted">{t(`import.kinds.${s.id}`)}</span>
              </button>
            ))}
          </div>
          <p className="text-sm text-muted">{t(`import.hints.${source}`)}</p>
          {source === 'text' ? (
            <div className="flex flex-col gap-3">
              <div className="grid grid-cols-2 gap-3">
                <select className="input" disabled={running} value={listType} onChange={(e) => setListType(e.target.value as WorkType)}>
                  {WORK_TYPES.filter((w) => w !== 'game').map((w) => <option key={w} value={w}>{t(`type.${w}`)}</option>)}
                </select>
                <select className="input" disabled={running} value={listStatus} onChange={(e) => setListStatus(e.target.value as EntryStatus)}>
                  {ENTRY_STATUSES.map((st) => <option key={st} value={st}>{t(`status.${listType}.${st}`)}</option>)}
                </select>
              </div>
              <textarea className="input bidi h-32 resize-y font-mono text-xs" disabled={running} placeholder={t('import.listPlaceholder')}
                value={listText} onChange={(e) => { setListText(e.target.value); setExcluded(new Set()) }} />
              {listRows.length > 0 && (
                <div>
                  <p className="mb-1 text-xs text-muted">{t('import.listPreview', { count: listRows.length - excluded.size })}</p>
                  <div className="max-h-44 overflow-y-auto rounded-xl bg-panel-2 p-2 text-xs">
                    {listRows.map((r) => (
                      <label key={r.key} className="flex cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 hover:bg-line/40">
                        <input type="checkbox" disabled={running} checked={!excluded.has(r.key)} onChange={() => setExcluded((cur) => {
                          const next = new Set(cur)
                          if (next.has(r.key)) next.delete(r.key); else next.add(r.key)
                          return next
                        })} />
                        <span className={`bidi truncate ${excluded.has(r.key) ? 'text-muted line-through' : ''}`}>{r.title}</span>
                        {r.creator && <span className="truncate text-muted">· {r.creator}</span>}
                      </label>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
          <>
          <p className="text-xs text-muted">{t('import.ratingNote')}</p>

          <input ref={fileRef} type="file" accept=".csv,text/csv,.zip,application/zip" multiple={source === 'letterboxd' || source === 'imdb'} hidden onChange={(e) => pick(e.target.files)} />
          <button disabled={running} onClick={() => fileRef.current?.click()}
            className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-line p-6 text-sm text-muted transition hover:border-accent hover:text-text disabled:opacity-50">
            <FileUp size={22} />
            {fileNames.length ? fileNames.join(', ') : t('import.pick')}
            {rows && <span className={rows.length ? 'text-accent-2' : 'text-amber-300'}>{rows.length ? t('import.found', { count: rows.length }) : t('import.nothingFound')}</span>}
            {readError && <span className="text-red-300">{t('import.readError')}</span>}
          </button>
          </>
          )}

          {running && toImport && (
            <div>
              <div className="h-2 overflow-hidden rounded-full bg-line">
                <div className="h-full rounded-full bg-gradient-to-r from-accent to-accent-2 transition-all" style={{ width: `${(progress.done / toImport.length) * 100}%` }} />
              </div>
              <p className="bidi mt-1.5 truncate text-xs text-muted">{t('import.progress', { done: progress.done, total: toImport.length, current: progress.current })}</p>
            </div>
          )}

          <div className="flex justify-end gap-2">
            {running
              ? <button className="btn btn-ghost" onClick={() => abort.current?.abort()}>{t('import.cancel')}</button>
              : <button className="btn btn-ghost" onClick={onClose}>{t('common.cancel')}</button>}
            <button className="btn btn-primary" disabled={!toImport?.length || running} onClick={start}>
              {running && <Loader2 size={16} className="animate-spin" />}{t('import.start')}
            </button>
          </div>
        </div>
      )}
    </Modal>
  )
}
