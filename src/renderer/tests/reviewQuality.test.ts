import { reviewQuality } from '../src/lib/reviewQuality'
const ok = (l: string, c: boolean) => { console.log(c ? '✓' : '✗', l); if (!c) process.exitCode = 1 }

// Veritabanı testleriyle (supabase/tests/db.test.mjs) aynı örnekler ve aynı beklenen sonuçlar
const TR = `Sabahattin Ali bu romanda yalnızlığı, sevgiyi ve iletişimsizliği öyle sade bir dille anlatıyor ki her sayfada
kendimden bir parça buldum. Raif Efendi'nin sessiz hayatının ardında saklanan tutkulu genç adamı keşfetmek beni derinden
etkiledi. Berlin sahneleri canlı, Maria Puder unutulmaz bir karakter. Kitabın sonunda hissettiğim hüzün günlerce peşimi
bırakmadı. Kesinlikle herkesin en az bir kez okuması gereken, kısa ama son derece güçlü bir eser olduğunu düşünüyorum.`
const FA = `بوف کور یکی از تاریک‌ترین و عجیب‌ترین رمان‌هایی است که تا امروز خوانده‌ام. صادق هدایت با زبانی شاعرانه و کابوس‌وار
مرز میان رویا و واقعیت را از بین می‌برد. راوی تنها در اتاقش نقاشی می‌کشد و گذشته و حال در ذهنش درهم می‌آمیزند. تصاویر تکرارشونده
مثل پیرمرد خنزرپنزری و زن اثیری خواننده را در دایره‌ای بسته گرفتار می‌کنند. این کتاب را باید آهسته خواند و چند بار به آن برگشت تا لایه‌های
پنهانش آشکار شود. به نظرم شاهکار ادبیات مدرن فارسی است.`

const cases: [string, string, boolean, number?][] = [
  ['Türkçe gerçek inceleme', TR, true, 65],
  ['Farsça gerçek inceleme', FA, true, 75],
  ['49 kelime', TR.split(/\s+/).slice(0, 49).join(' '), false, 49],
  ['tekrar: "çok güzel" x30', 'çok güzel '.repeat(30), false],
  ['tekrar: aynı cümle 6 kez', 'Bu kitabı çok sevdim ve herkese tavsiye ederim gerçekten harika. '.repeat(6), false],
  ['anlamsız klavye', Array.from({ length: 60 }, (_, i) => 'qwrt sdfg zxcv bnml prst kltr wxyz ghjk'.split(' ')[i % 8] + (i % 7)).join(' '), false],
  ['uzatılmış harfler', TR.replace(/güzel|derinden|sade/g, 'süüüüper'), true],
  ['bağlantı + bahsetme ile şişirme', '@ali '.repeat(40) + 'https://x.com/a '.repeat(20) + 'harika kitap', false]
]
for (const [label, text, expect, words] of cases) {
  const r = reviewQuality(text)
  ok(`kalite (istemci): ${label} -> ${r.ok ? 'geçti' : r.reason} (${r.words} kelime)`, r.ok === expect && (words === undefined || r.words === words))
}
