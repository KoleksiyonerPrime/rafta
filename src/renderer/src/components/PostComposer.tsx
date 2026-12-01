import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { BarChart3, BookPlus, Loader2, Plus, Quote, X } from 'lucide-react'
import Avatar from './Avatar'
import WorkCover from './WorkCover'
import WorkPicker from './WorkPicker'
import MentionInput, { type MentionInputHandle } from './MentionInput'
import { useAuth } from '../lib/auth'
import { errorKey } from '../lib/api'
import { createPost, type FeedPost } from '../lib/feed'
import type { Work } from '../lib/types'

type Extra = 'none' | 'quote' | 'poll'

export default function PostComposer({ quoting, onPosted, autoFocus = false, compact = false }: {
  /** alıntılanan paylaşım (alıntılayarak yeniden paylaş) */
  quoting?: FeedPost
  onPosted?: () => void
  autoFocus?: boolean
  compact?: boolean
}) {
  const { t } = useTranslation()
  const { profile } = useAuth()
  const [body, setBody] = useState('')
  const [work, setWork] = useState<Work | null>(null)
  const [extra, setExtra] = useState<Extra>('none')
  const [quoteText, setQuoteText] = useState('')
  const [quotePage, setQuotePage] = useState('')
  const [options, setOptions] = useState(['', ''])
  const [hours, setHours] = useState(24)
  const [picking, setPicking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [focused, setFocused] = useState(autoFocus || !!quoting)
  const input = useRef<MentionInputHandle>(null)

  const filledOptions = options.map((o) => o.trim()).filter(Boolean)
  const valid =
    (extra === 'quote' ? quoteText.trim() !== '' && !!work : true) &&
    (extra === 'poll' ? filledOptions.length >= 2 && body.trim() !== '' : true) &&
    (body.trim() !== '' || !!work || !!quoting || (extra === 'quote' && quoteText.trim() !== ''))

  function reset() {
    setBody(''); setWork(null); setExtra('none'); setQuoteText(''); setQuotePage(''); setOptions(['', '']); setHours(24)
  }

  async function submit() {
    if (!valid || busy) return
    setBusy(true); setError(null)
    try {
      const page = parseInt(quotePage, 10)
      await createPost({
        body: body.trim() || undefined,
        work_id: work?.id,
        repost_of: quoting?.id,
        quote_text: extra === 'quote' ? quoteText.trim() : undefined,
        quote_page: extra === 'quote' && page > 0 ? page : undefined,
        poll_options: extra === 'poll' ? filledOptions : undefined,
        poll_hours: extra === 'poll' ? hours : undefined
      })
      reset()
      onPosted?.()
    } catch (e) {
      setError(t(errorKey(e)))
    } finally {
      setBusy(false)
    }
  }

  function toggle(x: Extra) {
    setExtra((cur) => (cur === x ? 'none' : x))
    if (x === 'quote' && !work) setPicking(true)
    setFocused(true)
  }

  return (
    <div className={compact ? '' : 'card'}>
      <div className="flex gap-3">
        {!compact && <Avatar profile={profile} size="md" />}
        <div className="min-w-0 flex-1" onFocus={() => setFocused(true)}>
          <MentionInput
            ref={input}
            value={body}
            onChange={setBody}
            onSubmit={submit}
            autoFocus={autoFocus}
            rows={focused ? 3 : 1}
            placeholder={quoting ? t('composer.quotePlaceholder') : t('composer.placeholder')}
            className="py-2.5 text-[15px] leading-relaxed"
          />

          {extra === 'quote' && (
            <div className="mt-2 rounded-xl border border-line bg-panel-2/50 p-3">
              <textarea
                className="bidi w-full resize-none bg-transparent font-serif text-[15px] italic leading-relaxed outline-none placeholder:text-muted/70"
                rows={3}
                maxLength={2000}
                placeholder={t('composer.quoteText')}
                value={quoteText}
                onChange={(e) => setQuoteText(e.target.value)}
              />
              <div className="mt-1 flex items-center gap-2 text-xs text-muted">
                {t('composer.page')}
                <input className="input w-20 py-1" type="number" min={1} value={quotePage} onChange={(e) => setQuotePage(e.target.value)} />
                {!work && <span className="text-amber-300">{t('composer.quoteNeedsWork')}</span>}
              </div>
            </div>
          )}

          {extra === 'poll' && (
            <div className="mt-2 flex flex-col gap-2 rounded-xl border border-line bg-panel-2/50 p-3">
              {options.map((o, i) => (
                <div key={i} className="flex items-center gap-2">
                  <input className="input bidi py-2" maxLength={100} placeholder={t('composer.option', { n: i + 1 })} value={o}
                    onChange={(e) => setOptions((cur) => cur.map((x, j) => (j === i ? e.target.value : x)))} />
                  {options.length > 2 && (
                    <button type="button" onClick={() => setOptions((cur) => cur.filter((_, j) => j !== i))} className="p-1 text-muted hover:text-text"><X size={14} /></button>
                  )}
                </div>
              ))}
              <div className="flex items-center justify-between">
                {options.length < 4 ? (
                  <button type="button" onClick={() => setOptions((cur) => [...cur, ''])} className="flex items-center gap-1 text-xs text-accent hover:underline">
                    <Plus size={12} />{t('composer.addOption')}
                  </button>
                ) : <span />}
                <label className="flex items-center gap-2 text-xs text-muted">
                  {t('composer.duration')}
                  <select className="input w-auto py-1 text-xs" value={hours} onChange={(e) => setHours(Number(e.target.value))}>
                    {[24, 72, 168].map((h) => <option key={h} value={h}>{t(`composer.hours.${h}`)}</option>)}
                  </select>
                </label>
              </div>
            </div>
          )}

          {work && (
            <div className="mt-2 flex items-center gap-3 rounded-xl border border-line bg-panel-2/50 p-2 pr-3">
              <div className="w-9 shrink-0"><WorkCover work={work} small /></div>
              <div className="min-w-0 flex-1">
                <div className="bidi truncate text-sm font-medium">{work.title}</div>
                <div className="truncate text-xs text-muted">{t(`type.${work.type}`)}{work.creators[0] ? ` · ${work.creators[0]}` : ''}</div>
              </div>
              <button type="button" title={t('composer.removeWork')} onClick={() => setWork(null)} className="p-1 text-muted hover:text-text"><X size={14} /></button>
            </div>
          )}

          {quoting && (
            <div className="mt-2 rounded-xl border border-line p-3 text-sm">
              <div className="mb-1 flex items-center gap-2 text-xs text-muted">
                <Avatar profile={quoting.author} size="sm" className="!h-5 !w-5 !text-[9px]" />
                <span className="font-medium text-text">{quoting.author.display_name}</span> @{quoting.author.username}
              </div>
              <p className="bidi line-clamp-3 text-muted">{quoting.body ?? quoting.quote_text ?? quoting.work?.title}</p>
            </div>
          )}

          {error && <p className="mt-2 rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p>}

          {(focused || body) && (
            <div className="mt-3 flex items-center gap-1 border-t border-line pt-3">
              <ToolButton icon={BookPlus} label={t('composer.addWork')} active={!!work} onClick={() => setPicking(true)} />
              {!quoting && <ToolButton icon={Quote} label={t('composer.quote')} active={extra === 'quote'} onClick={() => toggle('quote')} />}
              {!quoting && <ToolButton icon={BarChart3} label={t('composer.poll')} active={extra === 'poll'} onClick={() => toggle('poll')} />}
              <span className="ml-auto mr-2 text-[11px] text-muted">Ctrl+Enter</span>
              <button className="btn btn-primary px-5 py-2" disabled={!valid || busy} onClick={submit}>
                {busy && <Loader2 size={14} className="animate-spin" />}{t('composer.post')}
              </button>
            </div>
          )}
        </div>
      </div>

      {picking && (
        <WorkPicker
          onClose={() => { setPicking(false); input.current?.focus() }}
          onPick={(w) => { setWork(w); setPicking(false); input.current?.focus() }}
        />
      )}
    </div>
  )
}

function ToolButton({ icon: Icon, label, active, onClick }: { icon: typeof Quote; label: string; active: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} title={label}
      className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs transition ${active ? 'bg-accent/15 text-accent' : 'text-muted hover:bg-panel-2 hover:text-text'}`}>
      <Icon size={15} /><span className="hidden lg:inline">{label}</span>
    </button>
  )
}
