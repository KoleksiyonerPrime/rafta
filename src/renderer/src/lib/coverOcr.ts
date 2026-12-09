// Kapak fotoğrafındaki yazıyı cihazda oku (tesseract.js). Fotoğraf hiçbir yere gönderilmez;
// yalnızca dil modeli ilk kullanımda indirilir ve tarayıcı önbelleğinde (IndexedDB) saklanır.
import type Tesseract from 'tesseract.js'
// Çalışan betik ve WASM çekirdeği uygulamayla birlikte gelir (uzak betik yüklenmez)
import workerUrl from 'tesseract.js/dist/worker.min.js?url'
import coreUrl from 'tesseract.js-core/tesseract-core-simd-lstm.wasm.js?url'

export interface OcrLine {
  text: string
  /** Yazının yüksekliği (piksel): kapakta büyük yazı genelde başlıktır */
  size: number
  /** Yukarıdan sırası için */
  top: number
  confidence: number
}

export type OcrPhase = 'model' | 'reading'

const abs = (u: string) => new URL(u, location.href).href

let workerP: Promise<Tesseract.Worker> | null = null
let onProgress: ((phase: OcrPhase, pct: number) => void) | null = null

function getWorker(): Promise<Tesseract.Worker> {
  workerP ??= (async () => {
    const { createWorker, OEM } = await import('tesseract.js')
    return createWorker(['tur', 'eng'], OEM.LSTM_ONLY, {
      workerPath: abs(workerUrl),
      corePath: abs(coreUrl),
      workerBlobURL: false,
      logger: (m) => {
        const phase: OcrPhase | null = m.status === 'recognizing text' ? 'reading'
          : /loading|initializ/.test(m.status) ? 'model' : null
        if (phase) onProgress?.(phase, Math.round((m.progress || 0) * 100))
      }
    })
  })()
  workerP.catch(() => { workerP = null })
  return workerP
}

/** Belleği bırak (pencere kapanınca). Model önbellekte kalır. */
export async function releaseOcr(): Promise<void> {
  const p = workerP
  workerP = null
  onProgress = null
  try { await (await p)?.terminate() } catch { /* yok say */ }
}

/** Görseli makul boyuta indirip tuvale çiz (büyük telefon fotoğrafları yavaş okunur) */
async function toCanvas(src: Blob | HTMLVideoElement): Promise<HTMLCanvasElement> {
  let img: CanvasImageSource, w: number, h: number
  if (src instanceof Blob) {
    const bmp = await createImageBitmap(src)
    img = bmp; w = bmp.width; h = bmp.height
  } else {
    img = src; w = src.videoWidth; h = src.videoHeight
  }
  const k = Math.min(1, 1600 / Math.max(w, h))
  const c = document.createElement('canvas')
  c.width = Math.round(w * k); c.height = Math.round(h * k)
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
  return c
}

export async function snapshot(src: Blob | HTMLVideoElement): Promise<HTMLCanvasElement> {
  return toCanvas(src)
}

/** Satırları temizle: harf içermeyen, çok kısa ya da güvensiz olanları at */
function clean(s: string): string {
  return s.replace(/[|_~^*=<>{}[\]\\]+/g, ' ').replace(/\s+/g, ' ').trim()
}

export async function readCover(canvas: HTMLCanvasElement, progress: (phase: OcrPhase, pct: number) => void): Promise<OcrLine[]> {
  onProgress = progress
  progress('model', 0)
  const w = await getWorker()
  progress('reading', 0)
  const { data } = await w.recognize(canvas, {}, { blocks: true, text: true })
  const lines: OcrLine[] = []
  for (const b of data.blocks ?? []) for (const p of b.paragraphs) for (const l of p.lines) {
    const text = clean(l.text)
    const letters = (text.match(/\p{L}/gu) ?? []).length
    if (letters < 2 || l.confidence < 45) continue
    lines.push({ text, size: l.bbox.y1 - l.bbox.y0, top: l.bbox.y0, confidence: l.confidence })
  }
  return lines
}

/** Arama için önerilen satırlar: en büyük yazılar (başlık + yazar), kapaktaki sırasıyla */
export function suggestQuery(lines: OcrLine[], take = 2): OcrLine[] {
  const big = [...lines].sort((a, b) => b.size * b.confidence - a.size * a.confidence).slice(0, take)
  return big.sort((a, b) => a.top - b.top)
}
