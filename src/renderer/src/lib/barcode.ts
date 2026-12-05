import { normalizeIsbn } from './isbn'

/**
 * Kitap arkasındaki barkoddan ISBN okuma.
 * Tarayıcının yerleşik BarcodeDetector'ı varsa onu (hızlı), yoksa ZXing'i (Windows'ta
 * Chromium'da yerleşik okuyucu yok) kullanır. ZXing ilk kullanımda yüklenir.
 */
export type Decoder = (source: HTMLVideoElement | HTMLCanvasElement | ImageBitmap) => Promise<string | null>

interface NativeDetector { detect(src: unknown): Promise<{ rawValue: string }[]> }
declare global {
  interface Window {
    BarcodeDetector?: { new (o: { formats: string[] }): NativeDetector; getSupportedFormats(): Promise<string[]> }
  }
}

const FORMATS = ['ean_13', 'ean_8', 'upc_a']

export async function createDecoder(): Promise<Decoder> {
  const BD = window.BarcodeDetector
  if (BD) {
    try {
      const supported = await BD.getSupportedFormats()
      if (supported.includes('ean_13')) {
        const det = new BD({ formats: FORMATS.filter((f) => supported.includes(f)) })
        return async (src) => (await det.detect(src))[0]?.rawValue ?? null
      }
    } catch { /* ZXing'e geç */ }
  }
  return zxingDecoder()
}

async function zxingDecoder(): Promise<Decoder> {
  const Z = await import('@zxing/library')
  const reader = new Z.MultiFormatReader()
  const hints = new Map()
  hints.set(Z.DecodeHintType.POSSIBLE_FORMATS, [Z.BarcodeFormat.EAN_13, Z.BarcodeFormat.EAN_8, Z.BarcodeFormat.UPC_A])
  hints.set(Z.DecodeHintType.TRY_HARDER, true)
  reader.setHints(hints)
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!

  return async (src) => {
    const w = src instanceof HTMLVideoElement ? src.videoWidth : src.width
    const h = src instanceof HTMLVideoElement ? src.videoHeight : src.height
    if (!w || !h) return null
    // Büyük fotoğrafları küçült: hem hızlı hem ZXing için yeterli
    const scale = Math.min(1, 1280 / Math.max(w, h))
    canvas.width = Math.round(w * scale)
    canvas.height = Math.round(h * scale)
    ctx.drawImage(src, 0, 0, canvas.width, canvas.height)
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height)
    const lum = new Uint8ClampedArray(canvas.width * canvas.height)
    for (let i = 0, j = 0; i < lum.length; i++, j += 4) lum[i] = (data[j] * 299 + data[j + 1] * 587 + data[j + 2] * 114) / 1000
    const bitmap = new Z.BinaryBitmap(new Z.HybridBinarizer(new Z.RGBLuminanceSource(lum, canvas.width, canvas.height)))
    try {
      return reader.decodeWithState(bitmap).getText()
    } catch {
      return null // bu karede barkod yok
    } finally {
      reader.reset()
    }
  }
}

/** Okunan kod bir kitap ISBN'i mi? (978/979 ile başlayan EAN-13) */
export const isbnFromBarcode = (code: string | null) => (code ? normalizeIsbn(code) : null)

/** Fotoğraf dosyasından oku */
export async function decodeImageFile(file: File, decode: Decoder): Promise<string | null> {
  const bmp = await createImageBitmap(file)
  try {
    const c = document.createElement('canvas')
    c.width = bmp.width
    c.height = bmp.height
    c.getContext('2d')!.drawImage(bmp, 0, 0)
    return await decode(c)
  } finally {
    bmp.close()
  }
}
