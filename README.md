# Rafta 📚

Kitap, film ve dizileri kaydedip arkadaşlarınızla paylaşabileceğiniz, sohbet edebileceğiniz sosyal platform.
Windows masaüstü uygulaması (Electron + React), sunucu tarafı Supabase (PostgreSQL).

## Windows'ta kurulum

1. [Node.js LTS](https://nodejs.org) kurun.
2. Proje klasöründe: `npm install`
3. [supabase.com](https://supabase.com) üzerinde ücretsiz bir proje açın.
4. Supabase panelinde **SQL Editor** bölümünü açın; `supabase/migrations/` klasöründeki dosyaları **sırayla**
   (`0001_init.sql` → `0007_customization.sql`) yapıştırıp her birinde **Run** deyin.
5. **Authentication → URL Configuration → Redirect URLs** bölümüne `rafta://auth-callback` ekleyin
   (e-posta doğrulama, şifre sıfırlama ve Google girişi uygulamaya bu adresle döner).
6. `.env.example` dosyasını `.env` olarak kopyalayın ve **Project Settings → API** sayfasındaki `URL` ile `anon public` anahtarını girin.
   Film ve dizi araması için [TMDB](https://www.themoviedb.org/settings/api)'den ücretsiz bir anahtar alıp `VITE_TMDB_API_KEY` alanına yazın.
7. Geliştirme modunda çalıştırmak için: `npm run dev`
8. Windows kurulum dosyasını kendi bilgisayarında üretmek için: `npm run dist:win` (çıktı: `dist/Rafta-Setup-<sürüm>.exe`)

### Google ile giriş (isteğe bağlı)

1. [Google Cloud Console](https://console.cloud.google.com) → **APIs & Services → Credentials → Create credentials → OAuth client ID** → tür: *Web application*.
2. **Authorized redirect URIs** alanına Supabase'in verdiği adresi girin: `https://<proje-id>.supabase.co/auth/v1/callback`
3. Oluşan *Client ID* ve *Client Secret*'ı Supabase'de **Authentication → Providers → Google** bölümüne yapıştırıp açın.

> Not: `rafta://` linklerinin çalışması için uygulamanın en az bir kez açılmış olması (geliştirme modunda `npm run dev`)
> ya da kurulum dosyasıyla kurulmuş olması gerekir. Windows bu sırada protokolü uygulamaya bağlar.

## Yeni sürüm yayınlama ve otomatik güncelleme

Kurulum dosyası GitHub Actions'ta gerçek bir Windows makinesinde derlenir ve **GitHub Releases**'a yüklenir.
Kurulu Rafta uygulamaları her açılışta ve 4 saatte bir yeni sürüm olup olmadığına bakar, arka planda indirir ve
"Yeniden başlat ve güncelle" şeridi gösterir (ertelenirse uygulama kapanınca kurulur).

**Bir kerelik ayar:** GitHub deposunda **Settings → Secrets and variables → Actions → New repository secret** ile şunları ekleyin:
`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_TMDB_API_KEY` (ve isteğe bağlı `VITE_GOOGLE_BOOKS_API_KEY`).

**Her yeni sürümde:** `package.json` içindeki `version` değerini yükseltip `main`'e gönderin
(ör. `npm version minor --no-git-tag-version` ile 1.1.0 → 1.2.0, ardından commit + `git push`).
Release iş akışı bu sürümün henüz yayınlanmadığını görünce kurulum dosyasını derler, `v1.2.0` etiketini ve
sürümü kendisi oluşturur. Sürüm zaten yayınlanmışsa hiçbir şey yapmaz. (Bir `v*` etiketi göndermek veya
**Actions → Release → Run workflow** demek de aynı işi yapar.)

İlerleme deponun **Actions** sekmesinde görünür; bittiğinde **Releases** sayfasında `Rafta-Setup-1.2.0.exe` olur.
Arkadaşlarınız ilk kurulumu oradan indirir, sonraki sürümler kendiliğinden gelir.

> **SmartScreen uyarısı:** Kurulum dosyası dijital olarak imzalanmadığı için Windows ilk çalıştırmada
> "Windows bilgisayarınızı korudu" diyebilir: **Ek bilgi → Yine de çalıştır**. Kalıcı çözüm bir kod imzalama
> sertifikasıdır (ücretli); alınırsa `electron-builder.yml` dosyasına eklenir.

Her gönderimde ayrıca **CI** iş akışı tip denetimini ve tüm testleri çalıştırır.

## Özellikler

- E-posta + şifre ile kayıt (anlık "kullanıcı adı müsait mi?" kontrolü, şifre gücü göstergesi), Google ile giriş, şifre sıfırlama
- Google ile ilk girişte kullanıcı adı seçme ekranı; Google profil fotoğrafı otomatik gelir
- Otomatik giriş: oturum hatırlanır
- Kapat düğmesi uygulamayı sistem tepsisine küçültür (tepside sağ tık → Çıkış)
- Profil: kapak ve profil fotoğrafı (otomatik kırpılır, WebP'ye küçültülür), biyografi, 4'lü favori vitrini,
  yıllık hedefler ve ilerleme çubukları, istatistikler, en çok okunan diller, başarım vitrini için ayrılmış alan
- Takip et / takipten çık; gizli hesaplarda takip isteği onaylama ve reddetme
- Arayüz dili hesaba kaydedilir
- **Kütüphane:** kapak ızgarası / liste görünümü (seçim hatırlanır), tür ve durum filtreleri, sıralama, kütüphane içinde arama
- **Ctrl+K hızlı arama** (her sayfadan): katalog + Google Books + Open Library + TMDB birlikte aranır; ISBN yazılırsa kitap doğrudan bulunur.
  Zaten katalogda olan eserler tekrar listelenmez, aynı kitap farklı kaynaklardan gelse de tek kayıt oluşur.
- Kayıt düzenleyici: okuyorum/okudum/okuyacağım/yarım bıraktım, 10 üzerinden puan, sayfa/bölüm ilerlemesi, tarihler,
  **hangi dilde okudum + çevirmen**, inceleme (`||spoiler||` gizleme ve "tamamı spoiler"), favori, raflar, Ctrl+Enter ile kaydetme
- "Akışta paylaş": yeni ekleme, bitirme veya puan değişikliğinde her seferinde sorulur (varsayılan işaretli, not eklenebilir)
- **Özel raflar:** herkese açık veya gizli, kütüphanede sol panelde
- **Elle ekleme:** kapak yükleme, farklı dillerdeki adlar, ISBN doğrulama; yazarken katalogdaki benzer eserleri göstererek kopyayı önler
- **Goodreads / Letterboxd'dan aktarma:** puanlar 10'luğa çevrilir, okuma/izleme tarihleri, tekrar sayıları, incelemeler,
  raflar/etiketler aktarılır; zaten kütüphanede olanlar atlanır
- Başkalarının profilinde kütüphaneleri salt okunur görünür (spoiler'lar bulanık, tıklayınca açılır); "Kendi kütüphaneme ekle"
- **Zaman akışı:** "Takip ettiklerin" (kronolojik) ve "Keşfet" (takip etmediğin herkese açık hesapların son 2 haftadaki en çok
  etkileşim alan paylaşımları) sekmeleri, aşağı kaydırdıkça yükleme; sağda "Kimi takip etmeli" (benzer eserleri seven kişiler)
- Paylaşımlar: metin (`@bahsetme`, `||spoiler||`), eser kartı, **kitaptan alıntı** (sayfa numarasıyla, Farsça sağdan sola),
  **anket** (2-4 seçenek, 1 gün / 3 gün / 1 hafta, oy değiştirilebilir), **yeniden paylaş / alıntıla** (gizli hesaplarınki paylaşılamaz)
- **Emoji tepkileri** (❤️ 😂 😮 😢 🔥 👏), yorumlar ve **yanıtlar**, `@` yazınca kişi önerisi
- **Bildirimler:** tepki, yorum, yanıt, bahsetme, yeniden paylaşım, takip, takip isteği (panelden onayla/reddet), anlık sayaç
- Profilde "Kütüphane / Paylaşımlar" sekmeleri; her paylaşımın kendi sayfası (bildirimden tıklayınca açılır)
- **Sohbet:** birebir, grup (sahip/yönetici/üye, ad değiştirme, üye ekleme/çıkarma, en fazla 50 kişi) ve her eser için
  herkese açık **tartışma odası** (eser penceresinden "Odaya katıl")
- **Mesaj istekleri:** seni takip edenlerden gelen mesajlar doğrudan düşer, diğerleri "İstekler" sekmesinde bekler
  (gruba davet de aynı şekilde); reddedilen birebir istek tamamen silinir
- Okundu bilgisi ("Görüldü" / "3 kişi gördü"), "yazıyor…", çevrimiçi noktası, gün ayraçları, yukarı kaydırınca eski mesajlar
- Mesaja yanıt, emoji tepkisi, düzenleme ("düzenlendi"), herkesten geri alma; boş alanda ↑ son mesajı düzenler
- Sohbete eser veya akıştan paylaşım gönderme (paylaşım kartındaki ✈ düğmesi)
- **Tepsi rozeti ve Windows bildirimi:** okunmamış mesaj varsa tepsi simgesinde ve görev çubuğunda kırmızı nokta;
  pencere arka plandayken gelen mesaj Windows bildirimi olarak çıkar, tıklayınca sohbet açılır
  (tartışma odaları ve sessize alınan sohbetler bildirim göstermez)
- **54 başarım** (18 kilometre taşı, 10 dil ve kültür, 14 gizli, 12 sosyal): bronz / gümüş / altın / efsanevi,
  kullanıcıların yüzde kaçının kazandığı, ilerleme çubukları; gizliler kazanılana kadar "???"
  (ör. Gece Kuşu 🦉, Tuğla 🧱, Déjà vu 🔁, Buzkıran 🧊, Hafız'ın Mirası 🌹). İlerleme sunucuda gerçek verilerden
  hesaplanır; saate bağlı olanlar kullanıcının saat dilimine göre değerlendirilir. Kazanınca kutlama kartı,
  bildirim ve "Akışta paylaş" düğmesi çıkar.
- **Kişiselleştirme (Ayarlar):** 6 hazır tema (Gece, Eski Kütüphane, Kâğıt (açık), Orman, Okyanus, Gül) ve
  3 yazı boyutu; seçim hesaba kaydedilir, her bilgisayarda aynı görünür.
- **Puan Dükkanı:** bitirilen (veya yarım bırakılan) bir esere **en az 50 kelimelik anlamlı** inceleme yazınca +100 puan.
  Kurallar sunucuda uygulanır: eser başına bir kez, günde en fazla 10 inceleme; tekrar eden metin, anlamsız
  "kelimeler" ve kopyalar (kişinin kendi önceki incelemelerine ya da başkasının aynı esere yazdığı incelemeye
  %70'ten fazla benzeyen metin) puan almaz. İnceleme yazarken canlı sayaç gösterilir ("37/50 kelime").
  Puanlarla 12 duvar kağıdı açılır (bronz 300 → efsanevi 3000, efsaneviler hareketli); **profil arka planı**
  (ziyaret eden herkes görür) ve **uygulama arka planı** (sadece sen) olarak ayrı ayrı seçilebilir.

## Testler

```
npm test            # hepsi
npm run test:db     # veritabanı: migration'lar, güvenlik kuralları, tetikleyiciler (PGlite ile)
npm run test:parsers  # Goodreads/Letterboxd CSV ve ISBN
```

## Klasör yapısı

```
src/main/          Electron ana süreç (pencere)
src/preload/       Güvenli köprü
src/renderer/src/  React arayüzü
  config.ts        Uygulama adı vb. tek yerden ayarlar
  i18n/            Türkçe / İngilizce çeviriler
  lib/supabase.ts  Veritabanı bağlantısı
  lib/types.ts     Veritabanı tipleri
supabase/migrations/  Veritabanı şeması
```

## Veritabanı özeti

| Tablo | Ne tutar |
|---|---|
| `profiles` | Kullanıcı adı, görünen ad, biyografi, avatar, kapak, dil, gizli hesap |
| `profile_favorites` | Profildeki 4'lü favori vitrini |
| `yearly_goals` | Yıllık kitap/film/dizi hedefleri |
| `works` | Ortak katalog: kitap, film, dizi (her dilde başlık, alternatif adlar, yazar/yönetmen) |
| `library_entries` | Kişinin durumu (okuyorum / bitirdim / listemde / yarım bıraktım), 10 üzerinden puan, ilerleme, tekrar sayısı, okuma dili, çevirmen, inceleme |
| `shelves`, `shelf_items` | Özel raflar (herkese açık / gizli) |
| `follows` | Takip; gizli hesaplarda onay bekleyen istek |
| `posts`, `post_reactions`, `post_comments` | Zaman akışı: paylaşım, alıntı, yeniden paylaşım, emoji tepkileri, yorum ve yanıtlar |
| `poll_options`, `poll_votes` | Anketler |
| `notifications` | Bildirimler (veritabanı tetikleyicileriyle otomatik oluşur) |
| `achievements`, `user_achievements` | Başarım kataloğu ve kazanılanlar (`check_achievements()` ile verilir) |
| `point_events`, `shop_items`, `user_items` | Puan defteri (inceleme ödülleri, harcamalar), dükkân ürünleri ve sahip olunanlar |
| `conversations`, `conversation_members`, `messages`, `message_reactions` | Birebir, grup ve eser odası sohbetleri, mesaj istekleri, okundu bilgisi, tepkiler (gerçek zamanlı) |

Arama (`search_works`) aksan ve dil farklarını yok sayar: `kurk mantolu` → *Kürk Mantolu Madonna*,
Arapça klavyeyle yazılmış `بوف كور` → *بوف کور*, `۱۳۹۹` → `1399`, yarım boşluk (ZWNJ) farkı önemsizdir.
Tüm tablolarda Row Level Security açıktır: gizli hesapların kütüphanesi ve paylaşımları sadece onaylı takipçilere görünür,
mesajları sadece sohbet üyeleri okuyabilir.
