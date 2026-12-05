import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Loader2, Quote } from 'lucide-react'
import Modal from './Modal'
import PostList from './PostList'
import { createPost } from '../lib/feed'
import { errorKey } from '../lib/api'
import type { Work } from '../lib/types'

/** Bir eserin alıntıları: herkesin paylaştıkları + yeni alıntı ekleme */
export default function QuotesModal({ work, onClose }: { work: Work; onClose: () => void }) {
  const { t } = useTranslation()
  const [text, setText] = useState('')
  const [page, setPage] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!text.trim()) return
    setBusy(true); setError(null)
    try {
      const p = parseInt(page, 10)
      await createPost({ work_id: work.id, quote_text: text.trim(), quote_page: p > 0 ? p : undefined, body: note.trim() || undefined })
      setText(''); setPage(''); setNote('')
    } catch (err) {
      setError(t(errorKey(err)))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title={t('quotes.title', { title: work.title })} onClose={onClose} wide>
      <form onSubmit={submit} className="mb-5 flex flex-col gap-2 rounded-2xl border border-line bg-panel-2/40 p-4">
        <textarea className="input bidi h-24 resize-y font-serif italic" maxLength={2000} placeholder={t('quotes.placeholder')}
          value={text} onChange={(e) => setText(e.target.value)} />
        <div className="flex flex-wrap items-center gap-2">
          {work.type === 'book' && (
            <input className="input w-24 py-1.5" type="number" min={1} placeholder={t('quotes.page')} value={page} onChange={(e) => setPage(e.target.value)} />
          )}
          <input className="input bidi min-w-0 flex-1 py-1.5" maxLength={500} placeholder={t('quotes.note')} value={note} onChange={(e) => setNote(e.target.value)} />
          <button className="btn btn-primary" disabled={busy || !text.trim()}>
            {busy ? <Loader2 size={15} className="animate-spin" /> : <Quote size={15} />}{t('quotes.share')}
          </button>
        </div>
        {error && <p className="text-xs text-red-300">{error}</p>}
      </form>
      <PostList mode="work_quotes" target={work.id} empty={<p className="py-6 text-center text-sm text-muted">{t('quotes.empty')}</p>} />
    </Modal>
  )
}
