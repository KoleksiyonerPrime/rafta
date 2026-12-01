/**
 * İnceleme kalitesi: supabase/migrations/0007_customization.sql içindeki review_quality() ile aynı kurallar.
 * Bu sadece yazarken canlı geri bildirim içindir; puanı her zaman sunucu verir.
 */
export const MIN_WORDS = 50

const LETTER = /[a-zÀ-ɏͰ-ϿЀ-ӿ֐-׿؀-ۿ]/
const LATIN_ONLY = /^[a-zÀ-ɏ]+$/
const VOWEL = /[aeıioöuüâîûyà-æè-ïò-öù-ü]/
// [[:punct:]] (ASCII noktalama) + rakamlar + Farsça/Arapça rakamlar ve noktalama
const SEPARATORS = /[!-/:-@[-`{-~0-9۰-۹٠-٩،؛؟«»“”‘’…–—•·|]/g

export type QualityReason = 'too_short' | 'repetitive' | 'gibberish' | null

export interface ReviewQuality {
  ok: boolean
  words: number
  unique: number
  reason: QualityReason
}

export function reviewQuality(text: string): ReviewQuality {
  const clean = (text ?? '')
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/@[a-z0-9_.]+/g, ' ')
    .replace(/‌/g, '')
    .replace(/['’`]/g, '')
    .replace(SEPARATORS, ' ')

  const toks = clean.trim().split(/\s+/).filter((t) => [...t].length >= 2 && LETTER.test(t))
  const n = toks.length
  if (n === 0) return { ok: false, words: 0, unique: 0, reason: 'too_short' }

  const freq = new Map<string, number>()
  for (const t of toks) freq.set(t, (freq.get(t) ?? 0) + 1)
  const unique = freq.size
  const maxf = Math.max(...freq.values())
  const junk = toks.filter((t) => [...t].length > 25 || /(.)\1\1\1/u.test(t) || (LATIN_ONLY.test(t) && !VOWEL.test(t))).length

  let reason: QualityReason = null
  if (n < MIN_WORDS) reason = 'too_short'
  else if (unique < 30 || unique / n < 0.45 || maxf / n > 0.2) reason = 'repetitive'
  else if (junk / n > 0.15) reason = 'gibberish'
  return { ok: reason === null, words: n, unique, reason }
}
