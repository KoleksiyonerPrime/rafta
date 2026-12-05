import { supabase } from './supabase'
import { norm, type ImportRow } from './importParsers'
import { findByImdb, findMovie, findSeries, lookupIsbn, searchBooks } from './external'
import { createManualWork, createShelf, ensureWork, getLibrary, getShelves } from './library'
import { searchWorks } from './api'
import { emitLibraryChanged } from './events'
import type { Work } from './types'

export { parseGoodreads, parseImdb, parseLetterboxd, parseStoryGraph, parseTextList, type ImportRow } from './importParsers'

export interface ImportSummary {
  added: number
  skipped: number // zaten kütüphanede
  notFound: string[]
  failed: string[]
}

// ------------------------------------------------------------------ Eşleştirme
async function resolveWork(row: ImportRow, uiLang: string): Promise<Work | null> {
  const t = norm(row.title)

  // 1) Zaten katalogda mı?
  const local = await searchWorks(row.title.replace(/\(.*?\)/g, '').trim(), row.type).catch(() => [])
  const hit = local.find((w) =>
    (row.isbn13 && w.isbn13 === row.isbn13) ||
    ((norm(w.title) === t || w.alt_titles.some((a) => norm(a) === t)) &&
      (!row.year || !w.year || Math.abs(w.year - row.year) <= 1 || (row.creator && w.creators.some((c) => norm(c) === norm(row.creator!)))))
  )
  if (hit) return hit

  if (row.type === 'book') {
    // 2) ISBN ile
    if (row.isbn13) {
      const [byIsbn] = await lookupIsbn(row.isbn13).catch(() => [])
      if (byIsbn) return ensureWork(byIsbn, uiLang)
    }
    // 3) Başlık + yazar ile
    const found = await searchBooks(`${row.title.replace(/\(.*?\)/g, '')} ${row.creator ?? ''}`, undefined, uiLang, false).catch(() => [])
    const best = found.find((w) => norm(w.title).startsWith(t) || t.startsWith(norm(w.title)))
    if (best) return ensureWork(best, uiLang)
    // 4) Hiçbir yerde yoksa elle oluştur (yapıştırılan listelerde değil: bulunamadı olarak bildirilir)
    if (row.noManual) return null
    return createManualWork({
      type: 'book', title: row.title, alt_titles: [], creators: row.creator ? [row.creator] : [],
      year: row.year, isbn13: row.isbn13, page_count: row.pages
    })
  }

  // IMDb kimliği varsa kesin eşleşme
  if (row.imdbId) {
    const exact = await findByImdb(row.imdbId, row.type, uiLang).catch(() => null)
    if (exact) return ensureWork(exact, uiLang)
  }
  const found = row.type === 'series' ? await findSeries(row.title, row.year, uiLang) : await findMovie(row.title, row.year, uiLang)
  return found ? ensureWork(found, uiLang) : null
}

export async function runImport(
  rows: ImportRow[],
  uiLang: string,
  onProgress: (done: number, current: string) => void,
  signal: AbortSignal
): Promise<ImportSummary> {
  const { data } = await supabase.auth.getSession()
  const uid = data.session!.user.id
  const existing = new Set((await getLibrary(uid)).map((e) => e.work_id))
  const shelves = await getShelves(uid)
  const shelfId = new Map(shelves.map((s) => [s.name.toLocaleLowerCase('tr'), s.id]))
  const summary: ImportSummary = { added: 0, skipped: 0, notFound: [], failed: [] }

  async function shelfFor(name: string): Promise<string> {
    const k = name.toLocaleLowerCase('tr')
    if (!shelfId.has(k)) shelfId.set(k, (await createShelf(name.slice(0, 80))).id)
    return shelfId.get(k)!
  }

  let done = 0
  let next = 0
  async function worker() {
    while (next < rows.length && !signal.aborted) {
      const row = rows[next++]
      onProgress(done, row.title)
      try {
        const work = await resolveWork(row, uiLang)
        if (!work) summary.notFound.push(row.title)
        else if (existing.has(work.id)) summary.skipped++
        else {
          existing.add(work.id)
          const { error } = await supabase.from('library_entries').insert({
            user_id: uid,
            work_id: work.id,
            status: row.status,
            rating: row.rating ?? null,
            finished_at: row.finished_at ?? null,
            started_at: row.started_at ?? null,
            review: row.review?.slice(0, 10000) ?? null,
            review_spoiler: row.review_spoiler ?? false,
            // tetikleyici "bitirdim"de 1 ekler; fazlası tekrar okumalardır
            times_completed: row.status === 'completed' ? Math.max((row.times_completed ?? 1) - 1, 0) : 0
          })
          if (error) throw error
          for (const name of row.shelves) {
            await supabase.from('shelf_items').insert({ shelf_id: await shelfFor(name), work_id: work.id })
          }
          summary.added++
        }
      } catch {
        summary.failed.push(row.title)
      }
      done++
      onProgress(done, row.title)
    }
  }
  await Promise.all([worker(), worker(), worker()])
  emitLibraryChanged()
  return summary
}
