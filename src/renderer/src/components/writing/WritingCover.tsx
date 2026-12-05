import type { Writing } from '../../lib/writing'

const PALETTES = [
  ['#3b1f2b', '#a23b52', '#f4c095'], ['#13293d', '#2a6f97', '#e8d8a0'], ['#1f2d1b', '#55803f', '#f0e2b6'],
  ['#2b1d3a', '#7a4fa3', '#f2c6de'], ['#3a2412', '#b5651d', '#fbe3b6'], ['#102a2a', '#1f7a6d', '#f6e7c1'],
  ['#2e1a12', '#8c2f1c', '#f2b880'], ['#1b1b2f', '#4b3f72', '#ffcf99']
]

function hash(s: string) {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) }
  return h >>> 0
}

/** Kapağı olmayan esere başlıktan üretilen, her seferinde aynı tipografik kapak */
export default function WritingCover({ writing, className = '', size = 'md' }: {
  writing: Pick<Writing, 'id' | 'title' | 'cover_url' | 'author'>
  className?: string
  size?: 'sm' | 'md' | 'lg'
}) {
  if (writing.cover_url) {
    return <img src={writing.cover_url} alt={writing.title} className={`aspect-[2/3] w-full rounded-lg object-cover shadow-[0_10px_24px_-12px_rgba(0,0,0,.7)] ${className}`} referrerPolicy="no-referrer" />
  }
  const h = hash(writing.id)
  const [dark, mid, light] = PALETTES[h % PALETTES.length]
  const pattern = h % 3
  const titleSize = size === 'sm' ? 'text-[11px]' : size === 'lg' ? 'text-2xl' : 'text-[15px]'
  return (
    <div className={`relative aspect-[2/3] w-full overflow-hidden rounded-lg shadow-[0_10px_24px_-12px_rgba(0,0,0,.7)] ${className}`}
      style={{ background: `linear-gradient(160deg, ${mid}, ${dark} 70%)` }}>
      {/* süsleme */}
      {pattern === 0 && <div className="absolute -right-1/4 -top-1/4 aspect-square w-[90%] rounded-full opacity-25" style={{ background: light }} />}
      {pattern === 1 && <div className="absolute inset-x-0 top-[58%] h-[3%] opacity-60" style={{ background: light }} />}
      {pattern === 2 && <div className="absolute inset-[7%] rounded-md border opacity-50" style={{ borderColor: light }} />}
      <div className="absolute inset-y-0 left-0 w-[6%] bg-black/25" />
      <div className="relative flex h-full flex-col justify-between p-[10%] pl-[14%]">
        <div className={`font-display font-semibold leading-[1.1] ${titleSize}`} style={{ color: light, display: '-webkit-box', WebkitLineClamp: 5, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
          {writing.title}
        </div>
        {size !== 'sm' && (
          <div className="truncate text-[10px] uppercase tracking-[0.18em]" style={{ color: light, opacity: 0.85 }}>
            {writing.author.display_name || writing.author.username}
          </div>
        )}
      </div>
    </div>
  )
}
