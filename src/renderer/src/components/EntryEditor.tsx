import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { BookOpenText, ExternalLink, Hash, Heart, Loader2, Lock, Plus, Quote, Trash2, Trophy } from 'lucide-react'
import WorkLoans from './WorkLoans'
import QuotesModal from './QuotesModal'
import SimilarWorks from './SimilarWorks'
import CoverUpload from './CoverUpload'
import { useNavigate } from 'react-router-dom'
import { openWorkRoom, workRoomInfo } from '../lib/chat'
import { MIN_WORDS, reviewQuality } from '../lib/reviewQuality'
import { refreshPointsAfter, usePoints } from '../lib/points'
import Modal from './Modal'
import RatingInput from './RatingInput'
import ReviewText from './ReviewText'
import { STATUS_PILL } from './status'
import { errorKey } from '../lib/api'
import { sourceUrl } from '../lib/external'
import { LANGUAGES, languageName } from '../lib/languages'
import { createShelf, deleteEntry, saveEntry, setWorkShelves, shareToFeed } from '../lib/library'
import { ENTRY_STATUSES, type EntryStatus, type LibraryEntry, type Shelf, type Work } from '../lib/types'
import { openExternal } from '../lib/native'
import { PLATFORMS, platformLabel, sortPlatforms, statusKey } from '../lib/games'
import { PlatformBadge } from './WorkCover'

const today = () => new Date().toISOString().slice(0, 10)

export default function EntryEditor({ work, entry, shelves, readOnly = false, ownerName, onClose, onAddToMine, onShelvesChanged, initialStatus }: {
  work: Work
  entry: LibraryEntry | null
  /** düzenlemede: kendi raflarım; salt okunurda: sahibinin görünür rafları */
  shelves: Shelf[]
  readOnly?: boolean
  ownerName?: string
  onClose: () => void
  onAddToMine?: () => void
  onShelvesChanged?: () => void
  /** "Bitirdim" tuşundan: durum önceden seçili gelir (puan ve paylaşım için) */
  initialStatus?: EntryStatus
}) {
  const { t, i18n } = useTranslation()
  const [status, setStatus] = useState<EntryStatus>(initialStatus ?? entry?.status ?? 'planned')
  const [rating, setRating] = useState<number | null>(entry?.rating ?? null)
  const [progress, setProgress] = useState(() => {
    const total = work.type === 'book' ? work.page_count : work.type === 'series' ? work.episode_count : null
    if (initialStatus === 'completed' && total) return String(total)
    return entry?.progress?.toString() ?? ''
  })
  const [startedAt, setStartedAt] = useState(entry?.started_at ?? '')
  const [finishedAt, setFinishedAt] = useState(entry?.finished_at ?? '')
  const [readLanguage, setReadLanguage] = useState(entry?.read_language ?? '')
  const [translator, setTranslator] = useState(entry?.translator ?? '')
  const [review, setReview] = useState(entry?.review ?? '')
  const [spoiler, setSpoiler] = useState(entry?.review_spoiler ?? false)
  const [favorite, setFavorite] = useState(entry?.is_favorite ?? false)
  const isGame = work.type === 'game'
  // Oyunlarda: oynadığım platform (oyunun tek platformu varsa o seçili gelir) ve %100 / platin
  const [platform, setPlatform] = useState(entry?.platform ?? (!entry && work.platforms?.length === 1 ? work.platforms[0] : ''))
  const [fullCompletion, setFullCompletion] = useState(entry?.full_completion ?? false)
  const [myShelves, setMyShelves] = useState(shelves)
  const [selectedShelves, setSelectedShelves] = useState(() => new Set(shelves.filter((s) => s.work_ids.includes(work.id)).map((s) => s.id)))
  const [newShelf, setNewShelf] = useState<string | null>(null)
  const [share, setShare] = useState(true)
  const [shareNote, setShareNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => setMyShelves(shelves), [shelves])
  const points = usePoints()

  // Eserin tartışma odası (kaç kişi var?)
  const navigate = useNavigate()
  const [room, setRoom] = useState<{ members: number; joined: boolean } | null>(null)
  const [quotesOpen, setQuotesOpen] = useState(false)
  useEffect(() => { workRoomInfo(work.id).then((r) => setRoom(r ?? { members: 0, joined: false })).catch(() => {}) }, [work.id])
  async function goToRoom() {
    const id = await openWorkRoom(work.id)
    onClose()
    navigate(`/chat/${id}`)
  }

  // "Her seferinde sor": yeni ekleme, bitirme, puan değişikliği veya ilk kez inceleme yazınca paylaşım kutusu (işaretli) çıkar.
  // İnceleme sonradan düzenlenirse yeni gönderi gerekmez: akıştaki paylaşım kayda canlı bağlı.
  const shareEligible = !readOnly && (!entry || (status === 'completed' && entry.status !== 'completed') ||
    (rating != null && rating !== entry.rating) || (!entry.review?.trim() && review.trim() !== ''))

  function changeStatus(s: EntryStatus) {
    setStatus(s)
    if (s === 'completed' && !finishedAt) setFinishedAt(today())
    if (s === 'in_progress' && !startedAt) setStartedAt(today())
  }

  async function addShelf() {
    const name = newShelf?.trim()
    if (!name) return setNewShelf(null)
    try {
      const shelf = await createShelf(name)
      setMyShelves((s) => [...s, shelf])
      setSelectedShelves((s) => new Set(s).add(shelf.id))
      setNewShelf(null)
      onShelvesChanged?.()
    } catch (e) {
      setError(t(errorKey(e)))
    }
  }

  async function save(e?: FormEvent) {
    e?.preventDefault()
    setBusy(true); setError(null)
    try {
      const n = parseInt(progress, 10)
      const saved = await saveEntry({
        work_id: work.id,
        status,
        rating,
        progress: Number.isFinite(n) && n >= 0 ? n : null,
        started_at: startedAt || null,
        finished_at: status === 'completed' || status === 'dropped' ? finishedAt || null : null,
        read_language: work.type === 'book' ? readLanguage || null : null,
        translator: work.type === 'book' ? translator.trim() || null : null,
        review: review.trim() || null,
        review_spoiler: spoiler,
        is_favorite: favorite,
        ...(isGame ? { platform: platform || null, full_completion: fullCompletion } : {})
      })
      await setWorkShelves(work.id, myShelves, selectedShelves)
      if (shareEligible && share) await shareToFeed(saved, shareNote)
      // İnceleme puanı kazanıldıysa kutla (puanı sunucu verir)
      if (points && review.trim()) refreshPointsAfter(points.balance)
      onClose()
    } catch (err) {
      setError(t(errorKey(err)))
      setBusy(false)
    }
  }

  async function remove() {
    if (!entry || !confirm(t('entry.deleteConfirm'))) return
    await deleteEntry(entry.id)
    onClose()
  }

  const total = work.type === 'book' ? work.page_count : work.type === 'series' ? work.episode_count : null
  // Platform listesi: önce oyunun çıktığı platformlar, sonra diğerleri
  const platformOptions = useMemo(() => {
    const own = sortPlatforms(work.platforms ?? [])
    return { own, rest: PLATFORMS.map((p) => p.code).filter((c) => !own.includes(c)) }
  }, [work.platforms])
  const link = sourceUrl(work.source, work.external_id)
  const langs = useMemo(() => LANGUAGES.map((c) => ({ c, name: languageName(c, i18n.language) })), [i18n.language])
  const visibleShelves = readOnly ? myShelves.filter((s) => s.work_ids.includes(work.id)) : myShelves

  return (
    <Modal title={readOnly ? t('entry.readOnlyTitle', { name: ownerName }) : entry ? work.title : t('entry.add')} onClose={onClose} wide="xl">
      {quotesOpen && <QuotesModal work={work} onClose={() => setQuotesOpen(false)} />}
      <div className="grid grid-cols-[180px_1fr] gap-6" onKeyDown={(e) => { if (e.key === 'Enter' && e.ctrlKey && !readOnly) save() }}>
        {/* Eser bilgisi */}
        <div className="flex flex-col gap-3">
          {work.source === 'rafta' ? (
            <>
              {work.cover_url ? <img src={work.cover_url} alt={work.title} className="aspect-[2/3] w-full rounded-xl object-cover shadow-xl shadow-black/40" referrerPolicy="no-referrer" />
                : <div className="font-display grid aspect-[2/3] w-full place-items-center rounded-xl bg-gradient-to-br from-accent/60 to-accent-2/50 p-3 text-center text-lg font-semibold text-white">{work.title}</div>}
              <button type="button" className="btn btn-primary py-2 text-sm" onClick={() => { onClose(); navigate(`/read/${work.external_id}`) }}>
                <BookOpenText size={15} />{t('writing.readOnRafta')}
              </button>
            </>
          ) : (
            <CoverUpload work={work} className="shadow-xl shadow-black/40" />
          )}
          <div>
            <h3 className="bidi font-semibold leading-snug">{work.title}</h3>
            {work.original_title && <div className="bidi text-xs text-muted">{work.original_title}</div>}
            <div className="mt-1 text-xs text-muted">{work.creators.join(', ')}</div>
            {work.publisher && <div className="mt-0.5 text-xs text-muted/80">{work.publisher}</div>}
            <div className="mt-2 flex flex-wrap gap-1.5 text-[11px] text-muted">
              <span className="rounded-md bg-panel-2 px-1.5 py-0.5">{t(`type.${work.type}`)}</span>
              {work.year && <span className="rounded-md bg-panel-2 px-1.5 py-0.5">{work.year}</span>}
              {work.original_language && <span className="rounded-md bg-panel-2 px-1.5 py-0.5">{languageName(work.original_language, i18n.language)}</span>}
              {work.page_count && <span className="rounded-md bg-panel-2 px-1.5 py-0.5">{t('entry.pages', { count: work.page_count })}</span>}
              {work.episode_count && <span className="rounded-md bg-panel-2 px-1.5 py-0.5">{t('entry.episodes', { count: work.episode_count })}</span>}
            </div>
            {isGame && (work.platforms?.length ?? 0) > 0 && (
              <div className="mt-2 flex flex-wrap gap-1" title={t('games.platforms')} data-testid="game-platforms">
                {sortPlatforms(work.platforms!).map((p) => <PlatformBadge key={p} code={p} />)}
              </div>
            )}
          </div>
          {work.description && <p className="bidi line-clamp-[8] text-xs leading-relaxed text-muted">{work.description}</p>}
          {link && (
            <button type="button" onClick={() => openExternal(link)}
              className="flex items-center gap-1.5 self-start text-xs text-accent hover:underline">
              <ExternalLink size={12} />{t('entry.openSource')}
            </button>
          )}
          <button type="button" onClick={() => setQuotesOpen(true)}
            className="flex items-center gap-2 rounded-xl border border-line px-3 py-2 text-left text-xs transition hover:border-accent/60">
            <Quote size={14} className="text-accent" />
            <span className="flex-1 font-medium">{t('quotes.open')}</span>
          </button>
          {!readOnly && entry && <WorkLoans work={work} />}
          {room && (
            <button type="button" onClick={goToRoom}
              className="flex items-center gap-2 rounded-xl border border-line px-3 py-2 text-left text-xs transition hover:border-accent-2/60">
              <Hash size={14} className="text-accent-2" />
              <span className="flex-1">
                <span className="block font-medium">{room.joined ? t('chat.openRoom') : t('chat.joinRoom')}</span>
                {room.members > 0 && <span className="text-muted">{t('chat.roomMembers', { count: room.members })}</span>}
              </span>
            </button>
          )}
        </div>

        {readOnly ? (
          <ReadOnlyEntry work={work} entry={entry} shelves={visibleShelves} onAddToMine={onAddToMine} />
        ) : (
          <form onSubmit={save} className="flex flex-col gap-5">
            <div>
              <label className="label">{t('entry.status')}</label>
              <div className="grid grid-cols-4 gap-2">
                {ENTRY_STATUSES.map((s) => (
                  <button key={s} type="button" onClick={() => changeStatus(s)}
                    className={`rounded-xl border px-2 py-2 text-xs font-medium transition ${status === s ? STATUS_PILL[s] : 'border-line bg-panel-2 text-muted hover:text-text'}`}>
                    {t(statusKey(work, s))}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="label">{t('entry.rating')}</label>
              <RatingInput value={rating} onChange={setRating} />
            </div>

            <div className="grid grid-cols-3 gap-3">
              {work.type !== 'movie' && (
                <div>
                  <label className="label">{work.type === 'book' ? t('entry.page') : isGame ? t('entry.hours') : t('entry.episode')}</label>
                  <div className="flex items-center gap-2">
                    <input className="input" type="number" min={0} value={progress} onChange={(e) => setProgress(e.target.value)} />
                    {total && <span className="shrink-0 text-xs text-muted">{t('entry.of', { total })}</span>}
                  </div>
                </div>
              )}
              <div>
                <label className="label">{t('entry.started')}</label>
                <input className="input" type="date" value={startedAt} max={finishedAt || undefined} onChange={(e) => setStartedAt(e.target.value)} />
              </div>
              {(status === 'completed' || status === 'dropped') && (
                <div>
                  <label className="label">{t('entry.finished')}</label>
                  <input className="input" type="date" value={finishedAt} min={startedAt || undefined} onChange={(e) => setFinishedAt(e.target.value)} />
                </div>
              )}
            </div>

            {isGame && (
              <div className="grid grid-cols-2 items-end gap-3">
                <div>
                  <label className="label">{t('entry.platform')}</label>
                  <select className="input" value={platform} onChange={(e) => setPlatform(e.target.value)} data-testid="entry-platform">
                    <option value="">{t('entry.platformNone')}</option>
                    {platformOptions.own.map((c) => <option key={c} value={c}>{platformLabel(c, t)}</option>)}
                    {platformOptions.own.length > 0 && <option disabled>──────</option>}
                    {platformOptions.rest.map((c) => <option key={c} value={c}>{platformLabel(c, t)}</option>)}
                  </select>
                </div>
                <label title={t('entry.fullCompletionHint')}
                  className={`flex h-[42px] cursor-pointer items-center gap-2 rounded-xl border px-3 text-sm transition ${fullCompletion ? 'border-amber-400/70 bg-amber-400/10 text-amber-200' : 'border-line text-muted hover:text-text'}`}>
                  <input type="checkbox" checked={fullCompletion} onChange={(e) => setFullCompletion(e.target.checked)} className="accent-amber-400" />
                  <Trophy size={15} className={fullCompletion ? 'text-amber-300' : ''} />{t('entry.fullCompletion')}
                </label>
              </div>
            )}

            {work.type === 'book' && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="label">{t('entry.readLanguage')}</label>
                  <select className="input" value={readLanguage} onChange={(e) => setReadLanguage(e.target.value)}>
                    <option value="">{t('entry.originalLanguage')}{work.original_language ? ` (${languageName(work.original_language, i18n.language)})` : ''}</option>
                    {langs.map(({ c, name }) => <option key={c} value={c}>{name}</option>)}
                  </select>
                </div>
                {readLanguage && readLanguage !== work.original_language && (
                  <div>
                    <label className="label">{t('entry.translator')}</label>
                    <input className="input" value={translator} maxLength={200} onChange={(e) => setTranslator(e.target.value)} />
                  </div>
                )}
              </div>
            )}

            <div>
              <label className="label flex justify-between"><span>{t('entry.review')}</span><span className="font-normal">{t('entry.spoilerHint')}</span></label>
              <textarea className="input bidi h-28 resize-y" maxLength={10000} value={review} onChange={(e) => setReview(e.target.value)} />
              <ReviewPointsHint text={review} status={status} rewarded={!!points?.rewarded_works.includes(work.id)} dailyFull={!!points && points.reviews_today >= points.daily_limit} />
              <div className="mt-2 flex items-center justify-between">
                <label className="flex cursor-pointer items-center gap-2 text-xs text-muted">
                  <input type="checkbox" checked={spoiler} onChange={(e) => setSpoiler(e.target.checked)} className="accent-[var(--color-accent)]" />
                  {t('entry.allSpoiler')}
                </label>
                <button type="button" onClick={() => setFavorite((f) => !f)}
                  className={`flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs transition ${favorite ? 'text-rose-400' : 'text-muted hover:text-text'}`}>
                  <Heart size={14} fill={favorite ? 'currentColor' : 'none'} />{t('entry.favorite')}
                </button>
              </div>
            </div>

            <div>
              <label className="label">{t('entry.shelves')}</label>
              <div className="flex flex-wrap gap-1.5">
                {myShelves.map((s) => {
                  const on = selectedShelves.has(s.id)
                  return (
                    <button key={s.id} type="button"
                      onClick={() => setSelectedShelves((cur) => { const n = new Set(cur); if (on) n.delete(s.id); else n.add(s.id); return n })}
                      className={`flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs transition ${on ? 'border-accent bg-accent/15 text-text' : 'border-line text-muted hover:text-text'}`}>
                      {!s.is_public && <Lock size={10} />}{s.name}
                    </button>
                  )
                })}
                {newShelf === null ? (
                  <button type="button" onClick={() => setNewShelf('')} className="flex items-center gap-1 rounded-full border border-dashed border-line px-2.5 py-1 text-xs text-muted hover:text-text">
                    <Plus size={12} />{t('library.newShelf')}
                  </button>
                ) : (
                  <input autoFocus className="input h-7 w-40 rounded-full px-3 py-0 text-xs" placeholder={t('library.shelfName')} value={newShelf} maxLength={80}
                    onChange={(e) => setNewShelf(e.target.value)} onBlur={addShelf}
                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addShelf() } if (e.key === 'Escape') { e.stopPropagation(); setNewShelf(null) } }} />
                )}
              </div>
            </div>

            {shareEligible && (
              <div className="rounded-xl border border-line bg-panel-2/50 p-3">
                <label className="flex cursor-pointer items-center gap-2 text-sm">
                  <input type="checkbox" checked={share} onChange={(e) => setShare(e.target.checked)} className="accent-[var(--color-accent)]" />
                  {t('entry.share')}
                </label>
                {share && (
                  <input className="input bidi mt-2" placeholder={t('entry.shareNote')} maxLength={5000} value={shareNote} onChange={(e) => setShareNote(e.target.value)} />
                )}
              </div>
            )}

            {error && <p className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p>}

            <div className="flex items-center gap-2">
              {entry && (
                <button type="button" onClick={remove} className="btn px-2 text-muted hover:text-red-300" title={t('entry.delete')}><Trash2 size={16} /></button>
              )}
              <span className="flex-1 text-right text-[11px] text-muted">{t('entry.saveHint')}</span>
              <button type="button" className="btn btn-ghost" onClick={onClose}>{t('common.cancel')}</button>
              <button className="btn btn-primary" disabled={busy}>
                {busy && <Loader2 size={16} className="animate-spin" />}{entry ? t('common.save') : t('entry.add')}
              </button>
            </div>
          </form>
        )}
      </div>
      <SimilarWorks workId={work.id} />
    </Modal>
  )
}

function ReadOnlyEntry({ work, entry, shelves, onAddToMine }: { work: Work; entry: LibraryEntry | null; shelves: Shelf[]; onAddToMine?: () => void }) {
  const { t, i18n } = useTranslation()
  if (!entry) return null
  const fmt = (d: string | null) => (d ? new Date(d).toLocaleDateString(i18n.language, { day: 'numeric', month: 'long', year: 'numeric' }) : null)
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <span className={`rounded-full border px-3 py-1 text-sm ${STATUS_PILL[entry.status]}`}>{t(statusKey(work, entry.status))}</span>
        {entry.rating != null && <span className="text-2xl font-semibold tabular-nums">{entry.rating}<span className="text-sm text-muted">/10</span></span>}
        {entry.is_favorite && <Heart size={18} className="text-rose-400" fill="currentColor" />}
        {entry.times_completed > 1 && <span className="text-xs text-muted">{t('entry.timesCompleted', { count: entry.times_completed })}</span>}
        {work.type === 'game' && entry.platform && <PlatformBadge code={entry.platform} className="text-xs" />}
        {work.type === 'game' && entry.full_completion && (
          <span className="flex items-center gap-1 rounded-full bg-amber-400/15 px-2.5 py-1 text-xs font-medium text-amber-200"><Trophy size={13} />{t('entry.fullCompletion')}</span>
        )}
        {work.type === 'game' && entry.progress ? <span className="text-sm text-muted">{t('entry.hoursCount', { count: entry.progress })}</span> : null}
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm text-muted">
        {fmt(entry.started_at) && <span>{t('entry.started')}: <b className="font-medium text-text">{fmt(entry.started_at)}</b></span>}
        {fmt(entry.finished_at) && <span>{t('entry.finished')}: <b className="font-medium text-text">{fmt(entry.finished_at)}</b></span>}
        {entry.read_language && (
          <span>{languageName(entry.read_language, i18n.language)}{entry.translator ? ` · ${t('entry.translator')}: ${entry.translator}` : ''}</span>
        )}
      </div>
      <div className="rounded-xl bg-panel-2/50 p-4">
        {entry.review ? <ReviewText text={entry.review} allSpoiler={entry.review_spoiler} /> : <p className="text-sm text-muted">{t('entry.noReview')}</p>}
      </div>
      {shelves.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {shelves.map((s) => <span key={s.id} className="rounded-full border border-line px-2.5 py-1 text-xs text-muted">{s.name}</span>)}
        </div>
      )}
      {onAddToMine && (
        <button onClick={onAddToMine} className="btn btn-primary self-start"><Plus size={16} />{t('entry.addToMine')}</button>
      )}
    </div>
  )
}

/** İnceleme yazarken puan durumu: "37/50 kelime", "kaydedince +100 puan" vb. */
function ReviewPointsHint({ text, status, rewarded, dailyFull }: { text: string; status: EntryStatus; rewarded: boolean; dailyFull: boolean }) {
  const { t } = useTranslation()
  const q = useMemo(() => reviewQuality(text), [text])
  if (rewarded) return <p className="mt-1.5 text-xs text-accent-2">🪙 {t('points.reviewDone')}</p>
  if (!text.trim()) return null
  const finished = status === 'completed' || status === 'dropped'
  let msg: string
  let tone = 'text-muted'
  if (q.reason === 'too_short') msg = t('points.reviewProgress', { words: q.words })
  else if (q.reason === 'repetitive') { msg = t('points.repetitive'); tone = 'text-amber-300' }
  else if (q.reason === 'gibberish') { msg = t('points.gibberish'); tone = 'text-amber-300' }
  else if (!finished) msg = t('points.needFinished')
  else if (dailyFull) { msg = t('points.dailyLimit'); tone = 'text-amber-300' }
  else { msg = t('points.reviewReady'); tone = 'text-amber-200' }
  return (
    <div className="mt-1.5 flex items-center gap-2">
      {q.reason === 'too_short' && (
        <div className="h-1 w-24 overflow-hidden rounded-full bg-line">
          <div className="h-full rounded-full bg-amber-400 transition-all" style={{ width: `${Math.min(100, (q.words / MIN_WORDS) * 100)}%` }} />
        </div>
      )}
      <span className={`text-xs ${tone}`}>🪙 {msg}</span>
    </div>
  )
}
