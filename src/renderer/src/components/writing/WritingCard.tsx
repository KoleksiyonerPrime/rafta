import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { BookOpen, Eye, EyeOff, Heart, MessageSquare } from 'lucide-react'
import WritingCover from './WritingCover'
import { readingMinutes, showMature, type Writing } from '../../lib/writing'

const fmt = (n: number, lang: string) => n.toLocaleString(lang, { notation: 'compact', maximumFractionDigits: 1 })

/** Keşfet / profil / yazı masası için eser kartı */
export default function WritingCard({ w, to, footer }: { w: Writing; to?: string; footer?: React.ReactNode }) {
  const { t, i18n } = useTranslation()
  const [reveal, setReveal] = useState(() => showMature())
  const hidden = w.mature && !reveal
  const href = to ?? `/read/${w.id}`
  return (
    <div className="card group flex gap-4 p-4 transition hover:-translate-y-0.5 hover:border-accent/30">
      <Link to={href} className="relative w-24 shrink-0">
        <WritingCover writing={w} size="sm" className={`transition duration-300 group-hover:shadow-[0_16px_30px_-12px_rgba(0,0,0,.8)] ${hidden ? 'blur-md' : ''}`} />
        {w.mature && <span className="absolute left-1 top-1 rounded-full bg-red-600 px-1.5 text-[10px] font-bold text-white">18+</span>}
      </Link>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="mb-0.5 flex flex-wrap items-center gap-1.5 text-[11px] uppercase tracking-wider text-muted">
          <span>{t(`writing.kinds.${w.kind}`)}</span>
          {w.genre && <><span>·</span><span>{t(`writing.genres.${w.genre}`)}</span></>}
          {w.kind === 'book' && <><span>·</span><span>{w.completed ? t('writing.completed') : t('writing.ongoing')}</span></>}
          {!w.published_at && <span className="rounded-full bg-accent-2/15 px-2 normal-case tracking-normal text-accent-2">{t('writing.draft')}</span>}
        </div>
        <Link to={href} className="font-display text-lg font-semibold leading-snug hover:text-accent">{w.title}</Link>
        <Link to={`/u/${w.author.username}`} className="text-sm text-muted hover:text-text">{w.author.display_name || w.author.username}</Link>
        {hidden ? (
          <button onClick={() => setReveal(true)} className="mt-2 flex w-fit items-center gap-1.5 text-xs text-muted hover:text-text">
            <EyeOff size={13} />{t('writing.matureHidden')} · <span className="text-accent">{t('writing.show')}</span>
          </button>
        ) : w.summary && (
          <p className="mt-1.5 line-clamp-2 text-sm leading-relaxed text-muted">{w.summary}</p>
        )}
        <div className="mt-auto flex flex-wrap items-center gap-3 pt-2 text-xs text-muted">
          <span className="flex items-center gap-1"><Heart size={13} className={w.liked ? 'fill-rose-400 text-rose-400' : ''} />{fmt(w.likes, i18n.language)}</span>
          <span className="flex items-center gap-1"><Eye size={13} />{fmt(w.reads, i18n.language)}</span>
          <span className="flex items-center gap-1"><MessageSquare size={13} />{fmt(w.comments, i18n.language)}</span>
          {w.kind === 'book' && <span className="flex items-center gap-1"><BookOpen size={13} />{t('writing.chapterCount', { count: w.chapters })}</span>}
          <span>{t('writing.minutes', { count: readingMinutes(w.words) })}</span>
          {footer}
        </div>
      </div>
    </div>
  )
}
