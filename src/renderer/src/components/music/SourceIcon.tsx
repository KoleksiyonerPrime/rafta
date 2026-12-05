/** Kaynak simgesi: YouTube oynat düğmesi ya da Spotify dalgaları (marka logosu değil, sade işaret) */
export function SourceIcon({ source, size = 14 }: { source: 'yt' | 'sp'; size?: number }) {
  if (source === 'yt') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" aria-label="YouTube" className="shrink-0">
        <rect x="2" y="5" width="20" height="14" rx="4" fill="#ff3b30" />
        <path d="M10 9.2v5.6l4.8-2.8z" fill="#fff" />
      </svg>
    )
  }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-label="Spotify" className="shrink-0">
      <circle cx="12" cy="12" r="10" fill="#1db954" />
      <path d="M7 9.5c3.5-1 7-.7 10 1M7.6 12.6c2.9-.8 5.8-.5 8.3.9M8.3 15.5c2.3-.6 4.5-.4 6.5.7" stroke="#0b1a10" strokeWidth="1.6" fill="none" strokeLinecap="round" />
    </svg>
  )
}
