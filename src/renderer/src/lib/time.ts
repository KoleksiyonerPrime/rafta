const rtfCache = new Map<string, Intl.RelativeTimeFormat>()
const rtf = (lang: string) => {
  let f = rtfCache.get(lang)
  if (!f) { f = new Intl.RelativeTimeFormat(lang, { numeric: 'auto', style: 'short' }); rtfCache.set(lang, f) }
  return f
}

/** "şimdi", "5 dk. önce", "3 sa. önce", "dün", sonra tarih */
export function timeAgo(iso: string, lang: string): string {
  const d = new Date(iso)
  const s = (Date.now() - d.getTime()) / 1000
  if (s < 45) return lang === 'tr' ? 'şimdi' : 'now'
  if (s < 3600) return rtf(lang).format(-Math.round(s / 60), 'minute')
  if (s < 86400) return rtf(lang).format(-Math.round(s / 3600), 'hour')
  if (s < 7 * 86400) return rtf(lang).format(-Math.round(s / 86400), 'day')
  const sameYear = d.getFullYear() === new Date().getFullYear()
  return d.toLocaleDateString(lang, { day: 'numeric', month: 'short', year: sameYear ? undefined : 'numeric' })
}

/** Anket bitişi: "2 gün içinde" */
export function timeLeft(iso: string, lang: string): string {
  const s = (new Date(iso).getTime() - Date.now()) / 1000
  if (s < 3600) return rtf(lang).format(Math.max(1, Math.round(s / 60)), 'minute')
  if (s < 86400) return rtf(lang).format(Math.round(s / 3600), 'hour')
  return rtf(lang).format(Math.round(s / 86400), 'day')
}

export function fullDate(iso: string, lang: string): string {
  return new Date(iso).toLocaleString(lang, { dateStyle: 'long', timeStyle: 'short' })
}
