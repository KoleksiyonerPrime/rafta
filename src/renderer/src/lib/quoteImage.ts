/**
 * Alıntıyı paylaşılabilir bir görsele çevirir (1080×1350, Instagram dikey).
 * Renkler o anki temadan alınır. Kapak resmi çizilmez: başka sitelerden gelen
 * resimler tuvali "kirletir" ve dışa aktarılamaz.
 */
export interface QuoteImageInput {
  text: string
  title: string
  author?: string | null
  page?: number | null
  pageLabel?: string
  username?: string
}

const W = 1080
const H = 1350
const PAD = 110

export function cssVar(name: string, fallback: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback
}

/** Metni verilen genişliğe sığacak satırlara böler (uzun kelimeler de bölünür) */
function wrap(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  const lines: string[] = []
  for (const para of text.split(/\n+/)) {
    let line = ''
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const tryLine = line ? `${line} ${word}` : word
      if (ctx.measureText(tryLine).width <= width) { line = tryLine; continue }
      if (line) lines.push(line)
      // Tek başına sığmayan kelime
      let w = word
      while (ctx.measureText(w).width > width) {
        let cut = w.length - 1
        while (cut > 1 && ctx.measureText(w.slice(0, cut)).width > width) cut--
        lines.push(w.slice(0, cut))
        w = w.slice(cut)
      }
      line = w
    }
    if (line) lines.push(line)
  }
  return lines
}

export async function renderQuoteImage(q: QuoteImageInput): Promise<Blob> {
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')!
  const bg = cssVar('--color-bg', '#0b0d12')
  const panel = cssVar('--color-panel-2', '#191d26')
  const text = cssVar('--color-text', '#e8eaf0')
  const muted = cssVar('--color-muted', '#8b93a7')
  const accent = cssVar('--color-accent', '#7c6cff')
  const accent2 = cssVar('--color-accent-2', '#22c3a6')

  // Arka plan: temanın renkleriyle yumuşak geçiş + iki ışık lekesi
  const g = ctx.createLinearGradient(0, 0, W, H)
  g.addColorStop(0, panel)
  g.addColorStop(1, bg)
  ctx.fillStyle = g
  ctx.fillRect(0, 0, W, H)
  for (const [x, y, r, c] of [[W * 0.15, H * 0.1, 520, accent], [W * 0.95, H * 0.95, 560, accent2]] as const) {
    const rg = ctx.createRadialGradient(x, y, 0, x, y, r)
    rg.addColorStop(0, c + '55')
    rg.addColorStop(1, c + '00')
    ctx.fillStyle = rg
    ctx.fillRect(0, 0, W, H)
  }

  // Büyük tırnak işareti
  ctx.fillStyle = accent + 'aa'
  ctx.font = 'italic 300px Georgia, "Times New Roman", serif'
  ctx.textBaseline = 'top'
  ctx.fillText('“', PAD - 30, 40)

  // Alıntı: kutuya sığana kadar yazı küçülür
  const boxTop = 300
  const boxBottom = H - 330
  const maxW = W - PAD * 2
  let size = 64
  let lines: string[] = []
  let lh = 0
  for (; size >= 26; size -= 2) {
    ctx.font = `italic ${size}px Georgia, "Times New Roman", serif`
    lh = Math.round(size * 1.42)
    lines = wrap(ctx, q.text.trim(), maxW)
    if (lines.length * lh <= boxBottom - boxTop) break
  }
  const maxLines = Math.floor((boxBottom - boxTop) / lh)
  if (lines.length > maxLines) {
    lines = lines.slice(0, maxLines)
    lines[maxLines - 1] = lines[maxLines - 1].replace(/\s*\S*$/, '') + ' …'
  }
  ctx.fillStyle = text
  ctx.textBaseline = 'alphabetic'
  // Farsça/Arapça/İbranice alıntılar sağdan sola
  const rtl = /[\u0590-\u08FF]/.test(q.text)
  ctx.direction = rtl ? 'rtl' : 'ltr'
  ctx.textAlign = rtl ? 'right' : 'left'
  const startY = boxTop + Math.max(0, (boxBottom - boxTop - lines.length * lh) / 2) + size
  lines.forEach((l, i) => ctx.fillText(l, rtl ? W - PAD : PAD, startY + i * lh))
  ctx.direction = 'ltr'
  ctx.textAlign = 'left'

  // Çizgi + eser bilgisi
  const infoY = H - 300
  ctx.fillStyle = accent
  ctx.fillRect(PAD, infoY, 90, 6)
  ctx.fillStyle = text
  ctx.font = '600 44px "Segoe UI", system-ui, sans-serif'
  const title = wrap(ctx, q.title, maxW)[0] ?? q.title
  ctx.fillText(title, PAD, infoY + 70)
  const meta = [q.author, q.page ? `${q.pageLabel ?? 's.'} ${q.page}` : null].filter(Boolean).join('  ·  ')
  if (meta) {
    ctx.fillStyle = muted
    ctx.font = '36px "Segoe UI", system-ui, sans-serif'
    ctx.fillText(wrap(ctx, meta, maxW)[0] ?? meta, PAD, infoY + 125)
  }

  // Alt bilgi: Rafta + kullanıcı adı
  ctx.font = '700 34px "Segoe UI", system-ui, sans-serif'
  ctx.fillStyle = accent
  ctx.fillText('Rafta', PAD, H - 70)
  if (q.username) {
    ctx.font = '32px "Segoe UI", system-ui, sans-serif'
    ctx.fillStyle = muted
    const u = `@${q.username}`
    ctx.fillText(u, W - PAD - ctx.measureText(u).width, H - 70)
  }

  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('canvas'))), 'image/png'))
}

/** PNG'yi indir (Electron kaydetme penceresi açar) */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/** PNG'yi panoya kopyala (Instagram, WhatsApp vb. yapıştırmak için) */
export async function copyImage(blob: Blob): Promise<void> {
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
}

export const safeFilename = (s: string) => s.replace(/[\\/:*?"<>|]+/g, '').replace(/\s+/g, '-').slice(0, 60) || 'alinti'
