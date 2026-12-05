import { parseGoodreads, parseImdb, parseLetterboxd, parseStoryGraph, parseTextList } from '../src/lib/importParsers'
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

// IMDb: ratings + watchlist (aynı başlık ikisinde de varsa puanlı kayıt kazanır)
const imdbRatings = `Const,Your Rating,Date Rated,Title,Original Title,URL,Title Type,IMDb Rating,Runtime (mins),Year,Genres,Num Votes,Release Date,Directors
tt1832382,9,2023-02-11,A Separation,Jodaeiye Nader az Simin,https://www.imdb.com/title/tt1832382/,Movie,8.3,123,2011,Drama,260000,2011-02-15,Asghar Farhadi
tt0903747,10,2022-12-01,Breaking Bad,Breaking Bad,https://www.imdb.com/title/tt0903747/,TV Series,9.5,49,2008,"Crime, Drama",2100000,2008-01-20,
tt0959621,8,2022-12-02,Pilot,Pilot,https://www.imdb.com/title/tt0959621/,TV Episode,8.2,58,2008,Drama,40000,2008-01-20,Vince Gilligan`
const imdbWatchlist = `Position,Const,Created,Modified,Description,Title,Original Title,URL,Title Type,IMDb Rating,Runtime (mins),Year,Genres,Num Votes,Release Date,Directors,Your Rating,Date Rated
1,tt1832382,2022-01-01,2022-01-01,,A Separation,Jodaeiye Nader az Simin,https://www.imdb.com/title/tt1832382/,Movie,8.3,123,2011,Drama,260000,2011-02-15,Asghar Farhadi,,
2,tt9362722,2024-05-01,2024-05-01,,Spider-Man: Across the Spider-Verse,,https://www.imdb.com/title/tt9362722/,Movie,8.6,140,2023,Animation,400000,2023-06-02,"Joaquim Dos Santos, Kemp Powers",,`
const im = parseImdb([{ name: 'ratings.csv', text: imdbRatings }, { name: 'watchlist.csv', text: imdbWatchlist }])
console.log(JSON.stringify(im))
const sep = im.find((r) => r.imdbId === 'tt1832382')!
ok('IMDb: bölüm atlandı, aynı film tek kayıt (3 kayıt)', im.length === 3)
ok('IMDb: puanlı film izlendi, puan 10 üzerinden aynen, tarih', sep.status === 'completed' && sep.rating === 9 && sep.finished_at === '2023-02-11' && sep.type === 'movie' && sep.creator === 'Asghar Farhadi')
ok('IMDb: dizi türü', im.find((r) => r.imdbId === 'tt0903747')?.type === 'series')
ok('IMDb: izleme listesi -> izlenecek, ilk yönetmen', im.find((r) => r.imdbId === 'tt9362722')?.status === 'planned' && im.find((r) => r.imdbId === 'tt9362722')?.creator === 'Joaquim Dos Santos')
const im2 = parseImdb([{ name: 'watchlist.csv', text: imdbWatchlist }, { name: 'ratings.csv', text: imdbRatings }])
ok('IMDb: dosya sırası fark etmez', im2.find((r) => r.imdbId === 'tt1832382')?.status === 'completed')

// StoryGraph
const sg = parseStoryGraph(`Title,Authors,Contributors,ISBN/UID,Format,Read Status,Date Added,Last Date Read,Dates Read,Read Count,Moods,Pace,Character- or Plot-Driven?,Strong Character Development?,Loveable Characters?,Diverse Characters?,Flawed Characters?,Star Rating,Review,Content Warnings,Content Warning Description,Tags,Owned?
Dune,Frank Herbert,,9786053754794,paperback,read,2024/01/01,2024/02/10,2024/01/05-2024/02/10,1,adventurous,medium,Plot,Yes,Yes,No,Yes,4.25,<p>Çok iyi</p>,,,"bilimkurgu, favori",Yes
Körlük,"José Saramago, Ayşe Nihal Akbulut",,9789750730214,paperback,to-read,2024/03/01,,,0,,,,,,,,,,,,,No
Ulysses,James Joyce,,,paperback,did-not-finish,2024/03/01,,,0,,,,,,,,1.5,,,,,No`)
console.log(JSON.stringify(sg))
ok('StoryGraph: 3 kitap', sg.length === 3)
ok('StoryGraph: 4.25 yıldız -> 9, ISBN, tarih, inceleme, etiketler', sg[0].rating === 9 && sg[0].isbn13 === '9786053754794' && sg[0].finished_at === '2024-02-10' && sg[0].review === 'Çok iyi' && sg[0].shelves.join() === 'bilimkurgu,favori')
ok('StoryGraph: ilk yazar, okunacak', sg[1].creator === 'José Saramago' && sg[1].status === 'planned' && sg[1].rating === undefined)
ok('StoryGraph: yarım bırakıldı', sg[2].status === 'dropped' && sg[2].rating === 3)

// Yapıştırılan liste (1000Kitap)
const tl = parseTextList(`1. Kürk Mantolu Madonna - Sabahattin Ali
• Dune | Frank Herbert
Körlük
Okudu
4.5
352 sayfa
Dune | Frank Herbert

Satranç	Stefan Zweig`, 'book', 'completed')
console.log(JSON.stringify(tl.map((r) => [r.title, r.creator])))
ok('liste: 4 kitap, gürültü ve tekrar atlandı', tl.length === 4)
ok('liste: numara/madde işareti silindi, yazar ayrıldı', tl[0].title === 'Kürk Mantolu Madonna' && tl[0].creator === 'Sabahattin Ali' && tl[1].creator === 'Frank Herbert' && tl[3].creator === 'Stefan Zweig')
ok('liste: bulunamayan elle eklenmez, durum seçilen', tl.every((r) => r.noManual && r.status === 'completed' && r.type === 'book'))
