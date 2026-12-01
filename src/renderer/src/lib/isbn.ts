/** "978-975-07-1938-7" veya ISBN-10 -> 13 haneli ISBN; değilse null */
export function normalizeIsbn(input: string): string | null {
  const s = input.replace(/[\s-]/g, '').toUpperCase()
  if (/^97[89]\d{10}$/.test(s)) return isbn13Valid(s) ? s : null
  if (/^\d{9}[\dX]$/.test(s)) {
    if (!isbn10Valid(s)) return null
    const core = '978' + s.slice(0, 9)
    return core + isbn13Check(core)
  }
  return null
}

function isbn13Check(first12: string): number {
  const sum = [...first12].reduce((acc, d, i) => acc + Number(d) * (i % 2 ? 3 : 1), 0)
  return (10 - (sum % 10)) % 10
}
function isbn13Valid(s: string): boolean {
  return isbn13Check(s.slice(0, 12)) === Number(s[12])
}
function isbn10Valid(s: string): boolean {
  const sum = [...s].reduce((acc, ch, i) => acc + (ch === 'X' ? 10 : Number(ch)) * (10 - i), 0)
  return sum % 11 === 0
}
