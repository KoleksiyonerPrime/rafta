import { cssVar } from './quoteImage'

/** Yıllık özetin paylaşılabilir görseli (1080×1350). Metinler çağıran taraftan çevrilmiş gelir. */
export interface YearImageInput {
  year: number
  name: string
  username: string
  stats: { value: string; label: string }[] // en fazla 6 kutu
  persona: string
  personaLabel: string
  lines: string[] // "En çok: Sabahattin Ali (4)", "En yoğun ay: Mart" ...
  months: number[]
  monthInitials: string[]
}

const W = 1080
const H = 1350
const PAD = 90

export async function renderYearImage(d: YearImageInput): Promise<Blob> {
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
  const sans = '"Segoe UI", system-ui, sans-serif'

  const g = ctx.createLinearGradient(0, 0, W, H)
  g.addColorStop(0, panel)
  g.addColorStop(1, bg)
  ctx.fillStyle = g
  ctx.fillRect(0, 0, W, H)
  for (const [x, y, r, c] of [[W * 0.9, H * 0.05, 600, accent], [W * 0.05, H * 0.9, 600, accent2]] as const) {
    const rg = ctx.createRadialGradient(x, y, 0, x, y, r)
    rg.addColorStop(0, c + '66')
    rg.addColorStop(1, c + '00')
    ctx.fillStyle = rg
    ctx.fillRect(0, 0, W, H)
  }

  // Başlık
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = accent
  ctx.font = `800 150px ${sans}`
  ctx.fillText(String(d.year), PAD, 230)
  ctx.fillStyle = text
  ctx.font = `600 46px ${sans}`
  ctx.fillText(d.name, PAD, 300)
  ctx.fillStyle = muted
  ctx.font = `34px ${sans}`
  ctx.fillText(`@${d.username}`, PAD, 350)

  // Kişilik rozeti
  ctx.font = `600 38px ${sans}`
  const label = `${d.persona}  ${d.personaLabel}`
  const bw = ctx.measureText(label).width + 60
  ctx.fillStyle = accent + '33'
  roundRect(ctx, PAD, 395, bw, 70, 35)
  ctx.fill()
  ctx.fillStyle = text
  ctx.fillText(label, PAD + 30, 443)

  // İstatistik kutuları (3 sütun)
  const cols = 3
  const gap = 24
  const bwBox = (W - PAD * 2 - gap * (cols - 1)) / cols
  const bh = 165
  d.stats.slice(0, 6).forEach((s, i) => {
    const x = PAD + (i % cols) * (bwBox + gap)
    const y = 495 + Math.floor(i / cols) * (bh + gap)
    ctx.fillStyle = panel + 'cc'
    roundRect(ctx, x, y, bwBox, bh, 28)
    ctx.fill()
    ctx.fillStyle = text
    ctx.font = `700 64px ${sans}`
    ctx.fillText(s.value, x + 30, y + 88, bwBox - 60)
    ctx.fillStyle = muted
    ctx.font = `30px ${sans}`
    ctx.fillText(s.label, x + 30, y + 134, bwBox - 60)
  })

  // Satırlar
  let y = 495 + 2 * (bh + gap) + 50
  ctx.font = `34px ${sans}`
  for (const line of d.lines.slice(0, 3)) {
    ctx.fillStyle = text
    ctx.fillText(line, PAD, y, W - PAD * 2)
    y += 50
  }

  // Aylara göre çubuklar
  const chartTop = 1065
  const chartH = 115
  const max = Math.max(1, ...d.months)
  const cw = (W - PAD * 2) / 12
  d.months.forEach((n, i) => {
    const h = Math.max(8, (n / max) * chartH)
    ctx.fillStyle = n === max && n > 0 ? accent : accent + '66'
    roundRect(ctx, PAD + i * cw + 8, chartTop + chartH - h, cw - 16, h, 8)
    ctx.fill()
    ctx.fillStyle = muted
    ctx.font = `24px ${sans}`
    const m = d.monthInitials[i] ?? ''
    ctx.fillText(m, PAD + i * cw + cw / 2 - ctx.measureText(m).width / 2, chartTop + chartH + 34)
  })

  ctx.fillStyle = accent
  ctx.font = `700 34px ${sans}`
  ctx.fillText('Rafta', PAD, H - 50)
  ctx.fillStyle = muted
  ctx.font = `30px ${sans}`
  const u = `@${d.username}`
  ctx.fillText(u, W - PAD - ctx.measureText(u).width, H - 50)

  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('canvas'))), 'image/png'))
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  r = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}
