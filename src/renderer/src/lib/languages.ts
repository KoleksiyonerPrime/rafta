/** Seçim listelerinde gösterilecek diller (ISO 639-1) */
export const LANGUAGES = ['tr', 'en', 'fa', 'ar', 'ku', 'az', 'de', 'fr', 'es', 'it', 'pt', 'ru', 'el', 'nl', 'sv', 'pl', 'ja', 'ko', 'zh', 'hi', 'ur', 'he']

// Open Library 3 harfli kod kullanır (per, tur, eng...)
const ISO3: Record<string, string> = {
  tur: 'tr', eng: 'en', per: 'fa', fas: 'fa', ara: 'ar', kur: 'ku', aze: 'az', ger: 'de', deu: 'de', fre: 'fr', fra: 'fr',
  spa: 'es', ita: 'it', por: 'pt', rus: 'ru', gre: 'el', ell: 'el', dut: 'nl', nld: 'nl', swe: 'sv', pol: 'pl',
  jpn: 'ja', kor: 'ko', chi: 'zh', zho: 'zh', hin: 'hi', urd: 'ur', heb: 'he'
}

export function toIso1(code: string | null | undefined): string | undefined {
  if (!code) return undefined
  const c = code.toLowerCase().split(/[-_]/)[0]
  if (c.length === 2) return c
  return ISO3[c]
}

const cache = new Map<string, Intl.DisplayNames>()
/** "fa" -> "Farsça" / "Persian" */
export function languageName(code: string, uiLang: string): string {
  try {
    let dn = cache.get(uiLang)
    if (!dn) { dn = new Intl.DisplayNames([uiLang], { type: 'language' }); cache.set(uiLang, dn) }
    const name = dn.of(code)
    return name ? name.charAt(0).toLocaleUpperCase(uiLang) + name.slice(1) : code
  } catch {
    return code.toUpperCase()
  }
}
