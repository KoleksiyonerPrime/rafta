import { parseGoodreads, parseLetterboxd } from '../src/lib/importParsers'
import { normalizeIsbn } from '../src/lib/isbn'
const ok = (l: string, c: boolean) => { console.log(c ? '✓' : '✗', l); if (!c) process.exitCode = 1 }

const gr = `Book Id,Title,Author,Author l-f,Additional Authors,ISBN,ISBN13,My Rating,Average Rating,Publisher,Binding,Number of Pages,Year Published,Original Publication Year,Date Read,Date Added,Bookshelves,Bookshelves with positions,Exclusive Shelf,My Review,Spoiler,Private Notes,Read Count,Owned Copies
123,"Kürk Mantolu Madonna",Sabahattin Ali,"Ali, Sabahattin",,"=""9759952297""","=""9789759952297""",5,4.4,YKY,Paperback,160,2017,1943,2023/05/14,2023/04/01,"favoriler, turk-klasikleri","favoriler (#1), turk-klasikleri (#3)",read,"Harika<br/>bir kitap, ""çok"" etkileyici",false,,2,0
124,"The Blind Owl",Sadegh Hedayat,"Hedayat, Sadegh",,"=""""","=""""",0,3.9,Grove,Paperback,,1994,1937,,2024/01/02,to-read,to-read (#5),to-read,,,,0,0
125,"Ulysses",James Joyce,"Joyce, James",,,,2,3.7,X,Paperback,730,1990,1922,,2024/02/02,did-not-finish,did-not-finish (#1),did-not-finish,,,,0,0`
const g = parseGoodreads(gr)
console.log(JSON.stringify(g[0]))
ok('3 satır', g.length === 3)
ok('5 yıldız -> 10, ISBN, tarih, okuma sayısı', g[0].rating === 10 && g[0].isbn13 === '9789759952297' && g[0].finished_at === '2023-05-14' && g[0].times_completed === 2 && g[0].year === 1943)
ok('inceleme: <br> ve çift tırnak', g[0].review === 'Harika\nbir kitap, "çok" etkileyici')
ok('özel raflar', JSON.stringify(g[0].shelves) === '["favoriler","turk-klasikleri"]')
ok('to-read -> planned, puansız', g[1].status === 'planned' && g[1].rating === undefined && g[1].isbn13 === undefined)
ok('did-not-finish -> dropped', g[2].status === 'dropped' && g[2].rating === 4)

const lb = parseLetterboxd([
  { name: 'watchlist.csv', text: 'Date,Name,Year,Letterboxd URI\n2024-01-01,Dune: Part Two,2024,https://boxd.it/a\n2024-01-01,Close-Up,1990,https://boxd.it/b' },
  { name: 'diary.csv', text: 'Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date\n2024-03-02,Dune: Part Two,2024,https://boxd.it/c,4.5,,"sinema, imax",2024-03-01\n2024-06-02,Dune: Part Two,2024,https://boxd.it/d,5,Yes,,2024-06-01' },
  { name: 'reviews.csv', text: 'Date,Name,Year,Letterboxd URI,Rating,Rewatch,Review,Tags,Watched Date\n2024-03-02,Dune: Part Two,2024,https://boxd.it/c,4.5,,"Muhteşem, ||sonu|| şaşırtıcı",,2024-03-01' }
])
console.log(JSON.stringify(lb))
const dune = lb.find(r => r.title.startsWith('Dune'))!
ok('Letterboxd: 2 film (birleştirildi)', lb.length === 2)
ok('izlendi, son izleme tarihi, tekrar izleme', dune.status === 'completed' && dune.finished_at === '2024-06-01' && dune.times_completed === 2)
ok('en son puan geçerli: ' + dune.rating, dune.rating === 10)
ok('etiketler raf, inceleme', dune.shelves.includes('imax') && dune.review?.includes('||sonu||') === true)
ok('Close-Up izlenecek', lb.find(r => r.title === 'Close-Up')!.status === 'planned')

ok('ISBN 0-306-40615-2 -> 9780306406157', normalizeIsbn('0-306-40615-2') === '9780306406157')
ok('geçersiz ISBN reddedilir', normalizeIsbn('9780306406158') === null)
