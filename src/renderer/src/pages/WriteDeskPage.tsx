import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { BookMarked, Feather, Loader2, ScrollText } from 'lucide-react'
import Modal from '../components/Modal'
import WritingCard from '../components/writing/WritingCard'
import { errorKey } from '../lib/api'
import { createWriting, listWritings, type Writing, type WritingKind } from '../lib/writing'

/** Yazı masası: kendi taslakların ve yayınladıkların + yeni eser */
export default function WriteDeskPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [items, setItems] = useState<Writing[] | null>(null)
  const [creating, setCreating] = useState<WritingKind | null>(null)
  const [title, setTitle] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => { listWritings('mine', { limit: 50 }).then(setItems).catch(() => setItems([])) }, [])

  async function create() {
    if (!creating || !title.trim()) return
    setBusy(true); setError(null)
    try {
      const id = await createWriting(creating, title.trim())
      navigate(`/write/${id}`)
    } catch (e) {
      setError(t(errorKey(e)))
      setBusy(false)
    }
  }

  const drafts = items?.filter((w) => !w.published_at) ?? []
  const published = items?.filter((w) => w.published_at) ?? []
  const totalWords = items?.reduce((n, w) => n + w.words, 0) ?? 0

  const startCard = (kind: WritingKind, Icon: typeof Feather) => (
    <button onClick={() => { setCreating(kind); setTitle(''); setError(null) }}
      className="card group relative flex items-start gap-4 overflow-hidden text-left transition hover:-translate-y-0.5 hover:border-accent/40">
      <div className="pointer-events-none absolute -right-10 -top-10 h-36 w-36 rounded-full opacity-20 blur-2xl transition group-hover:opacity-35"
        style={{ background: kind === 'story' ? 'var(--color-accent-2)' : 'var(--color-accent)' }} />
      <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-accent/12 text-accent"><Icon size={22} /></span>
      <span>
        <span className="font-display block text-xl font-semibold">{t(`writing.new.${kind}`)}</span>
        <span className="mt-1 block text-sm leading-relaxed text-muted">{t(`writing.new.${kind}Hint`)}</span>
      </span>
    </button>
  )

  return (
    <div className="mx-auto max-w-6xl p-8">
      <header className="mb-8">
        <h1 className="flex items-center gap-3 text-4xl tracking-tight"><Feather className="text-accent" size={30} />{t('writing.deskTitle')}</h1>
        <p className="mt-2 max-w-xl text-muted">{t('writing.deskSubtitle')}</p>
        {totalWords > 0 && <p className="mt-3 text-sm text-accent-2">{t('writing.totalWords', { count: totalWords })}</p>}
      </header>

      <div className="mb-10 grid gap-5 md:grid-cols-2">
        {startCard('story', ScrollText)}
        {startCard('book', BookMarked)}
      </div>

      {items === null ? (
        <div className="grid gap-5 lg:grid-cols-2">{[0, 1].map((i) => <div key={i} className="h-44 animate-pulse rounded-[1.25rem] bg-panel" />)}</div>
      ) : (
        <>
          {drafts.length > 0 && (
            <section className="mb-10">
              <h2 className="mb-4 text-xl">{t('writing.drafts')} <span className="text-base text-muted">({drafts.length})</span></h2>
              <div className="grid gap-5 lg:grid-cols-2">{drafts.map((w) => <WritingCard key={w.id} w={w} to={`/write/${w.id}`} />)}</div>
            </section>
          )}
          {published.length > 0 && (
            <section>
              <h2 className="mb-4 text-xl">{t('writing.published')} <span className="text-base text-muted">({published.length})</span></h2>
              <div className="grid gap-5 lg:grid-cols-2">
                {published.map((w) => (
                  <WritingCard key={w.id} w={w} to={`/write/${w.id}`}
                    footer={<Link to={`/read/${w.id}`} className="ml-auto text-accent hover:underline">{t('writing.viewAsReader')}</Link>} />
                ))}
              </div>
            </section>
          )}
          {items.length === 0 && (
            <div className="card py-10 text-center">
              <p className="font-display text-xl">{t('writing.deskEmpty')}</p>
              <p className="mt-1 text-sm text-muted">{t('writing.deskEmptyHint')}</p>
            </div>
          )}
        </>
      )}

      {creating && (
        <Modal title={t(`writing.new.${creating}`)} onClose={() => setCreating(null)}>
          <form onSubmit={(e) => { e.preventDefault(); create() }}>
            <label className="label">{t('writing.titleLabel')}</label>
            <input autoFocus className="input font-display text-lg" maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)}
              placeholder={creating === 'story' ? t('writing.titlePlaceholderStory') : t('writing.titlePlaceholderBook')} />
            <p className="mt-2 text-xs text-muted">{t('writing.new.draftNote')}</p>
            {error && <p className="mt-3 rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p>}
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" className="btn btn-ghost" onClick={() => setCreating(null)}>{t('common.cancel')}</button>
              <button className="btn btn-primary" disabled={busy || !title.trim()}>
                {busy ? <Loader2 size={15} className="animate-spin" /> : <Feather size={15} />}{t('writing.new.start')}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  )
}
