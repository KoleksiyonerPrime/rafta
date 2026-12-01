import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CheckCircle2, FileUp, Loader2 } from 'lucide-react'
import Modal from './Modal'
import { hasTmdb } from '../lib/external'
import { parseGoodreads, parseLetterboxd, runImport, type ImportRow, type ImportSummary } from '../lib/importers'

type Source = 'goodreads' | 'letterboxd'

export default function ImportModal({ onClose }: { onClose: () => void }) {
  const { t, i18n } = useTranslation()
  const [source, setSource] = useState<Source>('goodreads')
  const [rows, setRows] = useState<ImportRow[] | null>(null)
  const [fileNames, setFileNames] = useState<string[]>([])
  const [progress, setProgress] = useState<{ done: number; current: string } | null>(null)
  const [summary, setSummary] = useState<ImportSummary | null>(null)
  const abort = useRef<AbortController | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  async function pick(files: FileList | null) {
    if (!files?.length) return
    const read = await Promise.all([...files].map(async (f) => ({ name: f.name.toLowerCase(), text: await f.text() })))
    setFileNames(read.map((f) => f.name))
    setRows(source === 'goodreads' ? parseGoodreads(read[0].text) : parseLetterboxd(read))
  }

  async function start() {
    if (!rows) return
    abort.current = new AbortController()
    setProgress({ done: 0, current: '' })
    const result = await runImport(rows, i18n.language, (done, current) => setProgress({ done, current }), abort.current.signal)
    setSummary(result)
    setProgress(null)
  }

  const running = progress !== null
  const blocked = source === 'letterboxd' && !hasTmdb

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
          <div className="flex gap-1.5">
            {(['goodreads', 'letterboxd'] as const).map((s) => (
              <button key={s} disabled={running} onClick={() => { setSource(s); setRows(null); setFileNames([]) }}
                className={`flex-1 rounded-xl border px-3 py-2.5 text-sm font-medium transition ${source === s ? 'border-accent bg-accent/15' : 'border-line text-muted hover:text-text'}`}>
                {s === 'goodreads' ? 'Goodreads' : 'Letterboxd'}
              </button>
            ))}
          </div>
          <p className="text-sm text-muted">{source === 'goodreads' ? t('import.goodreadsHint') : t('import.letterboxdHint')}</p>
          <p className="text-xs text-muted">{t('import.ratingNote')}</p>
          {blocked && <p className="rounded-lg bg-amber-400/10 px-3 py-2 text-sm text-amber-200">{t('import.needTmdb')}</p>}

          <input ref={fileRef} type="file" accept=".csv,text/csv" multiple={source === 'letterboxd'} hidden onChange={(e) => pick(e.target.files)} />
          <button disabled={running || blocked} onClick={() => fileRef.current?.click()}
            className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-line p-6 text-sm text-muted transition hover:border-accent hover:text-text disabled:opacity-50">
            <FileUp size={22} />
            {fileNames.length ? fileNames.join(', ') : t('import.pick')}
            {rows && <span className="text-accent-2">{t('import.found', { count: rows.length })}</span>}
          </button>

          {running && rows && (
            <div>
              <div className="h-2 overflow-hidden rounded-full bg-line">
                <div className="h-full rounded-full bg-gradient-to-r from-accent to-accent-2 transition-all" style={{ width: `${(progress.done / rows.length) * 100}%` }} />
              </div>
              <p className="bidi mt-1.5 truncate text-xs text-muted">{t('import.progress', { done: progress.done, total: rows.length, current: progress.current })}</p>
            </div>
          )}

          <div className="flex justify-end gap-2">
            {running
              ? <button className="btn btn-ghost" onClick={() => abort.current?.abort()}>{t('import.cancel')}</button>
              : <button className="btn btn-ghost" onClick={onClose}>{t('common.cancel')}</button>}
            <button className="btn btn-primary" disabled={!rows?.length || running || blocked} onClick={start}>
              {running && <Loader2 size={16} className="animate-spin" />}{t('import.start')}
            </button>
          </div>
        </div>
      )}
    </Modal>
  )
}
