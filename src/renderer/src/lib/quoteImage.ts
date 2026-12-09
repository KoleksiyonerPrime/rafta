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

export type QuoteStyle = 'theme' | 'typewriter' | 'page' | 'minimal' | 'dark' | 'gradient' | 'hand'
export const QUOTE_STYLES: QuoteStyle[] = ['theme', 'typewriter', 'page', 'minimal', 'dark', 'gradient', 'hand']

interface Spec {
  /** Alıntı yazı tipi (px boyutuyla) */
  font: (size: number) => string
  lh: number
  maxSize: number
  minSize: number
  align: 'left' | 'center'
  text: string
  muted: string
  accent: string
  titleFont: string
  metaFont: string
  brandFont: string
  box: [number, number]
  mark: { char: string; font: string; color: string; x: number; y: number; align?: 'left' | 'center' } | null
  /** Arka plan (satır aralığı biliniyorsa çizgili kâğıt için) */
  bg: (ctx: CanvasRenderingContext2D, layout: { top: number; lh: number; lines: number }) => void
  /** Eser bilgisi düzeni: alt sol (çizgiyle) / ortada / kitap sayfası (üstte başlık, altta sayfa no) */
  info: 'bottom' | 'center' | 'book'
  /** Satırları kâğıt çizgisine oturt */
  snap?: boolean
}

const SANS = '"Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif'
const SERIF_DISPLAY = '"Fraunces Variable", Georgia, serif'
const SERIF_READ = '"Literata Variable", Georgia, serif'
const MONO = '"Courier New", Courier, "Liberation Mono", monospace'
const HAND = '"Segoe Print", "Ink Free", "Bradley Hand", "Comic Sans MS", cursive'

function noise(ctx: CanvasRenderingContext2D, alpha: number, n = 9000) {
  // Kâğıt dokusu: rastgele ince noktalar (aynı alıntı hep aynı görünsün diye sabit tohum)
  let seed = 7
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = `rgba(80,60,30,${alpha * rnd()})`
    ctx.fillRect(rnd() * W, rnd() * H, 1.6, 1.6)
  }
}

function vignette(ctx: CanvasRenderingContext2D, color: string, strength: number) {
  const g = ctx.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, H * 0.78)
  g.addColorStop(0, 'rgba(0,0,0,0)')
  g.addColorStop(1, color.replace('A', String(strength)))
  ctx.fillStyle = g
  ctx.fillRect(0, 0, W, H)
}

function specFor(style: QuoteStyle): Spec {
  switch (style) {
    case 'typewriter':
      return {
        font: (s) => `${s}px ${MONO}`, lh: 1.5, maxSize: 52, minSize: 24, align: 'left',
        text: '#2a2722', muted: '#6f675a', accent: '#b0372b',
        titleFont: `700 40px ${MONO}`, metaFont: `32px ${MONO}`, brandFont: `700 32px ${MONO}`,
        box: [260, H - 330], info: 'bottom',
        mark: null,
        bg: (ctx) => {
          ctx.fillStyle = '#f1ebdd'; ctx.fillRect(0, 0, W, H)
          noise(ctx, 0.22)
          vignette(ctx, 'rgba(90,70,40,A)', 0.18)
          // Daktilo kâğıdının üst kenarında kırmızı-siyah şerit izi
          ctx.fillStyle = '#b0372b'; ctx.fillRect(PAD, 150, 60, 8)
          ctx.fillStyle = '#2a2722'; ctx.fillRect(PAD + 70, 150, 60, 8)
        }
      }
    case 'page':
      return {
        font: (s) => `${s}px ${SERIF_READ}`, lh: 1.55, maxSize: 50, minSize: 24, align: 'center',
        text: '#2e2416', muted: '#7d6a4f', accent: '#8a5a2b',
        titleFont: `italic 34px ${SERIF_READ}`, metaFont: `30px ${SERIF_READ}`, brandFont: `600 28px ${SERIF_DISPLAY}`,
        box: [250, H - 300], info: 'book',
        mark: null,
        bg: (ctx) => {
          ctx.fillStyle = '#f4e8cf'; ctx.fillRect(0, 0, W, H)
          noise(ctx, 0.18)
          // Cilt tarafı gölgesi (sol kenar)
          const sp = ctx.createLinearGradient(0, 0, 140, 0)
          sp.addColorStop(0, 'rgba(80,55,25,0.35)'); sp.addColorStop(1, 'rgba(80,55,25,0)')
          ctx.fillStyle = sp; ctx.fillRect(0, 0, 140, H)
          vignette(ctx, 'rgba(110,80,40,A)', 0.28)
        }
      }
    case 'minimal':
      return {
        font: (s) => `500 ${s}px ${SANS}`, lh: 1.38, maxSize: 66, minSize: 26, align: 'left',
        text: '#111111', muted: '#7a7a7a', accent: '#111111',
        titleFont: `600 38px ${SANS}`, metaFont: `32px ${SANS}`, brandFont: `700 30px ${SANS}`,
        box: [220, H - 330], info: 'bottom',
        mark: null,
        bg: (ctx) => { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H) }
      }
    case 'dark':
      return {
        font: (s) => `italic ${s}px ${SERIF_DISPLAY}`, lh: 1.4, maxSize: 64, minSize: 26, align: 'center',
        text: '#f4efe6', muted: '#a39a8a', accent: '#d4af37',
        titleFont: `600 40px ${SERIF_DISPLAY}`, metaFont: `30px ${SANS}`, brandFont: `700 30px ${SANS}`,
        box: [330, H - 340], info: 'center',
        mark: { char: '“', font: `200px ${SERIF_DISPLAY}`, color: '#d4af37', x: W / 2, y: 110, align: 'center' },
        bg: (ctx) => {
          ctx.fillStyle = '#0c0c0e'; ctx.fillRect(0, 0, W, H)
          const g = ctx.createRadialGradient(W / 2, H * 0.45, 0, W / 2, H * 0.45, H * 0.7)
          g.addColorStop(0, 'rgba(212,175,55,0.10)'); g.addColorStop(1, 'rgba(0,0,0,0)')
          ctx.fillStyle = g; ctx.fillRect(0, 0, W, H)
        }
      }
    case 'gradient':
      return {
        font: (s) => `700 ${s}px ${SANS}`, lh: 1.32, maxSize: 70, minSize: 26, align: 'center',
        text: '#ffffff', muted: 'rgba(255,255,255,0.82)', accent: '#ffffff',
        titleFont: `700 40px ${SANS}`, metaFont: `32px ${SANS}`, brandFont: `800 32px ${SANS}`,
        box: [300, H - 340], info: 'center',
        mark: { char: '“', font: `800 180px ${SANS}`, color: 'rgba(255,255,255,0.35)', x: W / 2, y: 90, align: 'center' },
        bg: (ctx) => {
          const g = ctx.createLinearGradient(0, 0, W, H)
          g.addColorStop(0, '#ff6a5b'); g.addColorStop(0.5, '#d6449a'); g.addColorStop(1, '#5b3fd1')
          ctx.fillStyle = g; ctx.fillRect(0, 0, W, H)
          const r = ctx.createRadialGradient(W * 0.85, H * 0.15, 0, W * 0.85, H * 0.15, 600)
          r.addColorStop(0, 'rgba(255,214,120,0.45)'); r.addColorStop(1, 'rgba(255,214,120,0)')
          ctx.fillStyle = r; ctx.fillRect(0, 0, W, H)
        }
      }
    case 'hand':
      return {
        font: (s) => `${s}px ${HAND}`, lh: 1.6, maxSize: 54, minSize: 26, align: 'left',
        text: '#1f3a8a', muted: '#4b5f9e', accent: '#d64545',
        titleFont: `700 40px ${HAND}`, metaFont: `32px ${HAND}`, brandFont: `700 30px ${SANS}`,
        box: [230, H - 330], info: 'bottom', snap: true,
        mark: null,
        bg: (ctx, l) => {
          ctx.fillStyle = '#fdfbf3'; ctx.fillRect(0, 0, W, H)
          noise(ctx, 0.08, 4000)
          // Defter çizgileri: yazının satır aralığına göre
          ctx.fillStyle = 'rgba(70,120,200,0.28)'
          for (let y = l.top + l.lh * 0.28; y < H - 40; y += l.lh) ctx.fillRect(0, Math.round(y), W, 2)
          for (let y = l.top + l.lh * 0.28 - l.lh; y > 40; y -= l.lh) ctx.fillRect(0, Math.round(y), W, 2)
          // Kenar boşluğu çizgisi
          ctx.fillStyle = 'rgba(214,69,69,0.45)'; ctx.fillRect(PAD - 28, 0, 3, H)
        }
      }
    default:
      return themeSpec()
  }
}

function themeSpec(): Spec {
  const bg = cssVar('--color-bg', '#0b0d12')
  const panel = cssVar('--color-panel-2', '#191d26')
  const accent = cssVar('--color-accent', '#7c6cff')
  const accent2 = cssVar('--color-accent-2', '#22c3a6')
  return {
    font: (s) => `italic ${s}px Georgia, "Times New Roman", serif`, lh: 1.42, maxSize: 64, minSize: 26, align: 'left',
    text: cssVar('--color-text', '#e8eaf0'), muted: cssVar('--color-muted', '#8b93a7'), accent,
    titleFont: `600 44px ${SANS}`, metaFont: `36px ${SANS}`, brandFont: `700 34px ${SANS}`,
    box: [300, H - 330], info: 'bottom',
    mark: { char: '“', font: 'italic 300px Georgia, "Times New Roman", serif', color: accent + 'aa', x: PAD - 30, y: 40 },
    bg: (ctx) => {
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
    }
  }
}

export async function renderQuoteImage(q: QuoteImageInput, style: QuoteStyle = 'theme', scale = 1): Promise<Blob> {
  const canvas = await drawQuote(q, style, scale)
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('canvas'))), 'image/png'))
}

/** Önizleme için tuval (scale < 1 küçük çizer) */
export async function drawQuote(q: QuoteImageInput, style: QuoteStyle, scale = 1): Promise<HTMLCanvasElement> {
  const sp = specFor(style)
  // Yazı tipleri (uygulamayla gelen Fraunces/Literata) yüklenmeden çizilirse yedek yazı tipine düşer
  if (document.fonts) await Promise.all([sp.font(40), sp.titleFont, sp.metaFont].map((f) => document.fonts.load(f).catch(() => null)))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(W * scale)
  canvas.height = Math.round(H * scale)
  const ctx = canvas.getContext('2d')!
  ctx.scale(scale, scale)

  // Alıntı: kutuya sığana kadar yazı küçülür
  const [boxTop, boxBottom] = sp.box
  const maxW = W - PAD * 2
  let size = sp.maxSize
  let lines: string[] = []
  let lh = 0
  for (; size >= sp.minSize; size -= 2) {
    ctx.font = sp.font(size)
    lh = Math.round(size * sp.lh)
    lines = wrap(ctx, q.text.trim(), maxW)
    if (lines.length * lh <= boxBottom - boxTop) break
  }
  const maxLines = Math.floor((boxBottom - boxTop) / lh)
  if (lines.length > maxLines) {
    lines = lines.slice(0, maxLines)
    lines[maxLines - 1] = lines[maxLines - 1].replace(/\s*\S*$/, '') + ' …'
  }
  let top = boxTop + Math.max(0, (boxBottom - boxTop - lines.length * lh) / 2)
  if (sp.snap) top = boxTop + Math.round((top - boxTop) / lh) * lh

  sp.bg(ctx, { top, lh, lines: lines.length })

  if (sp.mark) {
    ctx.fillStyle = sp.mark.color
    ctx.font = sp.mark.font
    ctx.textBaseline = 'top'
    ctx.textAlign = sp.mark.align ?? 'left'
    ctx.fillText(sp.mark.char, sp.mark.x, sp.mark.y)
    ctx.textAlign = 'left'
  }

  ctx.font = sp.font(size)
  ctx.fillStyle = sp.text
  ctx.textBaseline = 'alphabetic'
  // Farsça/Arapça/İbranice alıntılar sağdan sola
  const rtl = /[\u0590-\u08FF]/.test(q.text)
  ctx.direction = rtl ? 'rtl' : 'ltr'
  const center = sp.align === 'center'
  ctx.textAlign = center ? 'center' : rtl ? 'right' : 'left'
  const x = center ? W / 2 : rtl ? W - PAD : PAD
  lines.forEach((l, i) => ctx.fillText(l, x, top + size + i * lh))
  ctx.direction = 'ltr'
  ctx.textAlign = 'left'

  const meta = [q.author, q.page && sp.info !== 'book' ? `${q.pageLabel ?? 's.'} ${q.page}` : null].filter(Boolean).join('  ·  ')
  if (sp.info === 'bottom') {
    const infoY = H - 300
    ctx.fillStyle = sp.accent
    ctx.fillRect(PAD, infoY, 90, 6)
    ctx.fillStyle = sp.text
    ctx.font = sp.titleFont
    ctx.fillText(wrap(ctx, q.title, maxW)[0] ?? q.title, PAD, infoY + 70)
    if (meta) {
      ctx.fillStyle = sp.muted
      ctx.font = sp.metaFont
      ctx.fillText(wrap(ctx, meta, maxW)[0] ?? meta, PAD, infoY + 125)
    }
  } else if (sp.info === 'center') {
    ctx.textAlign = 'center'
    const infoY = H - 270
    ctx.fillStyle = sp.accent
    ctx.fillRect(W / 2 - 40, infoY, 80, 4)
    ctx.fillStyle = sp.text
    ctx.font = sp.titleFont
    ctx.fillText(wrap(ctx, q.title, maxW)[0] ?? q.title, W / 2, infoY + 66)
    if (meta) {
      ctx.fillStyle = sp.muted
      ctx.font = sp.metaFont
      ctx.fillText(wrap(ctx, meta, maxW)[0] ?? meta, W / 2, infoY + 116)
    }
    ctx.textAlign = 'left'
  } else {
    // Kitap sayfası: üstte eser adı (italik, ortada), altta sayfa numarası
    ctx.textAlign = 'center'
    ctx.fillStyle = sp.muted
    ctx.font = sp.titleFont
    const head = [q.title, q.author].filter(Boolean).join(' · ')
    ctx.fillText(wrap(ctx, head, maxW)[0] ?? head, W / 2, 150)
    ctx.fillStyle = sp.accent
    ctx.fillRect(W / 2 - 30, 180, 60, 2)
    ctx.fillStyle = sp.muted
    ctx.font = sp.metaFont
    ctx.fillText(q.page ? `— ${q.page} —` : '❦', W / 2, H - 190)
    ctx.textAlign = 'left'
  }

  // Alt bilgi: Rafta + kullanıcı adı
  ctx.font = sp.brandFont
  ctx.fillStyle = sp.accent
  ctx.fillText('Rafta', PAD, H - 70)
  if (q.username) {
    ctx.font = sp.metaFont.replace(/\d+px/, '30px')
    ctx.fillStyle = sp.muted
    const u = `@${q.username}`
    ctx.fillText(u, W - PAD - ctx.measureText(u).width, H - 70)
  }
  return canvas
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
