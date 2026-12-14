// Supabase ortamını PGlite ile taklit ederek migration ve güvenlik kurallarını test eder.
// Çalıştır: npm run test:db
import { PGlite } from '@electric-sql/pglite'
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm'
import { unaccent } from '@electric-sql/pglite/contrib/unaccent'
import { readFileSync } from 'node:fs'

const db = new PGlite({ extensions: { pg_trgm, unaccent } })
// Supabase ortamını taklit et
await db.exec(`
  create schema extensions; create schema auth;
  create role anon; create role authenticated;
  grant usage on schema public, extensions to anon, authenticated;
  -- Supabase'in kendi kurduğu eklentiler ve auth/storage fonksiyonları herkese açıktır
  create extension if not exists pg_trgm with schema extensions;
  create extension if not exists unaccent with schema extensions;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb default '{}');
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to authenticated, anon;
  create publication supabase_realtime;
  create schema realtime;
  create table realtime.messages (id bigserial primary key, topic text not null, extension text not null default 'broadcast',
    payload jsonb, event text, private boolean default true, inserted_at timestamptz default now());
  create function realtime.topic() returns text language sql stable as $$ select nullif(current_setting('realtime.topic', true), '') $$;
  create function realtime.send(payload jsonb, event text, topic text, private boolean default true) returns void language sql as $$
    insert into realtime.messages (topic, extension, payload, event, private) values (topic, 'broadcast', payload, event, private) $$;
  grant usage on schema realtime to authenticated;
  grant select, insert on realtime.messages to authenticated;
  grant usage on sequence realtime.messages_id_seq to authenticated;
  alter table realtime.messages enable row level security;
  create schema storage;
  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid,
    metadata jsonb, created_at timestamptz default now());
  create function storage.foldername(name text) returns text[] language sql immutable as $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
  grant usage on schema storage to authenticated; grant all on storage.objects to authenticated;
  alter table storage.objects enable row level security;
  -- Yeni Supabase projeleri gibi: public şemasındaki tablolar ve fonksiyonlar API rollerine otomatik açılmaz
  alter default privileges revoke execute on functions from public;
`)
for (const f of process.argv.slice(2)) await db.exec(readFileSync(f, 'utf8'))
console.log('✓ migration uygulandı')

const q = async (sql, params) => (await db.query(sql, params)).rows
const as = async (uid, fn) => {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${uid}', false);`)
  try { return await fn() } finally { await db.exec(`reset role;`) }
}
const expectFail = async (label, fn) => {
  try { await fn(); console.log('✗ BEKLENMEYEN BAŞARI:', label); process.exitCode = 1 } catch (e) { console.log('✓', label, '->', e.message.split('\n')[0]) }
}
const check = (label, cond) => { console.log(cond ? '✓' : '✗', label); if (!cond) process.exitCode = 1 }

// Kullanıcılar
const [ali] = await q(`insert into auth.users (email, raw_user_meta_data) values ('ali@x.com', '{"display_name":"Ali Yılmaz"}') returning id`)
const [ali2] = await q(`insert into auth.users (email) values ('Ali@y.com') returning id`)
const [sara] = await q(`insert into auth.users (email, raw_user_meta_data) values ('sara@x.com', '{"username":"sara.k","locale":"en"}') returning id`)
console.log(await q(`select username, display_name, locale from public.profiles order by created_at`))
check('kullanıcı adı çakışması çözüldü', (await q(`select username from profiles where id=$1`, [ali2.id]))[0].username === 'ali1')

// Normalleştirme
for (const [a, b] of [['Öğretmen', 'ogretmen'], ['İSTANBUL', 'istanbul'], ['كتاب', 'کتاب'], ['می‌خوانم', 'میخوانم'], ['۱۳۹۹', '1399'], ['Kürk Mantolu', 'kurk mantolu']]) {
  const [r] = await q(`select public.normalize_search($1) = public.normalize_search($2) as eq, public.normalize_search($1) as n`, [a, b])
  check(`normalize: ${a} == ${b} (${r.n})`, r.eq)
}

// Eserler ve arama
await as(ali.id, async () => {
  await q(`insert into works (type, title, creators, original_language, year) values
    ('book', 'Kürk Mantolu Madonna', '{"Sabahattin Ali"}', 'tr', 1943),
    ('book', 'بوف کور', '{"صادق هدایت"}', 'fa', 1937),
    ('movie', 'Inception', '{"Christopher Nolan"}', 'en', 2010)`)
  await q(`update works set alt_titles = '{"Kör Baykuş","The Blind Owl"}' where title = 'بوف کور'`)
  for (const term of ['kurk mantolu', 'SABAHATTİN', 'بوف كور', 'kör baykus', 'incepton', 'هدایت']) {
    const r = await q(`select title from search_works($1)`, [term])
    check(`arama "${term}" -> ${r.map(x => x.title).join(', ') || '(yok)'}`, r.length > 0)
  }
  check('film filtresi', (await q(`select title from search_works('a', 'movie')`)).every(r => r.title === 'Inception'))
})
await expectFail('başkasının eklediği eseri düzenleme engellendi', () => as(sara.id, async () => {
  const r = await q(`update works set title='hack' where title='Inception' returning id`)
  if (r.length === 0) throw new Error('0 satır güncellendi (RLS)')
}))

// Kütüphane tetikleyicileri
const [book] = await q(`select id from works where title='Kürk Mantolu Madonna'`)
await as(ali.id, async () => {
  await q(`insert into library_entries (work_id, status, rating) values ($1, 'in_progress', 9)`, [book.id])
  await q(`update library_entries set status='completed' where work_id=$1`, [book.id])
  await q(`update library_entries set status='in_progress' where work_id=$1`, [book.id])
  await q(`update library_entries set status='completed' where work_id=$1`, [book.id])
  const [e] = await q(`select times_completed, started_at, finished_at from library_entries where work_id=$1`, [book.id])
  check(`tekrar okuma sayacı = ${e.times_completed}, tarihler dolu`, e.times_completed === 2 && e.started_at && e.finished_at)
})
await expectFail('puan 11 reddedildi', () => as(ali.id, () => q(`update library_entries set rating=11`)))

// Gizlilik & takip
await q(`update profiles set is_private = true where id=$1`, [ali.id])
await as(sara.id, async () => {
  check('gizli hesabın kütüphanesi görünmüyor', (await q(`select * from library_entries`)).length === 0)
  await q(`insert into follows (follower_id, following_id, status) values ($1, $2, 'accepted')`, [sara.id, ali.id])
  check('gizli hesaba takip isteği pending', (await q(`select status from follows`))[0].status === 'pending')
})
await as(ali.id, () => q(`update follows set status='accepted' where follower_id=$1`, [sara.id]))
await as(sara.id, async () => {
  check('onaydan sonra kütüphane görünüyor', (await q(`select * from library_entries`)).length === 1)
})
await expectFail('takipçi kendi isteğini onaylayamaz', () => as(ali2.id, async () => {
  await q(`insert into follows (follower_id, following_id) values ($1, $2)`, [ali2.id, ali.id])
  const r = await q(`update follows set status='accepted' where follower_id=$1 returning 1`, [ali2.id])
  if (r.length === 0) throw new Error('0 satır (RLS)')
}))

// Akış
await as(ali.id, () => q(`insert into posts (body, work_id) values ('Bu kitaba bayıldım 📚', $1)`, [book.id]))
await as(sara.id, async () => {
  const feed = await q(`select t.j->>'body' as body from get_posts('following') as t(j)`)
  check(`sara akışta ali'nin paylaşımını görüyor (${feed.length})`, feed.length === 1)
  const [p] = await q(`select id from posts`)
  await q(`insert into post_reactions (post_id, emoji) values ($1, '❤️')`, [p.id])
  await q(`insert into post_comments (post_id, body) values ($1, 'Katılıyorum!')`, [p.id])
})
await as(ali2.id, async () => {
  check('onaysız kullanıcı akışta göremiyor', (await q(`select * from get_posts('following')`)).length === 0)
  check('onaysız kullanıcı yorumları göremiyor', (await q(`select * from post_comments`)).length === 0)
})

// Sohbet
const conv = await as(sara.id, async () => (await q(`select start_direct_conversation($1) as c`, [ali.id]))[0].c)
const conv2 = await as(ali.id, async () => (await q(`select start_direct_conversation($1) as c`, [sara.id]))[0].c)
check('aynı DM tekrar kullanılıyor', conv === conv2)
await as(sara.id, () => q(`insert into messages (conversation_id, body) values ($1, 'سلام! Merhaba!')`, [conv]))
await as(ali.id, async () => check('ali mesajı görüyor', (await q(`select body from messages`)).length === 1))
await as(ali2.id, async () => check('üçüncü kişi mesajı göremiyor', (await q(`select body from messages`)).length === 0))
await expectFail('üye olmayan mesaj gönderemez', () => as(ali2.id, () => q(`insert into messages (conversation_id, body) values ($1, 'x')`, [conv])))
check('last_message_at güncellendi', (await q(`select last_message_at from conversations where id=$1`, [conv]))[0].last_message_at !== null)

// ================= Adım 3 =================
console.log('--- Adım 3')
const [g] = await q(`insert into auth.users (email, raw_user_meta_data) values ('mehmet@gmail.com', '{"full_name":"Mehmet Demir","avatar_url":"https://lh3.googleusercontent.com/x"}') returning id`)
const [gp] = await q(`select username, display_name, avatar_url, onboarded from profiles where id=$1`, [g.id])
check(`Google kullanıcısı: ${gp.username} / ${gp.display_name}, onboarded=${gp.onboarded}`, gp.display_name === 'Mehmet Demir' && gp.avatar_url && !gp.onboarded)
check('kayıtta seçilen kullanıcı adı -> onboarded', (await q(`select onboarded from profiles where id=$1`, [sara.id]))[0].onboarded)

await db.exec(`set role anon`)
check('anon: "ali" dolu', !(await q(`select is_username_available('ALI') as a`))[0].a)
check('anon: "yeni_kisi" müsait', (await q(`select is_username_available('yeni_kisi') as a`))[0].a)
check('anon: "a b" geçersiz', !(await q(`select is_username_available('a b') as a`))[0].a)
await db.exec(`reset role`)
await as(ali.id, async () => check('kendi adım benim için müsait', (await q(`select is_username_available('ali') as a`))[0].a))
await expectFail('başkasının kullanıcı adını (büyük harfle) alma engellendi', () => as(g.id, () => q(`update profiles set username='SARA.K' where id=$1`, [g.id])))
await as(g.id, () => q(`update profiles set username='mehmet', onboarded=true where id=$1`, [g.id]))

// Favoriler ve hedefler
const works = await q(`select id from works order by title`)
await as(ali.id, async () => {
  await q(`insert into profile_favorites (position, work_id) values (1, $1), (2, $2)`, [works[0].id, works[1].id])
  await q(`insert into yearly_goals (year, work_type, target) values (extract(year from now())::int, 'book', 30)`)
})
await expectFail('5. favori reddedildi', () => as(ali.id, () => q(`insert into profile_favorites (position, work_id) values (5, $1)`, [works[2].id])))
await expectFail('aynı eser iki kez favori olamaz', () => as(ali.id, () => q(`insert into profile_favorites (position, work_id) values (3, $1)`, [works[0].id])))
await as(g.id, async () => check('gizli hesabın favorileri yabancıya görünmüyor', (await q(`select * from profile_favorites`)).length === 0))
await as(sara.id, async () => check('onaylı takipçi favorileri görüyor', (await q(`select * from profile_favorites`)).length === 2))

// İstatistik
await as(sara.id, async () => {
  const [{ s }] = await q(`select profile_stats($1) as s`, [ali.id])
  console.log('  ali istatistik (sara gözüyle):', JSON.stringify(s))
  check('istatistik: bu yıl 1 kitap, takipçi 1', s.year_completed.book === 1 && s.followers === 1 && s.can_view && s.top_languages[0] === 'tr')
})
await as(g.id, async () => {
  const [{ s }] = await q(`select profile_stats($1) as s`, [ali.id])
  check(`gizli hesap istatistiği gizli (${Object.keys(s).join(',')})`, !s.can_view && s.year_completed === undefined)
})
await as(g.id, async () => {
  await q(`insert into follows (follower_id, following_id) values ($1, $2)`, [g.id, ali.id])
  const [{ s }] = await q(`select profile_stats($1) as s`, [ali.id])
  check('takip isteği durumu görünüyor: ' + s.follow_status, s.follow_status === 'pending')
})

// Storage
await as(sara.id, async () => {
  await q(`insert into storage.objects (bucket_id, name) values ('avatars', $1)`, [sara.id + '/avatar.webp'])
  check('kendi klasörüne avatar yükledi', true)
})
await expectFail('başkasının klasörüne yükleme engellendi', () => as(sara.id, () => q(`insert into storage.objects (bucket_id, name) values ('avatars', $1)`, [ali.id + '/avatar.webp'])))

// ================= Adım 4 =================
console.log('--- Adım 4')
const ext = { type: 'movie', title: 'Başlangıç', original_title: 'Inception', alt_titles: ['Inception', 'Origen'], original_language: 'en',
  creators: ['Christopher Nolan'], year: 2010, cover_url: null, source: 'tmdb', external_id: '27205' }
const id1 = await as(sara.id, async () => (await q(`select upsert_external_work($1) as id`, [ext]))[0].id)
const id2 = await as(ali.id, async () => (await q(`select upsert_external_work($1) as id`, [{ ...ext, cover_url: 'https://image.tmdb.org/x.jpg', alt_titles: ['Incepción'] }]))[0].id)
check('aynı TMDB eseri iki kez eklenince tek kayıt', id1 === id2)
const [w1] = await q(`select title, original_title, alt_titles, cover_url, created_by from works where id=$1`, [id1])
check(`eksik kapak tamamlandı, alternatif adlar birleşti (${w1.alt_titles.join(', ')})`, w1.cover_url && w1.alt_titles.includes('Incepción') && w1.alt_titles.includes('Origen') && !w1.alt_titles.includes('Başlangıç'))
await as(ali.id, async () => {
  const r = await q(`select title from search_works('origen')`)
  check('alternatif adla arama (origen) -> ' + r.map(x => x.title).join(', '), r.some(x => x.title === 'Başlangıç'))
})

const gb = { type: 'book', title: 'Kör Baykuş', creators: ['Sadık Hidayet'], isbn13: '9789750719387', source: 'googlebooks', external_id: 'abc123', original_language: 'tr', page_count: 120 }
const ol = { ...gb, source: 'openlibrary', external_id: 'OL123W', alt_titles: ['The Blind Owl'] }
const b1 = await as(sara.id, async () => (await q(`select upsert_external_work($1) as id`, [gb]))[0].id)
const b2 = await as(sara.id, async () => (await q(`select upsert_external_work($1) as id`, [ol]))[0].id)
check('farklı kaynak ama aynı ISBN -> tek kayıt', b1 === b2)
await expectFail("upsert ile 'manual' kaynak engellendi", () => as(sara.id, () => q(`select upsert_external_work($1)`, [{ ...gb, source: 'manual' }])))
await expectFail('girişsiz eser eklenemez', async () => { await db.exec(`select set_config('request.jwt.claim.sub', '', false); set role anon`); try { await q(`select upsert_external_work($1)`, [gb]) } finally { await db.exec('reset role') } })

// Okuma dili, çevirmen, spoiler
await as(sara.id, async () => {
  await q(`insert into library_entries (work_id, status, rating, read_language, translator, review, review_spoiler) values ($1, 'completed', 8, 'tr', 'Behçet Necatigil', 'Sonda ||herkes ölüyor||', false)`, [b1])
  const [e] = await q(`select read_language, translator from library_entries where work_id=$1`, [b1])
  check('okuma dili ve çevirmen kaydedildi', e.read_language === 'tr' && e.translator === 'Behçet Necatigil')
})
await expectFail('geçersiz dil kodu reddedildi', () => as(sara.id, () => q(`update library_entries set read_language='Türkçe' where work_id=$1`, [b1])))

// Raflar
const shelfPub = await as(sara.id, async () => (await q(`insert into shelves (name, description) values ('İran Edebiyatı', 'Farsça klasikler') returning id`))[0].id)
const shelfPriv = await as(sara.id, async () => (await q(`insert into shelves (name, is_public) values ('Gizli zevklerim', false) returning id`))[0].id)
await as(sara.id, () => q(`insert into shelf_items (shelf_id, work_id) values ($1, $2), ($3, $2)`, [shelfPub, b1, shelfPriv]))
await expectFail('aynı isimde raf (büyük/küçük harf) engellendi', () => as(sara.id, () => q(`insert into shelves (name) values ('iran edebiyatı ')`)))
await expectFail('başkasının rafına eser eklenemez', () => as(ali.id, () => q(`insert into shelf_items (shelf_id, work_id) values ($1, $2)`, [shelfPub, id1])))
await as(ali.id, async () => {
  const shelves = await q(`select name from shelves`)
  check(`ali sadece herkese açık rafı görüyor (${shelves.map(s => s.name)})`, shelves.length === 1 && shelves[0].name === 'İran Edebiyatı')
  check('gizli rafın içeriği görünmüyor', (await q(`select * from shelf_items where shelf_id=$1`, [shelfPriv])).length === 0)
  check('açık rafın içeriği görünüyor', (await q(`select * from shelf_items where shelf_id=$1`, [shelfPub])).length === 1)
})
await as(sara.id, async () => {
  await q(`delete from works where id=$1`, [b1]).catch(() => {})
  check('kullanıcı katalogdan eser silemez', (await q(`select 1 from works where id=$1`, [b1])).length === 1)
})

// Akışta paylaş
await as(sara.id, async () => {
  const [e] = await q(`select id from library_entries where work_id=$1`, [b1])
  await q(`insert into posts (body, work_id, entry_id) values (null, $1, $2)`, [b1, e.id])
  check('bitirince akışa paylaşım (yorumsuz) oluşturuldu', (await q(`select 1 from posts where entry_id=$1`, [e.id])).length === 1)
})
await as(sara.id, async () => {
  await q(`insert into storage.objects (bucket_id, name) values ('work-covers', $1)`, [sara.id + '/x.webp'])
  check('elle eklenen kapak kendi klasörüne yüklendi', true)
})

// ================= Adım 5 =================
console.log('--- Adım 5')
const [deniz] = await q(`insert into auth.users (email, raw_user_meta_data) values ('deniz@x.com', '{"username":"deniz"}') returning id`)
const notifs = async (uid) => as(uid, () => q(`select kind, actor_id, emoji, post_id, comment_id from notifications order by created_at`))
await q(`delete from notifications`)

// Takip bildirimleri: ali gizli -> istek; onay -> follow_accepted; sara herkese açık -> follow
await as(deniz.id, () => q(`insert into follows (follower_id, following_id) values ($1, $2), ($1, $3)`, [deniz.id, ali.id, sara.id]))
check('gizli hesaba takip -> follow_request bildirimi', (await notifs(ali.id)).some(n => n.kind === 'follow_request' && n.actor_id === deniz.id))
check('açık hesaba takip -> follow bildirimi', (await notifs(sara.id)).some(n => n.kind === 'follow' && n.actor_id === deniz.id))
await as(ali.id, () => q(`update follows set status='accepted' where follower_id=$1 and following_id=$2`, [deniz.id, ali.id]))
check('onaylanınca istek bildirimi silindi', !(await notifs(ali.id)).some(n => n.kind === 'follow_request' && n.actor_id === deniz.id))
check('takipçiye follow_accepted', (await notifs(deniz.id)).some(n => n.kind === 'follow_accepted'))
await expectFail('bildirim elle oluşturulamaz', () => as(deniz.id, () => q(`insert into notifications (user_id, actor_id, kind) values ($1, $1, 'follow')`, [sara.id])))

// Paylaşım türleri
const p1 = await as(sara.id, async () => (await q(`select create_post(body => 'Bu hafta @ali ve @DENIZ ile okuma kulübü! @yok_boyle_biri', work_id => $1) as id`, [b1]))[0].id)
check('@bahsetme bildirimleri (büyük/küçük harf duyarsız)', (await notifs(ali.id)).some(n => n.kind === 'mention' && n.post_id === p1) && (await notifs(deniz.id)).some(n => n.kind === 'mention'))
const quote = await as(sara.id, async () => (await q(`select create_post(quote_text => 'من در این دنیای پست پر از فقر و مسکنت…', quote_page => 12, work_id => $1) as id`, [b1]))[0].id)
await expectFail('eser olmadan alıntı olmaz', () => as(sara.id, () => q(`select create_post(quote_text => 'x')`)))
await expectFail('tek seçenekli anket olmaz', () => as(sara.id, () => q(`select create_post(body => 'x', poll_options => array['a'])`)))
const poll = await as(sara.id, async () => (await q(`select create_post(body => 'Sırada hangisi?', poll_options => array['Tutunamayanlar', ' ', 'Suç ve Ceza', 'Bir Ayrılık'], poll_hours => 48) as id`))[0].id)
const opts = await as(sara.id, () => q(`select id, label from poll_options where post_id=$1 order by position`, [poll]))
check(`anket: boş seçenek atıldı (${opts.map(o => o.label).join(' / ')})`, opts.length === 3)

// Oy verme
await as(deniz.id, () => q(`insert into poll_votes (post_id, option_id) values ($1, $2)`, [poll, opts[0].id]))
await expectFail('ikinci oy verilemez', () => as(deniz.id, () => q(`insert into poll_votes (post_id, option_id) values ($1, $2)`, [poll, opts[1].id])))
await as(deniz.id, () => q(`update poll_votes set option_id=$2 where post_id=$1`, [poll, opts[1].id]))
const otherPoll = await as(ali.id, async () => (await q(`select create_post(body => 'x', poll_options => array['a','b']) as id`))[0].id)
const [otherOpt] = await q(`select id from poll_options where post_id=$1 limit 1`, [otherPoll])
await expectFail('başka anketin seçeneğine oy verilemez', () => as(ali.id, () => q(`insert into poll_votes (post_id, option_id) values ($1, $2)`, [poll, otherOpt.id])))
await q(`update posts set poll_ends_at = now() - interval '1 minute' where id=$1`, [poll])
await expectFail('süresi biten ankete oy verilemez', () => as(ali.id, () => q(`insert into poll_votes (post_id, option_id) values ($1, $2)`, [poll, opts[0].id])))

// Tepkiler
await as(deniz.id, () => q(`insert into post_reactions (post_id, emoji) values ($1, '🔥')`, [p1]))
await as(deniz.id, () => q(`update post_reactions set emoji='😂' where post_id=$1`, [p1]))
const reactN = (await notifs(sara.id)).filter(n => n.kind === 'reaction' && n.post_id === p1)
check(`tepki değişince tek bildirim (${reactN.map(n => n.emoji)})`, reactN.length === 1 && reactN[0].emoji === '😂')
await expectFail('listede olmayan emoji reddedildi', () => as(ali.id, () => q(`insert into post_reactions (post_id, emoji) values ($1, '💩')`, [p1])))

// Yorum ve yanıtlar
const c1 = await as(ali.id, async () => (await q(`insert into post_comments (post_id, body) values ($1, 'Ben de varım!') returning id`, [p1]))[0].id)
const r1 = await as(deniz.id, async () => (await q(`insert into post_comments (post_id, body, parent_id) values ($1, 'Harika @ali', $2) returning id`, [p1, c1]))[0].id)
const r2 = await as(sara.id, async () => (await q(`insert into post_comments (post_id, body, parent_id) values ($1, 'Yanıta yanıt', $2) returning id, parent_id`, [p1, r1]))[0])
check('yanıta yanıt ana yorumun altına düştü', r2.parent_id === c1)
const aliN = await notifs(ali.id)
check('yorum sahibine reply bildirimi (mention ile çift bildirim yok)', aliN.filter(n => n.comment_id === r1).length === 1 && aliN.find(n => n.comment_id === r1).kind === 'reply')
check('paylaşım sahibine comment bildirimi', (await notifs(sara.id)).some(n => n.kind === 'comment' && n.comment_id === r1))
check('kendi paylaşımına yorumda kendine bildirim yok', !(await notifs(sara.id)).some(n => n.comment_id === r2.id && n.kind === 'comment'))

// Yeniden paylaşım
const rp = await as(deniz.id, async () => (await q(`select create_post(repost_of => $1) as id`, [p1]))[0].id)
check('yeniden paylaşım bildirimi', (await notifs(sara.id)).some(n => n.kind === 'repost' && n.post_id === rp))
const aliPost = await as(ali.id, async () => (await q(`select create_post(body => 'Gizli hesaptan') as id`))[0].id)
await expectFail('gizli hesabın paylaşımı (takipçi bile olsa) yeniden paylaşılamaz', () => as(deniz.id, () => q(`select create_post(repost_of => $1)`, [aliPost])))
await expectFail('görülemeyen paylaşım yeniden paylaşılamaz', () => as(ali2.id, () => q(`select create_post(repost_of => $1)`, [aliPost])))

// Gizlilik: gizli hesapta bahsedilen yabancıya bildirim gitmez
await as(ali.id, () => q(`select create_post(body => 'merhaba @ali1')`))
check('gizli paylaşımda takipçi olmayana bahsetme bildirimi gitmedi', !(await notifs(ali2.id)).some(n => n.kind === 'mention'))

// Akış
await as(deniz.id, async () => {
  const feed = (await q(`select t.j as j from get_posts('following') t(j)`)).map(r => r.j)
  const first = feed[0]
  check(`deniz akışı: ${feed.length} paylaşım, en yeni ilk`, feed.length >= 5 && feed.every((p, i) => i === 0 || feed[i - 1].created_at >= p.created_at))
  const rpost = feed.find(p => p.id === rp)
  check('yeniden paylaşım orijinaliyle geldi', rpost.repost?.id === p1 && rpost.repost.author.username === 'sara.k')
  const orig = feed.find(p => p.id === p1)
  check(`tepki/yorum/repost sayıları (${JSON.stringify(orig.reactions)}, ${orig.comment_count}, ${orig.repost_count})`, orig.reactions['😂'] === 1 && orig.my_reaction === '😂' && orig.comment_count === 3 && orig.repost_count === 1 && orig.reposted_by_me)
  const pl = feed.find(p => p.id === poll)
  check(`anket sonuçları ve benim oyum`, pl.poll.options.length === 3 && pl.poll.my_vote === opts[1].id && pl.poll.options[1].votes === 1)
  const qt = feed.find(p => p.id === quote)
  check('alıntı + eser bilgisi', qt.quote_text.startsWith('من') && qt.quote_page === 12 && qt.work.title === 'Kör Baykuş' && qt.work.search_text === undefined)
  check('ilk sayfa sonrası sayfalama', (await q(`select * from get_posts('following', before => $1::timestamptz)`, [feed[1].created_at])).length === feed.length - 2)
})
await as(ali2.id, async () => {
  const ex = (await q(`select t.j as j from get_posts('explore') t(j)`)).map(r => r.j)
  check(`keşfet: sadece herkese açık hesaplar, repost yok (${ex.length})`, ex.length > 0 && ex.every(p => !p.author.is_private && !p.repost_of))
  check('gizli hesabın tek paylaşımı görünmüyor', (await q(`select * from get_posts('post', $1)`, [aliPost])).length === 0)
  check('gizli hesabın profil akışı boş', (await q(`select * from get_posts('user', $1)`, [ali.id])).length === 0)
})

// Bildirim okundu
await as(sara.id, async () => {
  await q(`update notifications set read_at = now()`)
  check('bildirimler okundu işaretlendi', (await q(`select count(*)::int c from notifications where read_at is null`))[0].c === 0)
})
await expectFail('bildirimin türü değiştirilemez', () => as(sara.id, () => q(`update notifications set kind='follow'`)))

// Öneriler
await as(ali2.id, async () => {
  await q(`insert into library_entries (work_id, status, rating) values ($1, 'completed', 9)`, [b1])
  const sug = (await q(`select t.j as j from suggest_users(5) t(j)`)).map(r => r.j)
  console.log('  öneriler:', sug.map(s => `${s.profile.username}(${s.shared}: ${s.shared_titles.join(', ')})`).join(' · '))
  check('ortak eseri olan sara ilk sırada, gizli ali önerilmiyor, kendim yokum', sug[0]?.profile.username === 'sara.k' && sug[0].shared === 1 && !sug.some(s => s.profile.username === 'ali' || s.profile.username === 'ali1'))
})

// ================= Adım 6 =================
console.log('--- Adım 6')
const [ece] = await q(`insert into auth.users (email, raw_user_meta_data) values ('ece@x.com', '{"username":"ece"}') returning id`)
const convs = async (uid) => as(uid, async () => (await q(`select t.j as j from my_conversations() t(j)`)).map(r => r.j))

// Mesaj istekleri: deniz -> ece (ece deniz'i takip etmiyor) = istek; sara -> deniz (deniz sara'yı takip ediyor) = doğrudan
const dmReq = await as(deniz.id, async () => (await q(`select start_direct_conversation($1) as c`, [ece.id]))[0].c)
const dmOk = await as(sara.id, async () => (await q(`select start_direct_conversation($1) as c`, [deniz.id]))[0].c)
check('takip etmeyen kişiye mesaj -> istek', (await convs(ece.id)).find(c => c.id === dmReq)?.my_status === 'request')
check('takip edene mesaj -> doğrudan', (await convs(deniz.id)).find(c => c.id === dmOk)?.my_status === 'active')
await as(deniz.id, () => q(`insert into messages (conversation_id, body) values ($1, '  Merhaba! Kitap kulübüne katılır mısın?  ')`, [dmReq]))
const [reqView] = (await convs(ece.id)).filter(c => c.id === dmReq)
check(`istek kutusunda önizleme + okunmamış (${reqView.unread}) ve boşluklar kırpıldı`, reqView.unread === 1 && reqView.last_message.body === 'Merhaba! Kitap kulübüne katılır mısın?')
await expectFail('istek kabul edilmeden cevap yazılamaz', () => as(ece.id, () => q(`insert into messages (conversation_id, body) values ($1, 'x')`, [dmReq])))
await as(ece.id, () => q(`select answer_conversation_request($1, true)`, [dmReq]))
await as(ece.id, () => q(`insert into messages (conversation_id, body) values ($1, 'Tabii!')`, [dmReq]))
check('kabul sonrası mesaj gönderildi, okunmamış sıfırlandı', (await convs(ece.id)).find(c => c.id === dmReq).unread === 0)
const dmDecl = await as(ali2.id, async () => (await q(`select start_direct_conversation($1) as c`, [ece.id]))[0].c)
await as(ece.id, () => q(`select answer_conversation_request($1, false)`, [dmDecl]))
check('reddedilen istek tamamen silindi', (await q(`select 1 from conversations where id=$1`, [dmDecl])).length === 0)

// Yanıt, tepki, düzenleme, geri alma
const [m1] = await as(deniz.id, () => q(`select id from messages where conversation_id=$1 and sender_id=$2`, [dmReq, deniz.id]))
const [m2] = await as(ece.id, () => q(`insert into messages (conversation_id, body, reply_to) values ($1, 'Hangi kitap?', $2) returning id`, [dmReq, m1.id]))
await expectFail('başka sohbetteki mesaja yanıt verilemez', () => as(sara.id, () => q(`insert into messages (conversation_id, body, reply_to) values ($1, 'x', $2)`, [dmOk, m1.id])))
await as(deniz.id, () => q(`insert into message_reactions (message_id, emoji) values ($1, '👍')`, [m2.id]))
await expectFail('üye olmayan mesaja tepki veremez', () => as(sara.id, () => q(`insert into message_reactions (message_id, emoji) values ($1, '❤️')`, [m2.id])))
await as(ece.id, () => q(`update messages set body='Hangi kitabı okuyoruz?' where id=$1`, [m2.id]))
const [edited] = await q(`select body, edited_at from messages where id=$1`, [m2.id])
check('düzenlenen mesajda edited_at doldu', edited.body === 'Hangi kitabı okuyoruz?' && edited.edited_at)
await expectFail('başkasının mesajı düzenlenemez', async () => {
  const r = await as(deniz.id, () => q(`update messages set body='hack' where id=$1 returning id`, [m2.id]))
  if (!r.length) throw new Error('0 satır (RLS)')
})
await expectFail('mesaj başka sohbete taşınamaz', () => as(ece.id, () => q(`update messages set conversation_id=$2 where id=$1`, [m2.id, dmOk])))
await as(ece.id, () => q(`update messages set deleted_at = '2000-01-01' where id=$1`, [m2.id]))
const [uns] = await q(`select body, deleted_at from messages where id=$1`, [m2.id])
check('geri alınan mesajın içeriği silindi, zaman sunucudan', uns.body === null && new Date(uns.deleted_at).getFullYear() > 2020)
await expectFail('geri alınan mesaj düzenlenemez', () => as(ece.id, () => q(`update messages set body='x' where id=$1`, [m2.id])))

// Eser / paylaşım gönderme
await as(deniz.id, () => q(`insert into messages (conversation_id, work_id) values ($1, $2)`, [dmReq, b1]))
await as(deniz.id, () => q(`insert into messages (conversation_id, post_id) values ($1, $2)`, [dmReq, p1]))
await expectFail('görülemeyen paylaşım sohbete gönderilemez', () => as(ece.id, () => q(`insert into messages (conversation_id, post_id) values ($1, $2)`, [dmReq, aliPost])))
await expectFail('boş mesaj gönderilemez', () => as(ece.id, () => q(`insert into messages (conversation_id, body) values ($1, '   ')`, [dmReq])))

// Gruplar
const grp = await as(sara.id, async () => (await q(`select create_group('Kitap Kulübü 📚', array[$1::uuid, $2::uuid]) as c`, [deniz.id, ece.id]))[0].c)
const gm = await q(`select user_id, role, status from conversation_members where conversation_id=$1`, [grp])
check(`grup: sahip sara, deniz aktif (takip ediyor), ece davetli (${gm.map(m => m.role + '/' + m.status).join(', ')})`,
  gm.find(m => m.user_id === sara.id).role === 'owner' && gm.find(m => m.user_id === deniz.id).status === 'active' && gm.find(m => m.user_id === ece.id).status === 'request')
await expectFail('üye olmayan grubu yeniden adlandıramaz', () => as(ali2.id, () => q(`select rename_group($1, 'x')`, [grp])))
await expectFail('sıradan üye üye ekleyemez', () => as(deniz.id, () => q(`select add_group_members($1, array[$2::uuid])`, [grp, ali2.id])))
await as(sara.id, () => q(`select set_group_admin($1, $2, true)`, [grp, deniz.id]))
await as(deniz.id, async () => { await q(`select add_group_members($1, array[$2::uuid])`, [grp, ali2.id]); await q(`select rename_group($1, 'Pazar Okumaları')`, [grp]) })
check('yönetici üye ekledi ve adı değiştirdi', (await q(`select title from conversations where id=$1`, [grp]))[0].title === 'Pazar Okumaları')
await expectFail('sahip gruptan çıkarılamaz', () => as(deniz.id, () => q(`select remove_group_member($1, $2)`, [grp, sara.id])))
await as(sara.id, () => q(`select remove_group_member($1, $2)`, [grp, sara.id]))
check('sahip ayrılınca yönetici sahip oldu', (await q(`select role from conversation_members where conversation_id=$1 and user_id=$2`, [grp, deniz.id]))[0].role === 'owner')
await as(deniz.id, () => q(`insert into messages (conversation_id, body) values ($1, 'Pazar 15:00?')`, [grp]))
check('ayrılan sara grubun mesajlarını artık göremiyor', (await as(sara.id, () => q(`select 1 from messages where conversation_id=$1`, [grp]))).length === 0)
check('kalan üye görüyor', (await as(deniz.id, () => q(`select 1 from messages where conversation_id=$1`, [grp]))).length === 1)
await as(sara.id, async () => check('ayrılan üye grup listesinde yok', !(await convs(sara.id)).some(c => c.id === grp)))

// Eser tartışma odaları
const room = await as(ece.id, async () => (await q(`select open_work_room($1) as c`, [b1]))[0].c)
const room2 = await as(ali2.id, async () => (await q(`select open_work_room($1) as c`, [b1]))[0].c)
check('aynı eser için tek oda', room === room2)
await as(ali2.id, () => q(`insert into messages (conversation_id, body) values ($1, 'Sonu hakkında ne düşündünüz?')`, [room]))
check('odaya katılan mesajı görüyor', (await as(ece.id, () => q(`select 1 from messages where conversation_id=$1`, [room]))).length === 1)
check('katılmayan göremez', (await as(sara.id, () => q(`select 1 from messages where conversation_id=$1`, [room]))).length === 0)
await as(sara.id, async () => {
  const [{ i }] = await q(`select work_room_info($1) as i`, [b1])
  check(`oda bilgisi: ${i.members} üye, katılmadım`, i.members === 2 && i.joined === false)
})
await as(ece.id, () => q(`select leave_room($1)`, [room]))
check('odadan ayrıldı', !(await convs(ece.id)).some(c => c.id === room))

// Okundu bilgisi ve sessize alma
await as(deniz.id, () => q(`update conversation_members set last_read_at = now(), muted = true where conversation_id=$1 and user_id=$2`, [dmReq, deniz.id]))
await expectFail('kendi rolünü yükseltemez', () => as(deniz.id, () => q(`update conversation_members set role='owner' where conversation_id=$1 and user_id=$2`, [dmReq, deniz.id])))
await expectFail('istek durumunu kendisi değiştiremez', () => as(ece.id, () => q(`update conversation_members set status='active' where conversation_id=$1`, [grp])))
const dview = (await convs(deniz.id)).find(c => c.id === dmReq)
check(`deniz: sessize alındı, okunmamış 0, karşı tarafın okundu bilgisi görünüyor`, dview.muted && dview.unread === 0 && dview.members.find(m => m.id === ece.id).last_read_at)

// ================= Adım 7 =================
console.log('--- Adım 7')
const [ach] = await q(`select count(*)::int as n, count(*) filter (where hidden)::int as h from achievements`)
check(`katalog: ${ach.n} başarım (${ach.h} gizli)`, ach.n >= 50 && ach.h >= 10)
const [kaan] = await q(`insert into auth.users (email, raw_user_meta_data) values ('kaan@x.com', '{"username":"kaan"}') returning id`)
const checkAch = (uid) => as(uid, async () => (await q(`select t.j as j from check_achievements() t(j)`)).map(r => r.j))
check('hiçbir şey yokken başarım yok', (await checkAch(kaan.id)).length === 0)

// Kitap okuyalım: 1200 sayfalık, 1850'den, Farsça, Türkçe çeviriden
const brickId = await as(kaan.id, async () => (await q(`select upsert_external_work($1) as id`, [{ type: 'book', title: 'Uzun Bir Roman', creators: ['X'], year: 1750, original_language: 'fa', page_count: 1200, source: 'openlibrary', external_id: 'OLBRICK' }]))[0].id)
await as(kaan.id, () => q(`insert into library_entries (work_id, status, rating, read_language, review) values ($1, 'completed', 2, 'tr', 'Çok uzundu ama ||sonunda kahraman ölüyor|| ve bu kadar sayfa buna değmezdi bence, gerçekten uzun bir yolculuktu.')`, [brickId]))
const got = (await checkAch(kaan.id)).map(a => a.id)
console.log('  kazanılan:', got.join(', '))
for (const id of ['books_1', 'brick', 'time_traveler', 'spoiler_ninja', 'first_review', 'original_foreign'].slice(0, 5)) check(`kazanıldı: ${id}`, got.includes(id))
check('kendi dilinde değil, çeviriden okudu -> original_foreign yok', !got.includes('original_foreign'))
check('tekrar kontrol edince aynı başarım tekrar verilmez', (await checkAch(kaan.id)).length === 0)
const achN = await as(kaan.id, () => q(`select achievement_id from notifications where kind = 'achievement'`))
check(`başarım bildirimleri (${achN.length})`, achN.length === got.length)

// Gece Kuşu: saat dilimine göre
await q(`update profiles set timezone = 'Mars/Olympus' where id=$1`, [kaan.id])
check('geçersiz saat dilimi yok sayıldı', (await q(`select timezone from profiles where id=$1`, [kaan.id]))[0].timezone === null)
await q(`update profiles set timezone = 'Asia/Tehran' where id=$1`, [kaan.id])
// Testin saatine bağlı kalmasın: önceki bitirmeleri öğlene çek, erken kazanılmış Gece Kuşu'nu sil
await q(`update library_entries set completed_at = date_trunc('day', completed_at) + interval '9 hours' where user_id=$1 and completed_at is not null`, [kaan.id])
await q(`delete from user_achievements where user_id=$1 and achievement_id='night_owl'`, [kaan.id])
const nightWork = await as(kaan.id, async () => (await q(`select upsert_external_work($1) as id`, [{ type: 'movie', title: 'Gece Filmi', creators: ['Y'], year: 2020, source: 'tmdb', external_id: 'movie:1' }]))[0].id)
await as(kaan.id, () => q(`insert into library_entries (work_id, status) values ($1, 'completed')`, [nightWork]))
await q(`update library_entries set completed_at = '2026-11-30T23:30:00Z' where work_id=$1 and user_id=$2`, [nightWork, kaan.id]) // Tahran'da 03:00
check('Tahran saatiyle 03:00 -> Gece Kuşu', (await checkAch(kaan.id)).some(a => a.id === 'night_owl'))
const importWork = await as(kaan.id, async () => (await q(`select upsert_external_work($1) as id`, [{ type: 'movie', title: 'Eski Film', creators: ['Z'], year: 1999, source: 'tmdb', external_id: 'movie:2' }]))[0].id)
await as(kaan.id, () => q(`insert into library_entries (work_id, status, finished_at) values ($1, 'completed', '2015-05-05')`, [importWork]))
check('geçmiş tarihli (içe aktarılan) kayıtta completed_at boş', (await q(`select completed_at from library_entries where work_id=$1 and user_id=$2`, [importWork, kaan.id]))[0].completed_at === null)

// Profil listesi: ilerleme, gizlilik, nadirlik
await as(sara.id, async () => {
  const list = (await q(`select t.j as j from achievements_for($1) t(j)`, [kaan.id])).map(r => r.j)
  const books10 = list.find(a => a.id === 'books_10')
  const dreamer = list.find(a => a.id === 'dreamer')
  const brick = list.find(a => a.id === 'brick')
  check(`books_10 ilerlemesi görünür (${books10.progress}/${books10.target})`, books10.progress === 1 && !books10.earned_at)
  check('kazanılmamış gizli başarımın ilerlemesi gizli', dreamer.progress === null && dreamer.hidden)
  check(`kazanılan başarımda nadirlik (%${brick.rarity})`, brick.earned_at && brick.rarity > 0)
})
await q(`update profiles set is_private = true where id=$1`, [kaan.id])
await as(sara.id, async () => check('gizli hesabın başarımları görünmez', (await q(`select * from achievements_for($1)`, [kaan.id])).length === 0))
await as(sara.id, async () => check('başkasının ölçümleri doğrudan okunamaz', await q(`select achievement_metrics($1)`, [kaan.id]).then(() => false, () => true)))

// Paylaşım
const achPost = await as(kaan.id, async () => (await q(`select create_post(achievement_id => 'brick') as id`))[0].id)
const [ap] = await as(kaan.id, () => q(`select t.j as j from get_posts('post', $1) t(j)`, [achPost]))
check(`başarım paylaşımı akışta (${ap.j.achievement?.icon} ${ap.j.achievement?.id})`, ap.j.achievement?.id === 'brick')
await expectFail('kazanılmamış başarım paylaşılamaz', () => as(kaan.id, () => q(`select create_post(achievement_id => 'books_500')`)))
await expectFail('kullanıcı kendine başarım ekleyemez', () => as(kaan.id, () => q(`insert into user_achievements (user_id, achievement_id) values ($1, 'books_500')`, [kaan.id])))

// Sosyal: grup kurmak + oda buzkıran (önceki adımlardaki veriler)
const saraGot = (await checkAch(sara.id)).map(a => a.id)
const aliGot = (await checkAch(ali2.id)).map(a => a.id)
console.log('  sara:', saraGot.join(', '), '| ali1:', aliGot.join(', '))
check('sara: Kitap Kulübü (grup kurdu) ve ilk paylaşım', saraGot.includes('book_club') && saraGot.includes('first_post'))
check('ali1: tartışma odasında ilk mesaj -> Buzkıran', aliGot.includes('icebreaker'))

// ================= Kişiselleştirme ve puan dükkanı =================
console.log('--- Puan dükkanı')
const TR_REVIEW = `Sabahattin Ali bu romanda yalnızlığı, sevgiyi ve iletişimsizliği öyle sade bir dille anlatıyor ki her sayfada
kendimden bir parça buldum. Raif Efendi'nin sessiz hayatının ardında saklanan tutkulu genç adamı keşfetmek beni derinden
etkiledi. Berlin sahneleri canlı, Maria Puder unutulmaz bir karakter. Kitabın sonunda hissettiğim hüzün günlerce peşimi
bırakmadı. Kesinlikle herkesin en az bir kez okuması gereken, kısa ama son derece güçlü bir eser olduğunu düşünüyorum.`
const FA_REVIEW = `بوف کور یکی از تاریک‌ترین و عجیب‌ترین رمان‌هایی است که تا امروز خوانده‌ام. صادق هدایت با زبانی شاعرانه و کابوس‌وار
مرز میان رویا و واقعیت را از بین می‌برد. راوی تنها در اتاقش نقاشی می‌کشد و گذشته و حال در ذهنش درهم می‌آمیزند. تصاویر تکرارشونده
مثل پیرمرد خنزرپنزری و زن اثیری خواننده را در دایره‌ای بسته گرفتار می‌کنند. این کتاب را باید آهسته خواند و چند بار به آن برگشت تا لایه‌های
پنهانش آشکار شود. به نظرم شاهکار ادبیات مدرن فارسی است.`
const q1 = async (t) => (await q(`select review_quality($1) as r`, [t]))[0].r
for (const [label, text, expect] of [
  ['Türkçe gerçek inceleme', TR_REVIEW, true],
  ['Farsça gerçek inceleme', FA_REVIEW, true],
  ['49 kelime', TR_REVIEW.split(/\s+/).slice(0, 49).join(' '), false],
  ['tekrar: "çok güzel" x30', 'çok güzel '.repeat(30), false],
  ['tekrar: aynı cümle 6 kez', 'Bu kitabı çok sevdim ve herkese tavsiye ederim gerçekten harika. '.repeat(6), false],
  ['anlamsız klavye', Array.from({ length: 60 }, (_, i) => 'qwrt sdfg zxcv bnml prst kltr wxyz ghjk'.split(' ')[i % 8] + i % 7).join(' '), false],
  ['uzatılmış harfler', TR_REVIEW.replace(/güzel|derinden|sade/g, 'süüüüper'), true],
  ['bağlantı + bahsetme ile şişirme', '@ali '.repeat(40) + 'https://x.com/a '.repeat(20) + 'harika kitap', false]
]) {
  const r = await q1(text)
  check(`kalite: ${label} -> ${r.ok ? 'geçti' : r.reason} (${r.words} kelime, ${r.unique} tekil)`, r.ok === expect)
}

const [pl] = await q(`insert into auth.users (email, raw_user_meta_data) values ('puan@x.com', '{"username":"puanci"}') returning id`)
const points = () => as(pl.id, async () => (await q(`select my_points() as p`))[0].p)
const mkWork = (i) => as(pl.id, async () => (await q(`select upsert_external_work($1) as id`, [{ type: 'book', title: 'Kitap ' + i, creators: ['Y'], source: 'openlibrary', external_id: 'PTS' + i }]))[0].id)
const pw1 = await mkWork(1), pw2 = await mkWork(2), pw3 = await mkWork(3)

await as(pl.id, () => q(`insert into library_entries (work_id, status, review) values ($1, 'planned', $2)`, [pw1, TR_REVIEW]))
check('okunmamış (listede) esere inceleme puan getirmez', (await points()).balance === 0)
await as(pl.id, () => q(`update library_entries set status='completed' where work_id=$1`, [pw1]))
check('bitirince +100 puan', (await points()).balance === 100)
await as(pl.id, () => q(`update library_entries set review = $2 where work_id=$1`, [pw1, TR_REVIEW + ' Ek olarak tekrar okudum.']))
check('aynı eserin incelemesini düzenlemek tekrar puan vermez', (await points()).balance === 100)
await as(pl.id, () => q(`insert into library_entries (work_id, status, review) values ($1, 'completed', $2)`, [pw2, TR_REVIEW.split('').reverse().join('') && TR_REVIEW.replace('Sabahattin Ali', 'Yazar')]))
check('aynı metni (bir kelimesi değiştirilmiş) başka esere kopyalamak puan vermez', (await points()).balance === 100)
await as(sara.id, () => q(`insert into library_entries (work_id, status, review) values ($1, 'completed', $2)`, [pw1, TR_REVIEW.replace('Maria Puder', 'Maria')]))
check('başkasının aynı esere yazdığı incelemeyi kopyalayan puan alamaz', (await as(sara.id, async () => (await q(`select my_points() as p`))[0].p)).balance === 0)
await as(pl.id, () => q(`insert into library_entries (work_id, status, review) values ($1, 'completed', $2)`, [pw3, FA_REVIEW]))
check('farklı esere farklı inceleme +100 (toplam 200)', (await points()).balance === 200)
await as(pl.id, () => q(`delete from library_entries where work_id=$1`, [pw3]))
await as(pl.id, () => q(`insert into library_entries (work_id, status, review) values ($1, 'completed', $2)`, [pw3, FA_REVIEW + ' دوباره خواندم و باز هم لذت بردم از این شاهکار.']))
check('sil-yeniden ekle ile aynı esere tekrar puan alınamaz', (await points()).balance === 200)
await expectFail('puan elle eklenemez', () => as(pl.id, () => q(`insert into point_events (user_id, kind, amount) values ($1, 'review', 99999)`, [pl.id])))

// Günlük sınır
await q(`insert into point_events (user_id, kind, amount, work_id, text_hash)
         select $1, 'review', 100, null, 'h' || g from generate_series(1, 8) g`, [pl.id])
const pw4 = await mkWork(4)
const UNIQUE_REVIEW = TR_REVIEW.replace('Berlin sahneleri canlı', 'Kitabın Berlin bölümleri bambaşka bir atmosfer yaratıyor ve okurken müzik dinliyormuş gibi hissettim')
await as(pl.id, () => q(`insert into library_entries (work_id, status, review) values ($1, 'completed', $2)`, [pw4, UNIQUE_REVIEW]))
check(`günde 10 inceleme ödülü sınırı (bugün: ${(await points()).reviews_today})`, (await points()).reviews_today === 10 && (await points()).balance === 1000)

// Dükkân
await expectFail('yetersiz puanla efsanevi alınamaz', () => as(pl.id, () => q(`select buy_item('starlit')`)))
await expectFail('1000 puanla 1500 puanlık ürün alınamaz', () => as(pl.id, () => q(`select buy_item('istanbul')`)))
const bought = await as(pl.id, async () => (await q(`select buy_item('aurora') as r`))[0].r)
check(`Kuzey Işıkları (800) satın alındı, kalan ${bought.balance}`, bought.balance === 200 && (await points()).balance === 200)
await expectFail('aynı ürün iki kez alınamaz', () => as(pl.id, () => q(`select buy_item('aurora')`)))
await expectFail('olmayan ürün', () => as(pl.id, () => q(`select buy_item('yok')`)))
await as(pl.id, () => q(`update profiles set profile_wallpaper='aurora', app_wallpaper='aurora', ui_theme='paper', ui_scale='lg' where id=$1`, [pl.id]))
check('sahip olunan duvar kağıdı ve tema kaydedildi', (await q(`select profile_wallpaper, ui_theme from profiles where id=$1`, [pl.id]))[0].ui_theme === 'paper')
await expectFail('sahip olunmayan duvar kağıdı kullanılamaz', () => as(pl.id, () => q(`update profiles set profile_wallpaper='nebula' where id=$1`, [pl.id])))
await expectFail('geçersiz tema reddedildi', () => as(pl.id, () => q(`update profiles set ui_theme='hacker' where id=$1`, [pl.id])))
await as(sara.id, async () => check('başkasının duvar kağıdı profilinde görünür', (await q(`select profile_wallpaper from profiles where id=$1`, [pl.id]))[0].profile_wallpaper === 'aurora'))
await as(sara.id, async () => check('başkasının puan geçmişi görünmez', (await q(`select * from point_events where user_id=$1`, [pl.id])).length === 0))

// ================= Güvenlik =================
console.log('--- Güvenlik')
const [atk] = await q(`insert into auth.users (email, raw_user_meta_data) values ('atk@x.com', '{"username":"saldirgan"}') returning id`)
const [vic] = await q(`insert into auth.users (email, raw_user_meta_data) values ('vic@x.com', '{"username":"kurban"}') returning id`)
const rowsOrThrow = async (p) => { const r = await p; if (!r.length) throw new Error('0 satır'); return r }

await expectFail('başkası adına sahte bildirim (rpc notify) kapalı', () => as(atk.id, () => q(`select notify($1, $2, 'follow')`, [vic.id, vic.id])))
await expectFail('takip ilişkisi sorgulama (rpc can_view_user_as) kapalı', () => as(atk.id, () => q(`select can_view_user_as($1, $2)`, [vic.id, atk.id])))
await expectFail('başkasının ölçümleri (rpc achievement_metrics) kapalı', () => as(atk.id, () => q(`select achievement_metrics($1)`, [vic.id])))
await expectFail('giriş yapmadan fonksiyon çağrılamaz (check_achievements)', async () => {
  await db.exec(`select set_config('request.jwt.claim.sub', '', false); set role anon`)
  try { await q(`select * from check_achievements()`) } finally { await db.exec('reset role') }
})
await db.exec(`select set_config('request.jwt.claim.sub', '', false); set role anon`)
check('giriş yapmadan kullanıcı adı kontrolü hâlâ çalışıyor', (await q(`select is_username_available('yepyeni') as a`))[0].a === true)
await db.exec('reset role')

const [{ id: apost }] = await as(atk.id, () => q(`insert into posts (body, created_at) values ('merhaba', '2099-01-01') returning id, created_at`))
check('paylaşım tarihi sunucudan (2099 yazılamaz)', new Date((await q(`select created_at from posts where id=$1`, [apost]))[0].created_at).getFullYear() < 2099)
await expectFail('paylaşım tarihi sonradan değiştirilemez', () => as(atk.id, () => q(`update posts set created_at = '2099-01-01' where id=$1`, [apost])))
await expectFail('kazanılmamış başarım sonradan paylaşıma eklenemez', () => as(atk.id, () => q(`update posts set achievement_id = 'books_500' where id=$1`, [apost])))
await expectFail('yeniden paylaşım hedefi sonradan değiştirilemez', () => as(atk.id, () => q(`update posts set repost_of = $2 where id=$1`, [apost, aliPost])))
await as(atk.id, () => q(`update posts set body = 'düzenlendi' where id=$1`, [apost]))
check('paylaşım metni düzenlenebiliyor', (await q(`select body from posts where id=$1`, [apost]))[0].body === 'düzenlendi')

const atkWork = await as(atk.id, async () => (await q(`select upsert_external_work('{"type":"book","title":"X","source":"tmdb","external_id":"sec1","cover_url":"https://evil.example/pixel.gif"}') as id`))[0].id)
check('izleme pikseli kapak olarak kaydedilmedi', (await q(`select cover_url from works where id=$1`, [atkWork]))[0].cover_url === null)
const [manualBad] = await as(atk.id, () => q(`insert into works (type, title, cover_url, created_by) values ('book', 'Y', 'http://evil.example/x.png', $1) returning cover_url`, [atk.id]))
check('elle eklenen eserde yabancı kapak adresi atıldı (eser kapaksız kaydedildi)', manualBad.cover_url === null)
await expectFail('profil fotoğrafına yabancı adres yazılamaz', () => as(atk.id, () => q(`update profiles set avatar_url = 'https://evil.example/me.png' where id=$1`, [atk.id])))
await as(atk.id, () => q(`update profiles set avatar_url = 'https://abcd.supabase.co/storage/v1/object/public/avatars/x/avatar.webp' where id=$1`, [atk.id]))
check('kendi depolamamızdaki fotoğraf kabul edildi', true)
const [gu] = await q(`insert into auth.users (email, raw_user_meta_data) values ('g@x.com', '{"full_name":"G","avatar_url":"https://evil.example/p.png"}') returning id`)
check('Google kaydında yabancı fotoğraf atlandı, kayıt bozulmadı', (await q(`select avatar_url from profiles where id=$1`, [gu.id]))[0].avatar_url === null)

await expectFail('"Gece Kuşu" için bitirme saati elle yazılamaz', () => as(atk.id, () => q(`insert into library_entries (work_id, status, completed_at) values ($1, 'completed', '2026-01-01T01:00:00Z')`, [atkWork])))
await as(atk.id, () => q(`insert into library_entries (work_id, status, rating) values ($1, 'completed', 8)
                          on conflict (user_id, work_id) do update set status = excluded.status, rating = excluded.rating, user_id = excluded.user_id, work_id = excluded.work_id`, [atkWork]))
check('uygulamanın kaydetme yöntemi (upsert) hâlâ çalışıyor', (await q(`select rating from library_entries where work_id=$1 and user_id=$2`, [atkWork, atk.id]))[0].rating === 8)
await expectFail('tekrar sayısı şişirilemez (Déjà vu)', () => as(atk.id, () => q(`update library_entries set times_completed = 999 where work_id=$1`, [atkWork])))
await expectFail('profil oluşturulma tarihi değiştirilemez', () => as(atk.id, () => q(`update profiles set created_at = '2000-01-01' where id=$1`, [atk.id])))

// Spam
let sent = 0
await as(atk.id, async () => { try { for (let i = 0; i < 30; i++) { await q(`insert into posts (body) values ('spam ' || $1)`, [i]); sent++ } } catch { /* sınır */ } })
check(`dakikada en fazla 10 paylaşım (${sent + 1} gönderilebildi: 1 önceki + ${sent})`, sent + 1 === 10)
let msgs = 0
const spamConv = await as(atk.id, async () => (await q(`select start_direct_conversation($1) as c`, [vic.id]))[0].c)
await as(atk.id, async () => { try { for (let i = 0; i < 50; i++) { await q(`insert into messages (conversation_id, body) values ($1, 'spam')`, [spamConv]); msgs++ } } catch (e) { if (!String(e.message).includes('rate limit')) throw e } })
check(`dakikada en fazla 30 mesaj (${msgs})`, msgs === 30)
await expectFail('sınır aşılınca açık hata mesajı', () => as(atk.id, () => q(`insert into post_comments (post_id, body) select $1, 'x' from generate_series(1, 25)`, [apost])))

// Film/dizi kaynakları: Wikidata ve TVmaze (afişler Vikipedi/Commons ve TVmaze'den)
console.log('--- Wikidata / TVmaze')
const wdFilm = await as(vic.id, async () => (await q(`select upsert_external_work($1) as id`, [{ type: 'movie', title: 'Bir Ayrılık', original_title: 'جدایی نادر از سیمین',
  alt_titles: ['A Separation'], original_language: 'fa', creators: ['Asghar Farhadi'], year: 2011, source: 'wikidata', external_id: 'Q640561',
  cover_url: 'https://upload.wikimedia.org/wikipedia/en/4/41/A_Separation_%282011_film_poster%29.png' }]))[0].id)
const tvShow = await as(vic.id, async () => (await q(`select upsert_external_work($1) as id`, [{ type: 'series', title: 'Muhteşem Yüzyıl', alt_titles: [],
  original_language: 'tr', creators: [], year: 2011, episode_count: 139, source: 'tvmaze', external_id: '1234',
  cover_url: 'https://static.tvmaze.com/uploads/images/medium_portrait/1/1.jpg' }]))[0].id)
const commons = await as(vic.id, async () => (await q(`select upsert_external_work($1) as id`, [{ type: 'movie', title: 'Nosferatu', alt_titles: [], creators: [],
  source: 'wikidata', external_id: 'Q151895', cover_url: 'https://commons.wikimedia.org/wiki/Special:FilePath/Nosferatu.jpg?width=342' }]))[0].id)
const covers = await q(`select source::text, cover_url from works where id = any($1) order by source`, [[wdFilm, tvShow, commons]])
check(`Wikidata ve TVmaze eserleri afişleriyle eklendi (${covers.map((c) => c.source + ':' + (c.cover_url ? 'afiş' : 'YOK'))})`, covers.length === 3 && covers.every((c) => c.cover_url))
check('başka bir Commons sayfası kapak olarak kabul edilmez', !(await q(`select public.is_allowed_image_url('https://commons.wikimedia.org/wiki/User:x') as ok`))[0].ok)

// Kitaplarda yayınevi: dış kaynaktan gelir, boşsa sonradan tamamlanır, katalog aramasında bulunur
console.log('--- Yayınevi')
const dune = await as(vic.id, async () => (await q(`select upsert_external_work($1) as id`, [{ type: 'book', title: 'Dune', alt_titles: [], creators: ['Frank Herbert'],
  year: 1965, isbn13: '9786053754794', source: 'wikidata', external_id: 'Q190192' }]))[0].id)
const dune2 = await as(atk.id, async () => (await q(`select upsert_external_work($1) as id`, [{ type: 'book', title: 'Dune', alt_titles: [], creators: ['Frank Herbert'],
  isbn13: '9786053754794', publisher: '  İthaki Yayınları ', source: 'googlebooks', external_id: 'gb-dune-tr' }]))[0].id)
check('aynı ISBN tek eser, eksik yayınevi tamamlandı', dune === dune2 && (await q(`select publisher from works where id=$1`, [dune]))[0].publisher === 'İthaki Yayınları')
const byPub = await as(vic.id, async () => (await q(`select id from search_works('dune ithaki', 'book', 20)`)).map((r) => r.id))
check('katalog aramasında yayınevi de bulunur ("dune ithaki")', byPub.includes(dune))
const manualPub = await as(vic.id, async () => (await q(`insert into works (type, title, publisher, source, created_by) values ('book', 'Elle Kitap', 'Pegasus', 'manual', $1) returning id`, [vic.id]))[0].id)
await as(vic.id, () => q(`update works set publisher = 'Pegasus Yayınları' where id = $1`, [manualPub]))
check('elle eklenen kitabın yayınevini sahibi düzeltebilir', (await q(`select publisher from works where id=$1`, [manualPub]))[0].publisher === 'Pegasus Yayınları')
await as(atk.id, () => q(`update works set publisher = 'Sahte' where id = $1`, [dune]))
check('dış kaynaklı eserin yayınevini kimse değiştiremez', (await q(`select publisher from works where id=$1`, [dune]))[0].publisher === 'İthaki Yayınları')
check('Vikipedi küçük resim adresi (thumb.wikimedia.org) kapak olarak kabul edilir', (await q(`select public.is_allowed_image_url('https://thumb.wikimedia.org/wikipedia/commons/thumb/b/be/x.jpg/500px-x.jpg') as ok`))[0].ok)

// Alıntılar: profil sekmesi ve eserin alıntıları (gizli hesapların alıntıları sadece takipçilere)
console.log('--- Alıntılar')
await as(vic.id, () => q(`select create_post(null, $1, 'Korku zihin öldürücüdür.', 12)`, [dune]))
await as(ali.id, () => q(`select create_post(null, $1, 'Gizli hesabın alıntısı', 50)`, [dune]))
const vicQuotes = await as(atk.id, async () => (await q(`select t.j as j from get_posts('quotes', $1) t(j)`, [vic.id])).map((r) => r.j))
check('profilin alıntıları listeleniyor', vicQuotes.length === 1 && vicQuotes[0].quote_text === 'Korku zihin öldürücüdür.' && vicQuotes[0].quote_page === 12)
const wqAtk = await as(atk.id, async () => (await q(`select t.j as j from get_posts('work_quotes', $1) t(j)`, [dune])).map((r) => r.j.quote_text))
check(`eserin alıntıları; gizli hesabınki yabancıya görünmez (${wqAtk})`, wqAtk.includes('Korku zihin öldürücüdür.') && !wqAtk.includes('Gizli hesabın alıntısı'))
const wqSara = await as(sara.id, async () => (await q(`select t.j as j from get_posts('work_quotes', $1) t(j)`, [dune])).map((r) => r.j.quote_text))
check('takipçi gizli hesabın alıntısını görür', wqSara.includes('Gizli hesabın alıntısı'))

// Yıllık özet
console.log('--- Yıllık özet')
await as(vic.id, async () => {
  await q(`insert into library_entries (work_id, status, rating, finished_at, review) values ($1, 'completed', 9, make_date(extract(year from now())::int, 3, 5), 'Çok iyi') on conflict (user_id, work_id) do update set status = 'completed', rating = 9, finished_at = excluded.finished_at, review = excluded.review`, [dune])
})
const yr = await as(atk.id, async () => (await q(`select year_in_review($1) as j`, [vic.id]))[0].j)
console.log('  ', JSON.stringify({ counts: yr.counts, months: yr.months, quotes: yr.quotes, top: yr.top_rated?.[0]?.title }))
check('yıllık özet: kitap sayısı, mart ayı, en yüksek puanlı, alıntı sayısı', yr.can_view && yr.counts.book >= 1 && yr.months[2] >= 1 && yr.top_rated[0]?.rating === 9 && yr.quotes >= 1 && yr.reviews >= 1)
const yrHidden = await as(atk.id, async () => (await q(`select year_in_review($1) as j`, [ali.id]))[0].j)
check('gizli hesabın yıllık özeti yabancıya kapalı', yrHidden.can_view === false && !yrHidden.counts)
check('gizli hesabın özeti takipçiye açık', (await as(sara.id, async () => (await q(`select year_in_review($1) as j`, [ali.id]))[0].j)).can_view === true)

// Öneriler
console.log('--- Öneriler')
{
const ru = []
for (const e of ['r1@x.com', 'r2@x.com', 'r3@x.com', 'r4@x.com']) ru.push((await q(`insert into auth.users (email) values ($1) returning id`, [e]))[0].id)
const [r1, r2, r3, r4] = ru
await q(`update profiles set is_private = true where id = $1`, [r4])
const W = await as(r1, async () => (await q(`insert into works (type, title, created_by) select 'book', 'Öneri ' || g, $1 from generate_series(1, 7) g returning id`, [r1])).map((r) => r.id))
const rate = (uid, rows) => as(uid, async () => { for (const [w, r] of rows) await q(`insert into library_entries (work_id, status, rating) values ($1, 'completed', $2)`, [W[w], r]) })
await rate(r1, [[0, 9], [1, 9]])
await rate(r2, [[0, 9], [1, 8], [2, 10], [3, 9]])
await rate(r3, [[0, 8], [4, 9]])
await rate(r4, [[0, 9], [1, 9], [5, 10]])
await as(r2, () => q(`insert into library_entries (work_id, status, progress) values ($1, 'in_progress', 42)`, [W[6]]))
await as(r4, () => q(`update library_entries set status = 'in_progress' where work_id = $1`, [W[5]]))
const recs = await as(r1, async () => (await q(`select j from recommend_for_me() j`)).map((r) => r.j))
const recIds = recs.map((r) => r.id)
console.log('  ', recs.slice(0, 6).map((r) => `${r.title}:${r.reason}:${r.score}`).join(', '))
check('öneri: ortak zevkli kişinin sevdikleri önce gelir', recs[0]?.reason === 'similar' && [W[2], W[3]].includes(recIds[0]) && [W[2], W[3]].includes(recIds[1]))
check('öneri: daha zayıf benzerlik sonra gelir', recIds.indexOf(W[4]) > recIds.indexOf(W[3]))
check('öneri: kütüphanendekiler önerilmez', !recIds.includes(W[0]) && !recIds.includes(W[1]))
check('öneri: gizli hesabın zevki yabancıya sızmaz', !recIds.includes(W[5]))
check('öneri: tür filtresi', (await as(r1, async () => (await q(`select j from recommend_for_me('movie') j`)).map((r) => r.j))).every((r) => r.type === 'movie'))
const sim = await as(r1, async () => (await q(`select j from similar_works($1) j`, [W[0]])).map((r) => r.j))
check('benzer eserler: bunu sevenlerin sevdikleri (gizli hesap hariç)', sim.some((r) => r.id === W[2]) && !sim.some((r) => r.id === W[5]) && sim.find((r) => r.id === W[1])?.in_library === true)
await as(r1, () => q(`insert into follows (follower_id, following_id) values ($3, $1), ($3, $2)`, [r2, r4, r1]))
const fnow = await as(r1, async () => (await q(`select j from friends_now() j`)).map((r) => r.j))
check('arkadaşların şu an: takip ettiğinin okuduğu görünür', fnow.length === 1 && fnow[0].work.id === W[6] && fnow[0].progress === 42)
await as(r4, () => q(`update follows set status = 'accepted' where follower_id = $1 and following_id = $2`, [r1, r4]))
check('arkadaşların şu an: gizli hesap onaylayınca görünür', (await as(r1, async () => (await q(`select j from friends_now() j`)))).length === 2)
check('öneri: onaylı takipçiye gizli hesabın zevki de katılır', (await as(r1, async () => (await q(`select j->>'id' as id from recommend_for_me() j`)).map((r) => r.id))).includes(W[5]))
}

// Kulüpler
console.log('--- Kulüpler')
{
  const cu = []
  for (const e of ['c1@x.com', 'c2@x.com', 'c3@x.com']) cu.push((await q(`insert into auth.users (email) values ($1) returning id`, [e]))[0].id)
  const [c1, c2, c3] = cu
  const cw = await as(c1, async () => (await q(`insert into works (type, title, page_count, created_by) values ('book', 'Kulüp Kitabı', 400, $1) returning id`, [c1]))[0].id)
  const pub = await as(c1, async () => (await q(`select create_club('Dune Okuyanlar', 'Birlikte okuyoruz', $1, true) as id`, [cw]))[0].id)
  const priv = await as(c1, async () => (await q(`select create_club('Gizli Kulüp', null, $1, false) as id`, [cw]))[0].id)
  check('kulüp kuruldu, kurucu sahibi', (await as(c1, async () => (await q(`select get_club($1) as j`, [pub]))[0].j)).me?.role === 'owner')
  check('herkese açık kulüp keşfette görünür', (await as(c2, async () => (await q(`select j->>'id' as id from list_clubs('discover') j`)).map((r) => r.id))).includes(pub))
  check('gizli kulüp yabancıya görünmez', !(await as(c2, async () => (await q(`select j->>'id' as id from list_clubs('discover') j`)).map((r) => r.id))).includes(priv)
    && (await as(c2, async () => (await q(`select get_club($1) as j`, [priv]))[0].j)) === null
    && (await as(c2, () => q(`select * from clubs where id = $1`, [priv]))).length === 0)
  await expectFail('gizli kulübe kodsuz katılınamaz', () => as(c2, () => q(`select join_club($1)`, [priv])))
  await expectFail('gizli kulübe yanlış kodla katılınamaz', () => as(c2, () => q(`select join_club($1, 'yanlis')`, [priv])))
  check('davet kodu yabancıya görünmez', (await as(c2, () => q(`select * from club_invites where club_id = $1`, [priv]))).length === 0)
  const code = (await as(c1, async () => (await q(`select get_club($1) as j`, [priv]))[0].j)).invite_code
  check('kodla kulüp önizlemesi', (await as(c2, async () => (await q(`select club_by_code($1) as j`, [code]))[0].j))?.id === priv)
  await as(c2, () => q(`select join_club($1, $2)`, [priv, code]))
  check('davet koduyla gizli kulübe katıldı', (await as(c2, async () => (await q(`select get_club($1) as j`, [priv]))[0].j)).me?.role === 'member')
  await as(c2, () => q(`select join_club($1)`, [pub]))
  await as(c3, () => q(`select join_club($1)`, [pub]))
  await expectFail('üye olmayan mesaj yazamaz', () => as(c3, () => q(`select post_club_message($1, 'selam')`, [priv])))
  await expectFail('mesaj tablosuna doğrudan yazılamaz', () => as(c2, () => q(`insert into club_posts (club_id, author_id, body) values ($1, $2, 'x')`, [pub, c2])))
  await as(c2, () => q(`select set_club_progress($1, 250)`, [pub]))
  await as(c2, () => q(`select post_club_message($1, 'Sayfa 250 olayına inanamıyorum!')`, [pub]))
  const posts3 = await as(c3, async () => (await q(`select j from get_club_posts($1) j`, [pub])).map((r) => r.j))
  check('mesaj yazıldığı sayfayı taşır (spoiler koruması için)', posts3.length === 1 && posts3[0].at_progress === 250)
  check('üye olmayan sohbeti okuyamaz', (await as(c3, async () => (await q(`select j from get_club_posts($1) j`, [priv])))).length === 0
    && (await as(c3, () => q(`select * from club_posts where club_id = $1`, [priv]))).length === 0)
  await expectFail('başkasının ilerlemesi değiştirilemez', () => as(c3, () => q(`update club_members set progress = 999 where user_id = $1`, [c2])))
  const members = (await as(c3, async () => (await q(`select get_club($1) as j`, [pub]))[0].j)).members
  check('üyeler ilerlemeye göre sıralı', members.length === 3 && members[0].user.id === c2 && members[0].progress === 250)
  await expectFail('sahip kulüpten ayrılamaz (siler)', async () => {
    const r = await as(c1, () => q(`delete from club_members where club_id = $1 and user_id = $2 returning 1`, [pub, c1]))
    if (!r.length) throw new Error('0 satır (RLS)')
  })
  await as(c1, () => q(`delete from club_members where club_id = $1 and user_id = $2`, [pub, c3]))
  check('sahip üye çıkarabilir', !(await as(c1, async () => (await q(`select get_club($1) as j`, [pub]))[0].j)).members.some((m) => m.user.id === c3))
  await as(c3, () => q(`select join_club($1)`, [pub]))
  await as(c3, () => q(`delete from club_members where club_id = $1 and user_id = $2`, [pub, c3]))
  check('üye kendi isteğiyle ayrıldı', !(await as(c1, async () => (await q(`select get_club($1) as j`, [pub]))[0].j)).members.some((m) => m.user.id === c3))
  const cw2 = await as(c1, async () => (await q(`insert into works (type, title, created_by) values ('book', 'Sonraki Kitap', $1) returning id`, [c1]))[0].id)
  await expectFail('üye kulübü düzenleyemez', () => as(c2, () => q(`select update_club($1, 'x', null, $2, true)`, [pub, cw2])))
  await as(c1, () => q(`select update_club($1, 'Dune Okuyanlar', 'Yeni kitap', $2, true)`, [pub, cw2]))
  check('yeni esere geçince ilerlemeler sıfırlandı', (await as(c2, async () => (await q(`select get_club($1) as j`, [pub]))[0].j)).me.progress === 0)
  const newCode = await as(c1, async () => (await q(`select reset_club_invite($1) as c`, [priv]))[0].c)
  check('davet kodu yenilendi', newCode && newCode !== code && (await as(c3, async () => (await q(`select club_by_code($1) as j`, [code]))[0].j)) === null)
  await as(c1, () => q(`delete from clubs where id = $1`, [priv]))
  check('sahip kulübü sildi', (await as(c2, async () => (await q(`select j from list_clubs('mine') j`)))).length === 1)
}

// Topluluk kapakları
console.log('--- Topluluk kapakları')
{
  const k1 = (await q(`insert into auth.users (email) values ('k1@x.com') returning id`))[0].id
  const k2 = (await q(`insert into auth.users (email) values ('k2@x.com') returning id`))[0].id
  const nw = await as(k2, async () => (await q(`insert into works (type, title, created_by) values ('book', 'Kapaksız Kitap', $1) returning id`, [k2]))[0].id)
  const withCover = await as(k2, async () => (await q(`insert into works (type, title, created_by, cover_url) values ('book', 'Kapaklı', $1, 'https://covers.openlibrary.org/b/id/1-M.jpg') returning id`, [k2]))[0].id)
  const f1 = `${k1}/${crypto.randomUUID()}.webp`
  await as(k1, () => q(`insert into storage.objects (bucket_id, name) values ('work-covers', $1)`, [f1]))
  const url0 = (f) => `https://abc.supabase.co/storage/v1/object/public/work-covers/${f}`
  await expectFail('yeni hesap kapak yükleyemez', () => as(k1, () => q(`select set_community_cover($1, $2)`, [nw, url0(f1)])))
  check('yükleme durumu: yeni hesap', (await as(k1, async () => (await q(`select cover_upload_status() as s`))[0].s)).reason === 'new_account')
  await q(`update profiles set created_at = now() - interval '10 days' where id = $1`, [k1])
  check('yükleme durumu: kütüphane boş', (await as(k1, async () => (await q(`select cover_upload_status() as s`))[0].s)).reason === 'few_entries')
  await as(k1, async () => { for (let i = 0; i < 5; i++) { const w = (await q(`insert into works (type, title, created_by) values ('book', 'K1 kitap ' || $2, $1) returning id`, [k1, i]))[0].id; await q(`insert into library_entries (work_id, status) values ($1, 'planned')`, [w]) } })
  check('yükleme durumu: uygun', (await as(k1, async () => (await q(`select cover_upload_status() as s`))[0].s)).allowed === true)
  await q(`update profiles set created_at = now() - interval '10 days' where id = $1`, [k2])
  await as(k2, async () => { for (let i = 0; i < 5; i++) { const w = (await q(`insert into works (type, title, created_by) values ('book', 'K2 kitap ' || $2, $1) returning id`, [k2, i]))[0].id; await q(`insert into library_entries (work_id, status) values ($1, 'planned')`, [w]) } })
  const url = (f) => `https://abc.supabase.co/storage/v1/object/public/work-covers/${f}`
  await expectFail('başkasının dosyası kapak yapılamaz', () => as(k2, () => q(`select set_community_cover($1, $2)`, [nw, url(f1)])))
  await expectFail('yüklenmemiş dosya kapak yapılamaz', () => as(k1, () => q(`select set_community_cover($1, $2)`, [nw, url(`${k1}/${crypto.randomUUID()}.webp`)])))
  await expectFail('dış adres kapak yapılamaz', () => as(k1, () => q(`select set_community_cover($1, $2)`, [nw, 'https://evil.example/x.webp'])))
  await expectFail('kapağı olan esere topluluk kapağı eklenemez', () => as(k1, () => q(`select set_community_cover($1, $2)`, [withCover, url(f1)])))
  await as(k1, () => q(`select set_community_cover($1, $2)`, [nw, url(f1)]))
  const cw = (await q(`select cover_url, cover_by from works where id = $1`, [nw]))[0]
  check('kapaksız esere topluluk kapağı eklendi', cw.cover_url === url(f1) && cw.cover_by === k1)
  const f2 = `${k2}/${crypto.randomUUID()}.webp`
  await as(k2, () => q(`insert into storage.objects (bucket_id, name) values ('work-covers', $1)`, [f2]))
  await expectFail('başkasının topluluk kapağı değiştirilemez', () => as(k2, () => q(`select set_community_cover($1, $2)`, [nw, url(f2)])))
  await expectFail('başkasının topluluk kapağı kaldırılamaz', () => as(k2, () => q(`select remove_community_cover($1)`, [nw])))
  await expectFail('cover_by elle değiştirilemez', () => as(k2, () => q(`update works set cover_by = $1 where id = $2`, [k2, nw])))
  await as(k1, () => q(`select remove_community_cover($1)`, [nw]))
  check('yükleyen kendi kapağını kaldırdı', (await q(`select cover_url from works where id = $1`, [nw]))[0].cover_url === null)
}

// Kapak kötüye kullanımı
console.log('--- Kapak denetimi')
{
  const mk = async (e, days = 10) => { const id = (await q(`insert into auth.users (email) values ($1) returning id`, [e]))[0].id; await q(`update profiles set created_at = now() - make_interval(days => $2) where id = $1`, [id, days]); return id }
  const bad = await mk('bad@x.com'), r1 = await mk('rp1@x.com'), r2 = await mk('rp2@x.com'), r3 = await mk('rp3@x.com'), fresh = await mk('fresh@x.com', 0), adm = await mk('adm@x.com')
  for (const u of [bad, r1]) await as(u, async () => { for (let i = 0; i < 5; i++) { const w = (await q(`insert into works (type, title, created_by) values ('book', 'Uygun ' || $2, $1) returning id`, [u, i]))[0].id; await q(`insert into library_entries (work_id, status) values ($1, 'planned')`, [w]) } })
  const W = await as(r1, async () => (await q(`insert into works (type, title, created_by) select 'book', 'Hedef ' || g, $1 from generate_series(1, 5) g returning id`, [r1])).map((r) => r.id))
  const up = async (uid, work) => { const f = `${uid}/${crypto.randomUUID()}.webp`; await as(uid, () => q(`insert into storage.objects (bucket_id, name) values ('work-covers', $1)`, [f])); await as(uid, () => q(`select set_community_cover($1, $2)`, [work, `https://abc.supabase.co/storage/v1/object/public/work-covers/${f}`])) }
  const coverOf = async (w) => (await q(`select cover_url, cover_by from works where id = $1`, [w]))[0]
  const report = async (uid, w, why) => (await as(uid, async () => (await q(`select report_community_cover($1, $2) as r`, [w, why]))[0].r))

  await up(bad, W[0])
  await expectFail('kendi kapağını bildiremez', () => report(bad, W[0], 'wrong'))
  await expectFail('yeni hesap bildiremez (sahte hesapla kapak düşürme)', () => report(fresh, W[0], 'inappropriate'))
  check('1 bildirim kapağı kaldırmaz', (await report(r1, W[0], 'wrong')) === false && (await coverOf(W[0])).cover_by === bad)
  await report(r1, W[0], 'wrong')
  check('aynı kişi iki kez sayılmaz', (await q(`select count(*)::int n from cover_reports where work_id = $1`, [W[0]]))[0].n === 1)
  await up(bad, W[0])
  check('kapağı değiştirmek bildirimleri sıfırlamaz', (await q(`select count(*)::int n from cover_reports where work_id = $1 and uploader_id = $2`, [W[0], bad]))[0].n === 1)
  await report(r2, W[0], 'low_quality')
  check('3 farklı bildirimde kapak kalkar', (await report(r3, W[0], 'wrong')) === true && (await coverOf(W[0])).cover_url === null)
  check('yükleyene ihlal yazıldı (kendisi görebilir)', (await as(bad, () => q(`select * from cover_strikes`))).length === 1 && (await as(r1, () => q(`select * from cover_strikes`))).length === 0)
  await expectFail('kaldırılan esere aynı kişi tekrar yükleyemez', () => up(bad, W[0]))
  await up(bad, W[1])
  await report(r1, W[1], 'inappropriate')
  check('"uygunsuz" diyen 2 kişide kapak kalkar', (await report(r2, W[1], 'inappropriate')) === true && (await coverOf(W[1])).cover_url === null)
  await up(bad, W[2])
  await expectFail('yönetici olmayan kapağı kaldıramaz', () => as(r1, () => q(`select moderate_cover($1)`, [W[2]])))
  await expectFail('ihlal fonksiyonu doğrudan çağrılamaz', () => as(r1, () => q(`select strike_cover($1, 'x')`, [W[2]])))
  await q(`insert into app_admins (user_id) values ($1)`, [adm])
  check('yönetici olduğunu görebilir', (await as(adm, async () => (await q(`select is_app_admin() as a`))[0].a)) === true && (await as(r1, async () => (await q(`select is_app_admin() as a`))[0].a)) === false)
  await as(adm, () => q(`select moderate_cover($1)`, [W[2]]))
  check('yönetici kapağı kaldırdı; 3. ihlalde yükleyen yasaklandı', (await coverOf(W[2])).cover_url === null
    && (await as(bad, async () => (await q(`select cover_upload_status() as s`))[0].s)).reason === 'banned')
  await expectFail('yasaklı kullanıcı kapak yükleyemez', () => up(bad, W[3]))
  await up(r1, W[3])
  await as(adm, () => q(`select moderate_cover($1, true)`, [W[3]]))
  check('yönetici tek seferde yasaklayabilir', (await as(r1, async () => (await q(`select cover_upload_status() as s`))[0].s)).reason === 'banned')
  await expectFail('kullanıcı kendini yönetici yapamaz', () => as(r2, () => q(`insert into app_admins (user_id) values ($1)`, [r2])))
  await expectFail('kullanıcı yasağını kaldıramaz', () => as(r1, async () => { const r = await q(`delete from cover_bans where user_id = $1 returning 1`, [r1]); if (!r.length) throw new Error('0 satır') }))
}

{
  // 0020: yeni duvar kağıtları ve temalar
  const n = (await q(`select count(*)::int c from shop_items`))[0].c
  check('dükkanda 26 duvar kağıdı var', n === 26)
  const u = (await q(`select id from profiles order by created_at limit 1`))[0]
  await as(u.id, () => q(`update profiles set ui_theme='lavender' where id=$1`, [u.id]))
  check('yeni tema kaydedilebilir', (await q(`select ui_theme from profiles where id=$1`, [u.id]))[0].ui_theme === 'lavender')
  await expectFail('bilinmeyen tema reddedilir', () => as(u.id, () => q(`update profiles set ui_theme='hacker' where id=$1`, [u.id])))
}

{
  // 0021: yazarlık
  console.log('--- Yazarlık')
  const mk = async (email) => (await q(`insert into auth.users (email) values ($1) returning id`, [email]))[0]
  const wa = await mk('yazar@x.com'), wb = await mk('okur@x.com'), wc = await mk('yabanci@x.com')
  const story = await as(wa.id, async () => (await q(`select create_writing('story', '  Kısa Bir Hikâye ') as id`))[0].id)
  const [sch] = await q(`select id from writing_chapters where writing_id=$1`, [story])
  check('hikâye taslak olarak bir bölümle oluşturuldu', !!sch && (await q(`select title, published_at from writings where id=$1`, [story]))[0].title === 'Kısa Bir Hikâye')
  await as(wb.id, async () => check('taslak başkasına görünmez', (await q(`select * from writings where id=$1`, [story])).length === 0
    && (await q(`select get_writing($1) g`, [story]))[0].g === null))
  await expectFail('boş hikâye yayınlanamaz', () => as(wa.id, () => q(`select publish_writing($1, true)`, [story])))
  await as(wa.id, () => q(`update writing_chapters set body = 'Bir varmış bir yokmuş, evvel zaman içinde.' where id=$1`, [sch.id]))
  check('kelime sayısı hesaplandı', (await q(`select words from writing_chapters where id=$1`, [sch.id]))[0].words === 7)
  await expectFail('yayın tarihi elle yazılamaz', () => as(wa.id, () => q(`update writings set published_at = now() where id=$1`, [story])))
  await expectFail('başkasının eseri düzenlenemez', async () => {
    const r = await as(wb.id, () => q(`update writing_chapters set body = 'hack' where id=$1 returning id`, [sch.id]))
    if (!r.length) throw new Error('0 satır')
  })
  await expectFail('başkası ekleyemez/yayınlayamaz', () => as(wb.id, () => q(`select publish_writing($1, true)`, [story])))
  await as(wa.id, () => q(`update writings set license='cc_by_nc', genre='fantasy', tags=array['Ejderha','ejderha ',' büyü'], mature=false where id=$1`, [story]))
  check('etiketler temizlendi', JSON.stringify((await q(`select tags from writings where id=$1`, [story]))[0].tags) === JSON.stringify(['büyü', 'ejderha']))
  await expectFail('geçersiz lisans reddedilir', () => as(wa.id, () => q(`update writings set license='mine' where id=$1`, [story])))
  await as(wa.id, () => q(`select publish_writing($1, true)`, [story]))
  const work = (await q(`select w.* from works w join writings x on x.work_id = w.id where x.id=$1`, [story]))[0]
  check('yayınlanınca katalogda kitap olarak açıldı', work?.source === 'rafta' && work.type === 'book' && work.title === 'Kısa Bir Hikâye')
  await as(wb.id, async () => {
    const g = (await q(`select get_writing($1) g`, [story]))[0].g
    check('yayınlanan hikâye okunur', g?.chapter_list?.length === 1 && g.license === 'cc_by_nc')
    check('bölüm metni okunur', (await q(`select body from writing_chapters where id=$1`, [sch.id])).length === 1)
  })
  await expectFail('kullanıcı rafta kaynaklı eser açamaz', () => as(wb.id, () => q(`insert into works (type, title, source, external_id, created_by) values ('book', 'x', 'rafta', 'abc', $1)`, [wb.id])))
  await expectFail('yazarın eserine topluluk kapağı eklenemez', () => q(`update works set cover_url = 'https://x.supabase.co/storage/v1/object/public/a.webp', cover_by = $2 where id=$1`, [work.id, wb.id]))
  // Beğeni, yorum
  await as(wb.id, () => q(`insert into writing_likes (writing_id) values ($1)`, [story]))
  await expectFail('yazar kendi eserini beğenemez', () => as(wa.id, () => q(`insert into writing_likes (writing_id) values ($1)`, [story])))
  await as(wb.id, () => q(`insert into writing_comments (chapter_id, body) values ($1, 'Çok güzel!')`, [sch.id]))
  const notes = await q(`select kind from notifications where user_id=$1 and writing_id=$2 order by created_at`, [wa.id, story])
  check(`yazara beğeni ve yorum bildirimi (${notes.map(n => n.kind)})`, notes.some(n => n.kind === 'writing_like') && notes.some(n => n.kind === 'writing_comment'))
  await as(wb.id, () => q(`delete from writing_likes where writing_id=$1`, [story]))
  await as(wb.id, () => q(`insert into writing_likes (writing_id) values ($1)`, [story]))
  check('beğen-vazgeç-beğen bildirim yağdırmaz', (await q(`select count(*)::int n from notifications where user_id=$1 and kind='writing_like'`, [wa.id]))[0].n === 1)
  const cm = (await q(`select id, writing_id from writing_comments where chapter_id=$1`, [sch.id]))[0]
  check('yorumun eseri bölümden alındı', cm.writing_id === story)
  await as(wa.id, async () => check('yazar kendi eserindeki yorumu silebilir', (await q(`delete from writing_comments where id=$1 returning id`, [cm.id])).length === 1))
  // Gizli hesap
  await q(`update profiles set is_private = true where id=$1`, [wa.id])
  await as(wc.id, async () => check('gizli yazarın eseri takipçi olmayana görünmez', (await q(`select * from writings where id=$1`, [story])).length === 0))
  await expectFail('gizli yazarın eserine yabancı yorum yapamaz', () => as(wc.id, () => q(`insert into writing_comments (chapter_id, body) values ($1, 'selam')`, [sch.id])))
  await q(`update profiles set is_private = false where id=$1`, [wa.id])

  // Kitap: bölüm bölüm
  const book = await as(wa.id, async () => (await q(`select create_writing('book', 'Uzun Yol') as id`))[0].id)
  const [b1] = await q(`select id from writing_chapters where writing_id=$1`, [book])
  await expectFail('hikâyeye ikinci bölüm eklenemez', () => as(wa.id, () => q(`select add_chapter($1, 'x')`, [story])))
  const b2 = await as(wa.id, async () => (await q(`select add_chapter($1, 'İkinci') as id`, [book]))[0].id)
  check('bölüm sırası arttı', (await q(`select position from writing_chapters where id=$1`, [b2]))[0].position === 2)
  await expectFail('yayınlanmış bölümü olmayan kitap yayınlanamaz', () => as(wa.id, () => q(`select publish_writing($1, true)`, [book])))
  await as(wa.id, () => q(`update writing_chapters set body = 'Yol uzundu.' where id = any($1)`, [[b1.id, b2]]))
  await as(wa.id, () => q(`select publish_chapter($1, true)`, [b1.id]))
  check('ilk bölüm yayınlanınca kitap yayınlandı', (await q(`select published_at is not null p, work_id is not null w from writings where id=$1`, [book]))[0].p)
  await as(wb.id, async () => {
    const g = (await q(`select get_writing($1) g`, [book]))[0].g
    check('okur sadece yayınlanan bölümü görür', g.chapter_list.length === 1)
    check('taslak bölüm okunamaz', (await q(`select * from writing_chapters where id=$1`, [b2])).length === 0)
    await q(`insert into writing_follows (writing_id) values ($1)`, [book])
    await q(`select add_to_library(w.id, 'planned') from writings x join works w on w.id = x.work_id where x.id=$1`, [book]).catch(() => null)
  })
  // Kütüphanede yoksa ekle (fonksiyon adı farklıysa doğrudan)
  const wk = (await q(`select work_id from writings where id=$1`, [book]))[0].work_id
  if (!(await q(`select 1 from library_entries where user_id=$1 and work_id=$2`, [wb.id, wk])).length) {
    await as(wb.id, () => q(`insert into library_entries (work_id, status) values ($1, 'planned')`, [wk]))
  }
  await as(wb.id, () => q(`select mark_chapter_read($1)`, [b1.id]))
  const le = (await q(`select status, progress from library_entries where user_id=$1 and work_id=$2`, [wb.id, wk]))[0]
  check(`okunan bölüm kütüphane ilerlemesine yazıldı (${le.status}, ${le.progress})`, le.status === 'in_progress' && le.progress === 1)
  await as(wa.id, () => q(`select publish_chapter($1, true)`, [b2]))
  check('takipçiye yeni bölüm bildirimi', (await q(`select count(*)::int n from notifications where user_id=$1 and kind='new_chapter' and chapter_id=$2`, [wb.id, b2]))[0].n === 1)
  await expectFail('yorum spam sınırı', () => as(wb.id, async () => { for (let i = 0; i < 12; i++) await q(`insert into writing_comments (chapter_id, body) values ($1, $2)`, [b2, 'y' + i]) }))
  await as(wb.id, async () => {
    const latest = (await q(`select list_writings('latest') l`))[0].l
    check(`keşfette iki eser (${latest.length})`, latest.length >= 2 && latest.some(w => w.id === book))
    const reading = (await q(`select list_writings('reading') l`))[0].l
    check('okuduklarım listesi', reading.length === 1 && reading[0].id === book && reading[0].my_chapter === b1.id)
    const mine = (await q(`select list_writings('mine') l`))[0].l
    check('okurun kendi eseri yok', mine.length === 0)
  })
  await as(wa.id, async () => {
    const mine = (await q(`select list_writings('mine') l`))[0].l
    check('yazar tüm eserlerini görür', mine.length === 2)
    await q(`select publish_writing($1, false)`, [book])
  })
  await as(wb.id, async () => check('yayından kaldırılan kitap görünmez', (await q(`select get_writing($1) g`, [book]))[0].g === null))
  await as(wa.id, () => q(`update writings set title = 'Uzun İnce Yol' where id=$1`, [book]))
  check('başlık kataloğa da yansıdı', (await q(`select title from works where id=$1`, [wk]))[0].title === 'Uzun İnce Yol')
  await as(wa.id, () => q(`delete from writings where id=$1`, [book]))
  check('eser silinince katalog ve kütüphane kaydı da gitti', (await q(`select count(*)::int n from works where id=$1`, [wk]))[0].n === 0
    && (await q(`select count(*)::int n from library_entries where work_id=$1`, [wk]))[0].n === 0)
}


// ---------------------------------------------------------------- 0022-0024
console.log('--- Engelleme / sessize alma / şikayet')
const [bora] = await q(`insert into auth.users (email, raw_user_meta_data) values ('bora@x.com', '{"username":"bora"}') returning id`)
const [cem] = await q(`insert into auth.users (email, raw_user_meta_data) values ('cem@x.com', '{"username":"cem"}') returning id`)
const [dila] = await q(`insert into auth.users (email, raw_user_meta_data) values ('dila@x.com', '{"username":"dila"}') returning id`)
await as(cem.id, () => q(`insert into follows (follower_id, following_id) values ($1, $2)`, [cem.id, bora.id]))
await as(bora.id, () => q(`insert into follows (follower_id, following_id) values ($1, $2)`, [bora.id, cem.id]))
await as(dila.id, () => q(`insert into follows (follower_id, following_id) values ($1, $2)`, [dila.id, bora.id]))
const bp = await as(bora.id, async () => (await q(`select create_post(body => 'bora paylaşımı') as id`))[0].id)
const dp = await as(dila.id, async () => (await q(`select create_post(body => 'dila paylaşımı') as id`))[0].id)
await as(cem.id, () => q(`insert into post_comments (post_id, body) values ($1, 'cem yorumu')`, [dp]))
const bcConv = await as(cem.id, async () => (await q(`select start_direct_conversation($1) as c`, [bora.id]))[0].c)
await as(bora.id, () => q(`insert into messages (conversation_id, body) values ($1, 'engelden önce')`, [bcConv]))

await expectFail('başkası adına engel eklenemez', () => as(cem.id, () => q(`insert into user_blocks (blocker_id, blocked_id) values ($1, $2)`, [bora.id, dila.id])))
await as(bora.id, () => q(`insert into user_blocks (blocker_id, blocked_id) values ($1, $2)`, [bora.id, cem.id]))
check('engelleyince iki yöndeki takip de düştü',
  (await q(`select count(*)::int n from follows where (follower_id=$1 and following_id=$2) or (follower_id=$2 and following_id=$1)`, [bora.id, cem.id]))[0].n === 0)
await as(cem.id, async () => {
  check('engellenen kişi paylaşımı göremez', (await q(`select id from posts where id=$1`, [bp])).length === 0)
  const [s] = await q(`select profile_stats($1) s`, [bora.id])
  check('engellenen kişi profili göremez (blocked_me)', s.s.can_view === false && s.s.blocked_me === true)
  check('engellenen kişi engel listesini göremez', (await q(`select * from user_blocks`)).length === 0)
  check('blocked_with doğru', (await q(`select blocked_with($1) b`, [bora.id]))[0].b === true)
})
await as(bora.id, async () => {
  const [s] = await q(`select profile_stats($1) s`, [cem.id])
  check('engelleyen de profili göremez, i_blocked=true', s.s.can_view === false && s.s.i_blocked === true)
  check('engellenen kişinin başkasının paylaşımındaki yorumu gizli', (await q(`select id from post_comments where post_id=$1`, [dp])).length === 0)
  check('engellenen kişi önerilmez', !(await q(`select suggest_users(20) s`)).some((r) => r.s.profile.id === cem.id))
})
await as(dila.id, async () => check('üçüncü kişi yorumu görür', (await q(`select id from post_comments where post_id=$1`, [dp])).length === 1))
await expectFail('engellenen takip edemez', () => as(cem.id, () => q(`insert into follows (follower_id, following_id) values ($1, $2)`, [cem.id, bora.id])))
await expectFail('engelleyen de takip edemez', () => as(bora.id, () => q(`insert into follows (follower_id, following_id) values ($1, $2)`, [bora.id, cem.id])))
await expectFail('engelli birebir sohbete mesaj gönderilemez', () => as(cem.id, () => q(`insert into messages (conversation_id, body) values ($1, 'selam')`, [bcConv])))
await expectFail('engelleyen de mesaj gönderemez', () => as(bora.id, () => q(`insert into messages (conversation_id, body) values ($1, 'selam')`, [bcConv])))
await expectFail('engelli kişi gruba eklenemez', () => as(cem.id, () => q(`select create_group('grup', array[$1::uuid, $2::uuid])`, [bora.id, dila.id])))
await expectFail('is_blocked başkaları için sorgulanamaz', () => as(dila.id, () => q(`select is_blocked($1, $2)`, [bora.id, cem.id])))
await as(cem.id, () => q(`select create_post(body => 'merhaba @bora')`))
check('engellenen kişinin bahsetmesi bildirim oluşturmaz',
  (await q(`select count(*)::int n from notifications where user_id=$1 and actor_id=$2 and kind='mention'`, [bora.id, cem.id]))[0].n === 0)
const okGroup = await as(dila.id, async () => (await q(`select create_group('karma', array[$1::uuid, $2::uuid]) as c`, [bora.id, cem.id]))[0].c)
check('üçüncü kişi ikisini aynı gruba ekleyebilir', !!okGroup)

console.log('--- Sessize alma')
await as(dila.id, async () => {
  const feed = async () => (await q(`select get_posts('following') p`)).map((r) => r.p.id)
  check('takip edilenin paylaşımı akışta', (await feed()).includes(bp))
  await q(`insert into user_mutes (muter_id, muted_id) values ($1, $2)`, [dila.id, bora.id])
  check('sessize alınanın paylaşımı akışta yok', !(await feed()).includes(bp))
  check('sessize alınan profil yine görülebilir', (await q(`select id from posts where id=$1`, [bp])).length === 1)
  check('profile_stats muted=true', (await q(`select profile_stats($1) s`, [bora.id]))[0].s.muted === true)
  await q(`delete from user_mutes where muted_id=$1`, [bora.id])
  check('sessizden çıkınca geri geldi', (await feed()).includes(bp))
})
check('sessize alma karşı tarafa görünmez', (await as(bora.id, () => q(`select * from user_mutes`))).length === 0)

console.log('--- Şikayet')
const rep = await as(dila.id, async () => (await q(`insert into reports (target_kind, target_id, reason, details) values ('post', $1, 'spam', '  reklam ') returning id, target_user, snapshot, status`, [bp]))[0])
check('şikayet: sahibi ve içerik sunucuda dolduruldu', rep.target_user === bora.id && rep.snapshot === 'bora paylaşımı' && rep.status === 'open')
await expectFail('aynı içerik iki kez şikayet edilemez', () => as(dila.id, () => q(`insert into reports (target_kind, target_id, reason) values ('post', $1, 'spam')`, [bp])))
await expectFail('kendi içeriğini şikayet edemez', () => as(bora.id, () => q(`insert into reports (target_kind, target_id, reason) values ('post', $1, 'spam')`, [bp])))
await expectFail('görülemeyen içerik şikayet edilemez', () => as(cem.id, () => q(`insert into reports (target_kind, target_id, reason) values ('post', $1, 'spam')`, [bp])))
await expectFail('olmayan içerik şikayet edilemez', () => as(dila.id, () => q(`insert into reports (target_kind, target_id, reason) values ('comment', gen_random_uuid(), 'spam')`)))
await expectFail('şikayette durum/şikayetçi elle verilemez', () => as(dila.id, () => q(`insert into reports (target_kind, target_id, reason, status) values ('user', $1, 'spam', 'resolved')`, [cem.id])))
await expectFail('şikayet bilinmeyen sebep', () => as(dila.id, () => q(`insert into reports (target_kind, target_id, reason) values ('user', $1, 'boring')`, [cem.id])))
const msgRep = await as(cem.id, async () => (await q(`insert into reports (target_kind, target_id, reason) values ('message', (select id from messages where conversation_id=$1 and sender_id <> auth.uid() limit 1), 'harassment') returning snapshot`, [bcConv]))[0])
check('sohbetteki mesaj şikayet edilebilir', msgRep.snapshot === 'engelden önce')
await expectFail('üyesi olmadığın sohbetin mesajı şikayet edilemez', () => as(dila.id, () => q(`insert into reports (target_kind, target_id, reason) values ('message', (select id from messages where conversation_id=$1 limit 1), 'spam')`, [bcConv])))
check('kendi şikayetlerini görür, başkasınınkini görmez', (await as(dila.id, () => q(`select * from reports`))).length === 1 && (await as(bora.id, () => q(`select * from reports`))).length === 0)
await expectFail('yönetici olmayan şikayet listesini göremez', () => as(dila.id, () => q(`select admin_reports()`)))
await expectFail('yönetici olmayan şikayeti kapatamaz', () => as(dila.id, () => q(`select admin_handle_report($1, 'remove')`, [rep.id])))
await q(`insert into app_admins (user_id) values ($1)`, [ali.id])
await as(ali.id, async () => {
  const list = (await q(`select admin_reports('open') r`)).map((x) => x.r)
  check(`yönetici açık şikayetleri görür (${list.length})`, list.length === 2 && list.some((r) => r.id === rep.id && r.exists && r.reporter.id === dila.id))
  await q(`select admin_handle_report($1, 'remove')`, [rep.id])
  await expectFail('bilinmeyen işlem', () => q(`select admin_handle_report($1, 'ban')`, [rep.id]))
})
check('yönetici içeriği kaldırdı ve şikayet kapandı',
  (await q(`select count(*)::int n from posts where id=$1`, [bp]))[0].n === 0 && (await q(`select status from reports where id=$1`, [rep.id]))[0].status === 'resolved')
await q(`delete from app_admins where user_id=$1`, [ali.id])

console.log('--- Müzik')
for (const [t, ok] of [
  ['{"s":"yt","id":"dQw4w9WgXcQ","t":"Şarkı","a":"Sanatçı","d":212}', true],
  ['{"s":"sp","k":"track","id":"4cOdK2wGLETKBW3PvgPWqT","t":"Song"}', true],
  ['{"s":"yt","id":"kısa","t":"x"}', false],
  ['{"s":"sp","id":"4cOdK2wGLETKBW3PvgPWqT","t":"Song"}', false],
  ['{"s":"yt","id":"dQw4w9WgXcQ","t":""}', false],
  ['{"s":"yt","id":"dQw4w9WgXcQ","t":"x","url":"javascript:alert(1)"}', false],
  ['{"s":"soundcloud","id":"dQw4w9WgXcQ","t":"x"}', false]]) {
  check(`valid_track ${t} = ${ok}`, (await q(`select valid_track($1::jsonb) v`, [t]))[0].v === ok)
}
await as(bora.id, () => q(`insert into now_playing (user_id, track, until) values ($1, '{"s":"yt","id":"dQw4w9WgXcQ","t":"Şarkı"}', now() + interval '3 days')`, [bora.id]))
check('şu an dinliyor süresi 6 saatle sınırlı', (await q(`select until <= now() + interval '6 hours 1 minute' ok from now_playing where user_id=$1`, [bora.id]))[0].ok)
check('şu an dinliyor: üçüncü kişi görür', (await as(dila.id, () => q(`select * from now_playing where user_id=$1`, [bora.id]))).length === 1)
check('şu an dinliyor: engellenen göremez', (await as(cem.id, () => q(`select * from now_playing where user_id=$1`, [bora.id]))).length === 0)
await expectFail('geçersiz parça kaydedilemez', () => as(dila.id, () => q(`insert into now_playing (user_id, track, until) values ($1, '{"s":"yt","id":"x","t":"a"}', now())`, [dila.id])))
await expectFail('başkası adına şu an dinliyor yazılamaz', () => as(dila.id, () => q(`insert into now_playing (user_id, track, until) values ($1, '{"s":"yt","id":"dQw4w9WgXcQ","t":"a"}', now())`, [cem.id])))
const mstory = await as(dila.id, async () => (await q(`select create_writing('story', 'Müzikli') as id`))[0].id)
const mch = (await q(`select id from writing_chapters where writing_id=$1`, [mstory]))[0].id
await as(dila.id, () => q(`update writing_chapters set music = '[{"s":"yt","id":"dQw4w9WgXcQ","t":"Fon"},{"s":"sp","k":"playlist","id":"37i9dQZF1DXcBWIGoYBM5M","t":"Liste"}]' where id=$1`, [mch]))
check('bölüme müzik eklendi', (await q(`select jsonb_array_length(music) n from writing_chapters where id=$1`, [mch]))[0].n === 2)
await expectFail('bölüme 11 parça eklenemez', () => as(dila.id, () => q(`update writing_chapters set music = (select jsonb_agg('{"s":"yt","id":"dQw4w9WgXcQ","t":"x"}'::jsonb) from generate_series(1, 11)) where id=$1`, [mch])))
await expectFail('başkasının bölümüne müzik eklenemez', () => as(cem.id, async () => {
  const r = await q(`update writing_chapters set music = '[]' where id=$1 returning id`, [mch]); if (!r.length) throw new Error('0 satır (RLS)')
}))
await as(dila.id, () => q(`select consume_music_search()`))
check('arama kotası kaydı tutuldu', (await q(`select count(*)::int n from music_searches where user_id=$1`, [dila.id]))[0].n === 1)
await q(`alter table music_searches disable trigger user`)
await q(`insert into music_searches (user_id) select $1 from generate_series(1, 89)`, [ali.id])
await q(`alter table music_searches enable trigger user`)
await expectFail('ortak günlük arama kotası dolunca arama yapılamaz', () => as(dila.id, () => q(`select consume_music_search()`)))
await q(`delete from music_searches`)
check('arama kayıtları kullanıcıya görünmez', (await as(dila.id, () => q(`select * from music_searches`))).length === 0)

console.log('--- Sesli arama')
await as(dila.id, () => q(`insert into follows (follower_id, following_id) values ($1, $2) on conflict do nothing`, [dila.id, cem.id]))
await as(cem.id, () => q(`insert into follows (follower_id, following_id) values ($1, $2) on conflict do nothing`, [cem.id, dila.id]))
const dcConv = await as(dila.id, async () => (await q(`select start_direct_conversation($1) as c`, [cem.id]))[0].c)
if ((await q(`select status from conversation_members where conversation_id=$1 and user_id=$2`, [dcConv, cem.id]))[0].status === 'request') {
  await as(cem.id, () => q(`select answer_conversation_request($1, true)`, [dcConv]))
}
const call1 = await as(dila.id, async () => (await q(`select start_call($1) as c`, [dcConv]))[0].c)
check('aynı sohbette ikinci arama aynı aramaya katılır', (await as(cem.id, async () => (await q(`select start_call($1) as c`, [dcConv]))[0].c)) === call1)
check('heartbeat iki kişiyi döndürür', (await as(cem.id, async () => (await q(`select call_heartbeat($1) h`, [call1]))[0].h)).length === 2)
check('aramayı üyeler görür', (await as(cem.id, () => q(`select * from calls where id=$1`, [call1]))).length === 1)
check('aramayı üye olmayan göremez', (await as(bora.id, () => q(`select * from calls where id=$1`, [call1]))).length === 0)
await expectFail('üye olmayan aramaya katılamaz', () => as(bora.id, () => q(`select join_call($1)`, [call1])))
await expectFail('üye olmayan arama başlatamaz', () => as(bora.id, () => q(`select start_call($1)`, [dcConv])))
await expectFail('engelli birebir sohbette arama yapılamaz', () => as(cem.id, () => q(`select start_call($1)`, [bcConv])))
check('my_active_calls aramayı listeler', (await as(cem.id, () => q(`select my_active_calls() c`))).some((r) => r.c.id === call1))
const topic = `call:${call1}`
await as(cem.id, async () => {
  await q(`select set_config('realtime.topic', $1, false)`, [topic])
  await q(`insert into realtime.messages (topic, extension, event, payload) values ($1, 'broadcast', 'signal', '{}')`, [topic])
  check('arama kanalı: üye mesajı görür', (await q(`select * from realtime.messages where topic=$1`, [topic])).length === 1)
})
await as(bora.id, async () => {
  await q(`select set_config('realtime.topic', $1, false)`, [topic])
  check('arama kanalı: üye olmayan okuyamaz', (await q(`select * from realtime.messages where topic=$1`, [topic])).length === 0)
})
await expectFail('arama kanalı: üye olmayan yazamaz', () => as(bora.id, () => q(`insert into realtime.messages (topic, extension, event, payload) values ($1, 'broadcast', 'signal', '{}')`, [topic])))
await as(bora.id, async () => {
  await q(`select set_config('realtime.topic', 'call:bozuk', false)`)
  check('bozuk kanal adı reddedilir', (await q(`select can_use_call_topic('call:bozuk') ok`))[0].ok === false)
})
await q(`select set_config('realtime.topic', '', false)`)
await as(dila.id, () => q(`select leave_call($1)`, [call1]))
check('bir kişi ayrılınca arama sürer', (await q(`select ended_at from calls where id=$1`, [call1]))[0].ended_at === null)
await as(cem.id, () => q(`select leave_call($1)`, [call1]))
check('herkes ayrılınca arama biter', (await q(`select ended_at from calls where id=$1`, [call1]))[0].ended_at !== null)
await expectFail('biten aramaya katılınamaz', () => as(cem.id, () => q(`select join_call($1)`, [call1])))
check('biten arama kanalı kapanır', (await as(cem.id, () => q(`select can_use_call_topic($1) ok`, [topic])))[0].ok === false)
const call2 = await as(cem.id, async () => (await q(`select start_call($1) as c`, [dcConv]))[0].c)
check('yeni arama başlatılabilir', call2 && call2 !== call1)
await expectFail('istemci aramayı doğrudan yazamaz', () => as(cem.id, () => q(`update calls set ended_at = now() where id=$1`, [call2])))

console.log('--- Arama kuralları (karşılıklı takip, reddetme, kayıt)')
check('karşılıklı takipte arama izni var', (await as(dila.id, () => q(`select call_permission($1) p`, [dcConv])))[0].p === 'ok')
check('arama gelen kişide çalar', (await as(dila.id, () => q(`select call_should_ring($1) r`, [call2])))[0].r === true)
check('arayanın kendisinde çalmaz', (await as(cem.id, () => q(`select call_should_ring($1) r`, [call2])))[0].r === false)
await as(dila.id, () => q(`select decline_call($1)`, [call2]))
check('reddedilen birebir arama biter', (await q(`select ended_at from calls where id=$1`, [call2]))[0].ended_at !== null)
check('reddetme arayana görünür', (await as(cem.id, () => q(`select status from call_participants where call_id=$1 and user_id=$2`, [call2, dila.id])))[0]?.status === 'declined')
const logs = await as(dila.id, () => q(`select m.sender_id, k.answered_at from messages m join calls k on k.id = m.call_id where m.conversation_id=$1 order by m.created_at`, [dcConv]))
check('sohbete iki arama kaydı düştü', logs.length === 2)
check('ilk arama cevaplandı, ikincisi cevapsız', logs[0].answered_at !== null && logs[1].answered_at === null && logs[1].sender_id === cem.id)
const [lm] = await as(dila.id, () => q(`select c->'last_message'->>'call' k from my_conversations() c where c->>'id' = $1`, [dcConv]))
check('sohbet listesinde son mesaj cevapsız arama', lm.k === 'missed')
await expectFail('istemci sahte arama kaydı yazamaz', () => as(dila.id, () => q(`insert into messages (conversation_id, call_id) values ($1, $2)`, [dcConv, call2])))
check('normal mesaj gönderimi sürüyor', (await as(dila.id, () => q(`insert into messages (conversation_id, body, sender_id) values ($1, 'görüşürüz', $2) returning id`, [dcConv, dila.id]))).length === 1)
await as(cem.id, () => q(`delete from follows where follower_id=$1 and following_id=$2`, [cem.id, dila.id]))
check('takip bırakılınca izin not_mutual', (await as(dila.id, () => q(`select call_permission($1) p`, [dcConv])))[0].p === 'not_mutual')
await expectFail('karşılıklı takip yoksa birebir arama yapılamaz', () => as(dila.id, () => q(`select start_call($1)`, [dcConv])))
await expectFail('karşılıklı takip yoksa diğer taraf da arayamaz', () => as(cem.id, () => q(`select start_call($1)`, [dcConv])))
await as(cem.id, () => q(`insert into follows (follower_id, following_id) values ($1, $2)`, [cem.id, dila.id]))
const call3 = await as(dila.id, async () => (await q(`select start_call($1) as c`, [dcConv]))[0].c)
await as(cem.id, () => q(`select decline_call($1, true)`, [call3]))
check('meşgul yanıtı kaydedildi', (await q(`select status from call_participants where call_id=$1 and user_id=$2`, [call3, cem.id]))[0].status === 'busy')
check('meşgulde birebir arama biter', (await q(`select ended_at from calls where id=$1`, [call3]))[0].ended_at !== null)

await as(bora.id, () => q(`delete from user_blocks where blocked_id=$1`, [cem.id]))
check('engel kalkınca birebir mesaj yeniden gönderilebilir', (await as(cem.id, () => q(`insert into messages (conversation_id, body) values ($1, 'tekrar merhaba') returning id`, [bcConv]))).length === 1)
// Grup araması: yalnızca arayanla karşılıklı takipleşenlerde çalar
await as(bora.id, () => q(`insert into follows (follower_id, following_id) values ($1, $2) on conflict do nothing`, [bora.id, dila.id]))
const cgrp = await as(dila.id, async () => (await q(`select create_group('Okuma grubu', array[$1, $2]::uuid[]) g`, [cem.id, bora.id]))[0].g)
const gcall = await as(cem.id, async () => (await q(`select start_call($1) as c`, [cgrp]))[0].c)
check('grup: arayanla karşılıklı takipleşen kişide çalar', (await as(dila.id, () => q(`select call_should_ring($1) r`, [gcall])))[0].r === true)
check('grup: karşılıklı takip yoksa çalmaz', (await as(bora.id, () => q(`select call_should_ring($1) r`, [gcall])))[0].r === false)
await as(bora.id, () => q(`select join_call($1)`, [gcall]))
check('grup: çalmayan üye de katılabilir', (await as(bora.id, async () => (await q(`select call_heartbeat($1) h`, [gcall]))[0].h)).length === 2)
await as(dila.id, () => q(`select decline_call($1)`, [gcall]))
check('grup: reddetme aramayı bitirmez', (await q(`select ended_at from calls where id=$1`, [gcall]))[0].ended_at === null)

// Genel denetim: yeni eklenen her şey için otomatik kontrol
const noRls = await q(`select tablename from pg_tables where schemaname = 'public' and not rowsecurity`)
check(`tüm tablolarda satır güvenliği (RLS) açık${noRls.length ? ': EKSİK ' + noRls.map(r => r.tablename) : ''}`, noRls.length === 0)
const badDefiner = await q(`select proname from pg_proc where pronamespace = 'public'::regnamespace and prosecdef
                              and not exists (select 1 from unnest(coalesce(proconfig, '{}')) c where c like 'search_path=%')`)
check(`tüm yetkili (security definer) fonksiyonlarda search_path sabit${badDefiner.length ? ': EKSİK ' + badDefiner.map(r => r.proname) : ''}`, badDefiner.length === 0)
// Uygulama tepki/oy/mesaj tepkisini API'nin upsert'üyle yazar: ON CONFLICT DO UPDATE tüm sütunları günceller
console.log('--- Upsert (API ile aynı biçim)')
const upPost = await as(vic.id, async () => (await q(`select create_post('upsert testi', null, null, null, null, array['a','b']) as id`))[0].id)
const upOpt = (await q(`select id from poll_options where post_id=$1 order by position`, [upPost])).map((r) => r.id)
await as(vic.id, () => q(`insert into post_reactions (post_id, user_id, emoji) values ($1, $2, '🔥') on conflict (post_id, user_id) do update set post_id = excluded.post_id, user_id = excluded.user_id, emoji = excluded.emoji`, [upPost, vic.id]))
await as(vic.id, () => q(`insert into post_reactions (post_id, user_id, emoji) values ($1, $2, '❤️') on conflict (post_id, user_id) do update set post_id = excluded.post_id, user_id = excluded.user_id, emoji = excluded.emoji`, [upPost, vic.id]))
check('emoji tepki upsert ile eklenip değiştirildi', (await q(`select emoji from post_reactions where post_id=$1 and user_id=$2`, [upPost, vic.id]))[0]?.emoji === '❤️')
for (const opt of upOpt) await as(vic.id, () => q(`insert into poll_votes (post_id, option_id, user_id) values ($1, $2, $3) on conflict (post_id, user_id) do update set post_id = excluded.post_id, option_id = excluded.option_id, user_id = excluded.user_id`, [upPost, opt, vic.id]))
check('anket oyu upsert ile değiştirildi', (await q(`select option_id from poll_votes where post_id=$1 and user_id=$2`, [upPost, vic.id]))[0]?.option_id === upOpt[1])
const upConv = await as(vic.id, async () => (await q(`select start_direct_conversation($1) as c`, [atk.id]))[0].c)
if ((await q(`select status from conversation_members where conversation_id=$1 and user_id=$2`, [upConv, vic.id]))[0].status === 'request') {
  await as(vic.id, () => q(`select answer_conversation_request($1, true)`, [upConv]))
}
const upMsg = await as(vic.id, async () => (await q(`insert into messages (conversation_id, body) values ($1, 'selam') returning id`, [upConv]))[0].id)
await as(vic.id, () => q(`insert into message_reactions (message_id, user_id, emoji) values ($1, $2, '👍') on conflict (message_id, user_id) do update set message_id = excluded.message_id, user_id = excluded.user_id, emoji = excluded.emoji`, [upMsg, vic.id]))
check('mesaj tepkisi upsert ile eklendi', (await q(`select count(*)::int n from message_reactions where message_id=$1`, [upMsg]))[0].n === 1)
await expectFail('tepki görülemeyen bir paylaşıma taşınamaz', () => as(vic.id, () => q(`update post_reactions set post_id = (select id from posts p where not exists (select 1 from profiles a where a.id = p.author_id and not a.is_private) limit 1) where user_id = $1 and post_id = $2`, [vic.id, upPost])))

console.log('--- Yeniden paylaşıma yorum')
{
  const orig = await as(sara.id, async () => (await q(`select create_post(body => 'yorumlu paylaşım denemesi') as id`))[0].id)
  const getOne = (uid, id) => as(uid, async () => (await q(`select t.j as j from get_posts('post', $1) t(j)`, [id]))[0]?.j)
  let o = await getOne(deniz.id, orig)
  check('paylaşmadan önce my_repost yok', o && o.my_repost === null)
  const rp2 = await as(deniz.id, async () => (await q(`select create_post(repost_of => $1, body => 'buna bayıldım') as id`, [orig]))[0].id)
  o = await getOne(deniz.id, orig)
  check('yorumlu paylaşım my_repost ile geldi', o.my_repost?.id === rp2 && o.my_repost.body === 'buna bayıldım' && o.repost_count === 1)
  check('eski sürümler için reposted_by_me yorumsuzda kaldı', o.reposted_by_me === false)
  await as(deniz.id, () => q(`update posts set body = 'fikrim değişti' where id = $1`, [rp2]))
  check('yorum düzenlendi', (await getOne(deniz.id, orig)).my_repost.body === 'fikrim değişti')
  await as(deniz.id, () => q(`update posts set body = null where id = $1`, [rp2]))
  o = await getOne(deniz.id, orig)
  check('yorum kaldırıldı: düz paylaşım oldu', o.my_repost.body === null && o.reposted_by_me === true)
  await as(sara.id, () => q(`update posts set body = 'sabotaj' where id = $1`, [rp2]))
  check('başkası yorumu değiştiremez', (await getOne(deniz.id, orig)).my_repost.body === null)
  await expectFail('yorum 5000 karakteri geçemez', () => as(deniz.id, () => q(`update posts set body = repeat('a', 5001) where id = $1`, [rp2])))
  check('başkasının görünümünde my_repost yok', (await getOne(sara.id, orig)).my_repost === null)
}

console.log('--- Çevrimiçi durumu (arkadaşlarla sınırlı)')
{
  const mk = async (email, username) => (await q(`insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id`, [email, JSON.stringify({ username })]))[0]
  const [pa, pb, pc, pd] = [await mk('pa@x.com', 'pa'), await mk('pb@x.com', 'pb'), await mk('pc@x.com', 'pc'), await mk('pd@x.com', 'pd')]
  // pa <-> pb karşılıklı takip; pa -> pc tek yönlü; pd ile pa ortak birebir sohbet
  for (const [a, b] of [[pa, pb], [pb, pa], [pa, pc]]) await q(`insert into follows (follower_id, following_id, status) values ($1, $2, 'accepted')`, [a.id, b.id])
  const conv = (await q(`insert into conversations (kind, created_by) values ('direct', $1) returning id`, [pa.id]))[0].id
  await q(`insert into conversation_members (conversation_id, user_id, status) values ($1, $2, 'active'), ($1, $3, 'active')`, [conv, pa.id, pd.id])
  const ping = (u) => as(u.id, async () => (await q(`select presence_ping() ids`))[0].ids ?? [])
  for (const u of [pb, pc, pd]) await ping(u)
  let seen = await ping(pa)
  check(`pa yalnızca karşılıklı takipleştiği ve sohbet ettiği kişileri görür (${seen.length})`, seen.includes(pb.id) && seen.includes(pd.id) && !seen.includes(pc.id))
  check('tek yönlü takip eden göremez', !(await ping(pc)).includes(pa.id))
  await as(pb.id, () => q(`select set_presence_hidden(true)`))
  check('gizleyen görünmez', !(await ping(pa)).includes(pb.id))
  check('gizleyen kimseyi göremez (karşılıklı)', (await ping(pb)).length === 0)
  await as(pb.id, () => q(`select set_presence_hidden(false)`))
  await ping(pb)
  check('gizleme kalkınca yeniden görünür', (await ping(pa)).includes(pb.id))
  await q(`update user_presence set last_seen_at = now() - interval '2 minutes' where user_id = $1`, [pd.id])
  check('90 saniyedir sinyal yoksa çevrimdışı', !(await ping(pa)).includes(pd.id))
  await as(pd.id, () => q(`select presence_ping(false)`))
  check('çıkışta hemen çevrimdışı', (await q(`select last_seen_at from user_presence where user_id = $1`, [pd.id]))[0].last_seen_at === null)
  await q(`insert into user_blocks (blocker_id, blocked_id) values ($1, $2)`, [pb.id, pa.id])
  await ping(pb)
  check('engelleyen ve engellenen birbirini görmez', !(await ping(pa)).includes(pb.id) && !(await ping(pb)).includes(pa.id))
  check('başkasının çevrimiçi kaydı okunamaz', (await as(pa.id, () => q(`select * from user_presence`))).every(r => r.user_id === pa.id))
  await expectFail('çevrimiçi kaydı doğrudan yazılamaz', () => as(pa.id, () => q(`update user_presence set hidden = true where user_id = $1`, [pa.id])).then(async () => {
    if (!(await q(`select hidden from user_presence where user_id = $1`, [pa.id]))[0].hidden) throw new Error('değişmedi')
  }))

  console.log('--- Kişiye özel anlık kanal')
  const rt = async (uid) => q(`select event, payload from realtime.messages where topic = $1 order by id`, ['user:' + uid])
  await q(`delete from realtime.messages`)
  await as(pa.id, () => q(`insert into messages (conversation_id, sender_id, body) values ($1, $2, 'selam')`, [conv, pa.id]))
  const ma = await rt(pa.id), md = await rt(pd.id)
  check('yeni mesaj iki üyenin kanalına gitti', ma.some(e => e.event === 'message' && e.payload.body === 'selam') && md.some(e => e.event === 'message' && e.payload.body === 'selam'))
  check('üye olmayanın kanalına gitmedi', (await rt(pc.id)).length === 0)
  await q(`delete from realtime.messages`)
  await as(pd.id, () => q(`update conversation_members set last_read_at = now() where conversation_id = $1 and user_id = $2`, [conv, pd.id]))
  check('okundu bilgisi sohbetteki herkese', (await rt(pa.id)).some(e => e.event === 'read' && e.payload.user_id === pd.id))
  check('kendi üyeliğim değişince bana membership', (await rt(pd.id)).some(e => e.event === 'membership'))
  await q(`delete from realtime.messages`)
  await as(pa.id, () => q(`insert into follows (follower_id, following_id, status) values ($1, $2, 'accepted') on conflict do nothing`, [pa.id, pd.id]))
  check('bildirim yalnızca alıcının kanalına', (await rt(pd.id)).some(e => e.event === 'notification') && !(await rt(pc.id)).length)
  // Kanal okuma yetkisi
  const canRead = (uid, topic) => as(uid, async () => {
    await q(`select set_config('realtime.topic', $1, false)`, [topic])
    return (await q(`select count(*)::int n from realtime.messages where topic = $1`, [topic]))[0].n
  })
  check('kendi kanalımı okuyabilirim', (await canRead(pd.id, 'user:' + pd.id)) > 0)
  check('başkasının kanalını okuyamam', (await canRead(pc.id, 'user:' + pd.id)) === 0)
  await expectFail('kişiye özel kanala istemci yazamaz', () => as(pc.id, async () => {
    await q(`select set_config('realtime.topic', $1, false)`, ['user:' + pd.id])
    await q(`insert into realtime.messages (topic, extension, event, payload) values ($1, 'broadcast', 'message', '{}')`, ['user:' + pd.id])
  }))
}

console.log('--- Müzik arama önbelleği')
{
  const [mu] = await q(`insert into auth.users (email, raw_user_meta_data) values ('mu@x.com', '{"username":"mu"}') returning id`)
  const items = JSON.stringify([{ s: 'yt', id: 'dQw4w9WgXcQ', t: 'Şarkı', a: 'Sanatçı', d: 212 }])
  await expectFail('arama yapmadan önbelleğe yazılamaz', () => as(mu.id, () => q(`select music_cache_put('tarkan', $1::jsonb, 'imza')`, [items])))
  await as(mu.id, () => q(`select consume_music_search()`))
  await as(mu.id, () => q(`select music_cache_put('tarkan', $1::jsonb, 'imza')`, [items]))
  const row = (await as(mu.id, () => q(`select * from music_search_cache where q = 'tarkan'`)))[0]
  check('arama sonrası önbelleğe yazıldı ve herkes okuyabilir', row?.items?.[0]?.id === 'dQw4w9WgXcQ' && row.sig === 'imza')
  await expectFail('geçersiz parça önbelleğe yazılamaz', () => as(mu.id, () => q(`select music_cache_put('x y', '[{"s":"yt","id":"kısa","t":"a"}]'::jsonb, 'imza')`)))
  await expectFail('önbellek doğrudan değiştirilemez', () => as(mu.id, () => q(`update music_search_cache set sig = 'x' where q = 'tarkan' returning q`).then((r) => { if (!r.length) throw new Error('etkisiz') })))
}

console.log('--- Akışta inceleme')
{
  const [ru] = await q(`insert into auth.users (email, raw_user_meta_data) values ('ru@x.com', '{"username":"ru"}') returning id`)
  const [rv] = await q(`insert into auth.users (email, raw_user_meta_data) values ('rv@x.com', '{"username":"rv"}') returning id`)
  const [w] = await q(`insert into works (type, title, source) values ('book', 'İnceleme Kitabı', 'manual') returning id`)
  const pid = await as(ru.id, async () => {
    const [e] = await q(`insert into library_entries (work_id, status, rating, review, review_spoiler) values ($1, 'completed', 9, 'Harika bir kitap', true) returning id`, [w.id])
    return (await q(`insert into posts (body, work_id, entry_id) values ('Bitirdim', $1, $2) returning id`, [w.id, e.id]))[0].id
  })
  const one = async () => (await as(rv.id, () => q(`select t.j as j from get_posts('post', $1) t(j)`, [pid])))[0]?.j
  const j = await one()
  check('akıştaki paylaşımda inceleme ve spoiler bilgisi geliyor', j?.entry?.review === 'Harika bir kitap' && j.entry.review_spoiler === true && j.entry.rating === 9)
  await as(ru.id, () => q(`update library_entries set review = 'Düzenlendi' where work_id = $1`, [w.id]))
  check('inceleme düzenlenince paylaşımda da güncel', (await one())?.entry?.review === 'Düzenlendi')
}

console.log('--- Sohbette fotoğraf ve dosya')
{
  const up = (uid, name, mime = 'image/webp', size = 1000) =>
    as(uid, () => q(`insert into storage.objects (bucket_id, name, metadata) values ('chat-files', $1, $2)`, [name, { mimetype: mime, size }]))
  const p1 = `${conv}/${sara.id}/a.webp`
  await up(sara.id, p1)
  await expectFail('başkasının klasörüne dosya yüklenemez', () => up(sara.id, `${conv}/${ali.id}/b.webp`))
  await expectFail('üyesi olmadığın sohbete dosya yüklenemez', () => up(ali2.id, `${conv}/${ali2.id}/c.webp`))
  await expectFail('çalıştırılabilir dosya yüklenemez', () => up(sara.id, `${conv}/${sara.id}/kurulum.EXE`, 'application/x-msdownload'))
  await expectFail('geçersiz klasör adı', () => up(sara.id, `../${sara.id}/x.webp`))
  await as(ali.id, async () => check('sohbetteki kişi dosyayı görür', (await q(`select 1 from storage.objects where name=$1`, [p1])).length === 1))
  await as(ali2.id, async () => check('dışarıdan biri dosyayı göremez', (await q(`select 1 from storage.objects where name=$1`, [p1])).length === 0))

  const send = (uid, a, body = null) => as(uid, () => q(`insert into messages (conversation_id, body, attachment) values ($1, $2, $3) returning attachment, body`, [conv, body, a]))
  const [img] = await send(sara.id, { path: p1, name: 'a.webp', kind: 'image', size: 999999999, w: 800, h: 600, auto_body: true, evil: 'x' }, '📷 Fotoğraf')
  check('ek sunucu bilgileriyle yazıldı (gerçek boyut, bilinmeyen alan yok)', img.attachment.size === 1000 && !('evil' in img.attachment) && img.attachment.kind === 'image' && img.attachment.auto_body === true)
  check('fotoğraf kalıcı (son tarih yok)', !('expires_at' in img.attachment))
  await expectFail('aynı dosya ikinci kez eklenemez', () => send(sara.id, { path: p1, name: 'a.webp', kind: 'image' }))
  await expectFail('yüklenmemiş dosya eklenemez', () => send(sara.id, { path: `${conv}/${sara.id}/yok.pdf`, name: 'yok.pdf', kind: 'file' }))
  await expectFail('başkasının dosyası mesaja eklenemez', () => send(ali.id, { path: `${conv}/${sara.id}/x.pdf`, name: 'x.pdf', kind: 'file' }))

  const p2 = `${conv}/${sara.id}/rapor.pdf`
  await up(sara.id, p2, 'application/pdf', 5000)
  const [doc] = await send(sara.id, { path: p2, name: 'rapor.pdf', kind: 'image' })
  check('resim olmayan dosya "dosya" sayılır ve 30 gün sonra silinir', doc.attachment.kind === 'file' && new Date(doc.attachment.expires_at) > new Date(Date.now() + 29 * 864e5))
  check('metinsiz ekli mesaj gönderilebilir', doc.body === null)

  const [m] = await q(`select id from messages where attachment->>'path' = $1`, [p1])
  await expectFail('ek sonradan değiştirilemez', () => as(sara.id, () => q(`update messages set attachment = '{"path":"x","kind":"file"}' where id=$1`, [m.id])))
  await as(sara.id, () => q(`update messages set body = 'Kapak tasarımı' where id=$1`, [m.id]))
  check('metin düzenlenince otomatik metin işareti kalkar', !('auto_body' in (await q(`select attachment from messages where id=$1`, [m.id]))[0].attachment))
  await as(sara.id, () => q(`update messages set deleted_at = now() where id=$1`, [m.id]))
  check('geri alınan mesajın eki kalkar', (await q(`select attachment from messages where id=$1`, [m.id]))[0].attachment === null)

  // 30 gün geçmiş gibi yap (tetikleyiciyi atlayarak)
  await db.exec(`alter table messages disable trigger messages_before_update`)
  await q(`update messages set attachment = attachment || '{"expires_at":"2000-01-01T00:00:00Z"}' where attachment->>'path' = $1`, [p2])
  await db.exec(`alter table messages enable trigger messages_before_update`)
  await as(ali.id, async () => check('süresi dolan dosya alıcıya kapanır', (await q(`select 1 from storage.objects where name=$1`, [p2])).length === 0))
  await as(sara.id, async () => check('gönderen silebilmek için görür', (await q(`select 1 from storage.objects where name=$1`, [p2])).length === 1))
  await q(`update storage.objects set created_at = now() - interval '2 days' where name = $1`, [p1])
  const due = await as(sara.id, () => q(`select path, message_id from my_chat_files_due(10)`))
  check('temizlik: süresi dolan dosya ve sahipsiz yükleme bulunur', due.some((r) => r.path === p2 && r.message_id) && due.some((r) => r.path === p1 && !r.message_id))
  check('başkasının temizlik listesi boş', (await as(ali.id, () => q(`select path from my_chat_files_due(10)`))).length === 0)
  const docId = due.find((r) => r.path === p2).message_id
  await as(sara.id, () => q(`select chat_files_mark_purged($1)`, [[docId]]))
  check('dosya silinmeden "silindi" işareti konmaz', !('purged' in (await q(`select attachment from messages where id=$1`, [docId]))[0].attachment))
  await q(`delete from storage.objects where name = $1`, [p2])
  await as(ali.id, () => q(`select chat_files_mark_purged($1)`, [[docId]]))
  check('başkası işaret koyamaz', !('purged' in (await q(`select attachment from messages where id=$1`, [docId]))[0].attachment))
  await as(sara.id, () => q(`select chat_files_mark_purged($1)`, [[docId]]))
  check('silinen dosya işaretlenir ve listeden düşer', !!(await q(`select attachment from messages where id=$1`, [docId]))[0].attachment.purged
    && !(await as(sara.id, () => q(`select path from my_chat_files_due(10)`))).some((r) => r.path === p2))
}

console.log('--- Birlikte okuma daveti: kabul / reddet / geri çek')
{
  const mk = async (e) => (await q(`insert into auth.users (email) values ($1) returning id`, [e]))[0].id
  const A = await mk('inv-a@x.com'), B = await mk('inv-b@x.com'), C = await mk('inv-c@x.com')
  await q(`update profiles set onboarded = true where id = any($1)`, [[A, B, C]])
  await q(`insert into follows (follower_id, following_id, status) values ($1,$2,'accepted'),($2,$1,'accepted'),($1,$3,'accepted'),($3,$1,'accepted')`, [A, B, C])
  const [bk] = await as(A, () => q(`insert into works (type, title, page_count, created_by) values ('book', 'Davet Kitabı', 100, $1) returning id`, [A]))
  const stops = JSON.stringify([{ label: 's. 1-50', end_at: 50 }, { label: 's. 51-100', end_at: 100 }])
  const duo = (await as(A, () => q(`select create_group('İkimiz', array[$1::uuid]) c`, [B])))[0].c
  const start = () => as(A, async () => (await q(`select create_readalong($1, null, $2, 'page', $3::jsonb) id`, [duo, bk.id, stops]))[0].id)
  const st = async (ra) => (await q(`select status, current_stop from readalongs where id=$1`, [ra]))[0]

  let ra = await start()
  check('davet kabul edilmeden başlatan tek başına ilerleyemez', (await as(A, () => q(`select readalong_mark($1, 1) r`, [ra])))[0].r.advanced === false && (await st(ra)).current_stop === 1)
  await expectFail('başlatan kendi davetini reddedemez', () => as(A, () => q(`select readalong_decline($1)`, [ra])))
  await as(B, () => q(`select readalong_decline($1)`, [ra]))
  check('tek davetli reddedince okuma iptal olur', (await st(ra)).status === 'cancelled')
  check('başlatana reddedildi bildirimi gider', (await q(`select count(*)::int n from notifications where user_id=$1 and kind='readalong_declined' and readalong_id=$2`, [A, ra]))[0].n === 1)

  ra = await start()
  await as(A, () => q(`select readalong_mark($1, 1)`, [ra]))
  await as(B, () => q(`select readalong_join($1)`, [ra]))
  check('kabul eden bitirince durak açılır', (await as(B, () => q(`select readalong_mark($1, 1) r`, [ra])))[0].r.advanced === true && (await st(ra)).current_stop === 2)
  await as(B, () => q(`select readalong_leave($1)`, [ra]))
  check('katılan tek kişi ayrılınca okuma kapanır', (await st(ra)).status === 'cancelled')

  ra = await start()
  await as(A, () => q(`select readalong_cancel($1)`, [ra]))
  check('başlatan daveti geri çekebilir', (await st(ra)).status === 'cancelled')

  const trio = (await as(A, () => q(`select create_group('Üçümüz', array[$1::uuid, $2::uuid]) c`, [B, C])))[0].c
  const r3 = (await as(A, () => q(`select create_readalong($1, null, $2, 'page', $3::jsonb) id`, [trio, bk.id, stops])))[0].id
  await as(B, () => q(`select readalong_decline($1)`, [r3]))
  check('grupta biri reddedince diğer davetli için sürer', (await st(r3)).status === 'active')
  check('reddeden üye listesinde görünmez', !(await as(A, () => q(`select readalong_get($1) r`, [r3])))[0].r.members.some((m) => m.id === B))
  await as(B, () => q(`select readalong_join($1)`, [r3]))
  check('reddettikten sonra yine katılabilir', (await q(`select status from readalong_members where readalong_id=$1 and user_id=$2`, [r3, B]))[0].status === 'joined')
}

console.log('--- Sohbet dosyaları B2 deposunda')
{
  const reg = (uid, path, size = 2000, mime = 'image/png') => as(uid, () => q(`select chat_upload_register($1, $2, $3)`, [path, size, mime]))
  const b1 = `${conv}/${sara.id}/b2-foto.png`
  await reg(sara.id, b1)
  await expectFail('başkasının klasörüne B2 kaydı açılamaz', () => reg(sara.id, `${conv}/${ali.id}/x.png`))
  await expectFail('üyesi olmadığın sohbete B2 kaydı açılamaz', () => reg(ali2.id, `${conv}/${ali2.id}/x.png`))
  await expectFail('10 MB üstü B2 kaydı açılamaz', () => reg(sara.id, `${conv}/${sara.id}/dev.png`, 20 * 1024 * 1024))
  await expectFail('çalıştırılabilir B2 kaydı açılamaz', () => reg(sara.id, `${conv}/${sara.id}/kur.exe`))
  await expectFail('kayıt tablosuna doğrudan yazılamaz', () => as(sara.id, () => q(`insert into chat_uploads (path, uploader, size, mime) values ($1, $2, 1, 'x')`, [`${conv}/${sara.id}/d.png`, sara.id])))
  check('başkasının yükleme kaydı görünmez', (await as(ali.id, () => q(`select 1 from chat_uploads where path=$1`, [b1]))).length === 0)

  const send = (uid, a) => as(uid, () => q(`insert into messages (conversation_id, attachment) values ($1, $2) returning attachment`, [conv, a]))
  await expectFail('B2 kaydı olmayan ek gönderilemez', () => send(sara.id, { path: `${conv}/${sara.id}/yok.png`, kind: 'image', store: 'b2' }))
  const [m] = await send(sara.id, { path: b1, name: 'foto.png', kind: 'image', store: 'b2', size: 1 })
  check('B2 eki sunucu bilgileriyle yazıldı', m.attachment.store === 'b2' && m.attachment.size === 2000 && m.attachment.mime === 'image/png' && m.attachment.kind === 'image')
  await expectFail('B2 eki ikinci kez kullanılamaz', () => send(sara.id, { path: b1, kind: 'image', store: 'b2' }))

  const b2 = `${conv}/${sara.id}/b2-rapor.pdf`
  await reg(sara.id, b2, 3000, 'application/pdf')
  const [d] = await send(sara.id, { path: b2, name: 'rapor.pdf', kind: 'file', store: 'b2' })
  const orphan = `${conv}/${sara.id}/b2-sahipsiz.png`
  await reg(sara.id, orphan)
  await q(`update chat_uploads set created_at = now() - interval '2 days' where path = $1`, [orphan])
  await db.exec(`alter table messages disable trigger messages_before_update`)
  await q(`update messages set attachment = attachment || '{"expires_at":"2000-01-01T00:00:00Z"}' where attachment->>'path' = $1`, [b2])
  await db.exec(`alter table messages enable trigger messages_before_update`)
  const due = await as(sara.id, () => q(`select path, message_id, store from my_chat_files_due(50)`))
  check('temizlik B2 dosyalarını deposuyla listeler', due.some((r) => r.path === b2 && r.store === 'b2' && r.message_id) && due.some((r) => r.path === orphan && r.store === 'b2' && !r.message_id))
  check('kullanılan B2 yüklemesi sahipsiz sayılmaz', !due.some((r) => r.path === b1))
  const id = due.find((r) => r.path === b2).message_id
  await as(sara.id, () => q(`select chat_files_mark_purged($1)`, [[id]]))
  check('B2 kaydı silinmeden "silindi" işareti konmaz', !('purged' in (await q(`select attachment from messages where id=$1`, [id]))[0].attachment))
  await as(ali.id, () => q(`select chat_upload_forget($1)`, [[b2]]))
  check('başkası B2 kaydını silemez', (await q(`select 1 from chat_uploads where path=$1`, [b2])).length === 1)
  await as(sara.id, () => q(`select chat_upload_forget($1)`, [[b2, orphan]]))
  await as(sara.id, () => q(`select chat_files_mark_purged($1)`, [[id]]))
  check('B2 dosyası silinince mesaj işaretlenir', !!(await q(`select attachment from messages where id=$1`, [id]))[0].attachment.purged)
  check('B2 eki süresi dolunca alıcıya kapanır', !(await as(ali.id, () => q(`select chat_file_access($1, false) a`, [b2])))[0].a)
}

console.log('--- Okuyacağım sırası')
{
  const [qu] = await q(`insert into auth.users (email) values ('queue@x.com') returning id`)
  const ids = await as(qu.id, async () => {
    const ws = (await q(`insert into works (type, title, created_by) select 'book', 'Sıra ' || g, $1 from generate_series(1, 3) g returning id`, [qu.id])).map((r) => r.id)
    const out = []
    for (const w of ws) out.push((await q(`insert into library_entries (work_id, status) values ($1, 'planned') returning id`, [w]))[0].id)
    return out
  })
  const before = new Map((await q(`select id, updated_at from library_entries where id = any($1)`, [ids])).map((r) => [r.id, +r.updated_at]))
  await new Promise((r) => setTimeout(r, 20))
  await as(qu.id, () => q(`select set_queue_order($1)`, [[ids[2], ids[0], ids[1]]]))
  const rows = await q(`select id, queue_pos, updated_at from library_entries where id = any($1) order by queue_pos`, [ids])
  check('sıra kaydedildi', rows.map((r) => r.id).join() === [ids[2], ids[0], ids[1]].join())
  check('yalnızca sıra değişince "son güncellenen" bozulmaz', rows.every((r) => +r.updated_at === before.get(r.id)))
  await as(qu.id, () => q(`update library_entries set rating = 7 where id = $1`, [ids[0]]))
  check('başka alan değişince güncellenme zamanı yenilenir', +(await q(`select updated_at from library_entries where id=$1`, [ids[0]]))[0].updated_at > before.get(ids[0]))
  await as(sara.id, () => q(`select set_queue_order($1)`, [[ids[1], ids[0], ids[2]]]))
  check('başkasının sırası değiştirilemez', (await q(`select queue_pos from library_entries where id=$1`, [ids[1]]))[0].queue_pos === 3)
  await expectFail('çok uzun sıra reddedildi', () => as(qu.id, () => q(`select set_queue_order(array_fill(gen_random_uuid(), array[2001]))`)))
}

console.log('--- Okuma günlüğü, oturumlar, istatistik')
const [rd] = await q(`insert into auth.users (email) values ('reader@x.com') returning id`)
const [rf] = await q(`insert into auth.users (email) values ('friend@x.com') returning id`)
const [rx] = await q(`insert into auth.users (email) values ('stranger@x.com') returning id`)
await q(`update profiles set onboarded = true where id = any($1)`, [[rd.id, rf.id, rx.id]])
await q(`insert into follows (follower_id, following_id, status) values ($1, $2, 'accepted'), ($2, $1, 'accepted')`, [rd.id, rf.id])
const [lw] = await as(rd.id, () => q(`insert into works (type, title, creators, page_count, created_by) values ('book', 'Uzun Kitap', '{Yazar A}', 300, $1) returning id`, [rd.id]))
const [sw] = await as(rd.id, () => q(`insert into works (type, title, episode_count, created_by) values ('series', 'Dizi', 10, $1) returning id`, [rd.id]))
const logSum = async (uid, unit) => Number((await q(`select coalesce(sum(amount),0) s from reading_log where user_id=$1 and unit=$2`, [uid, unit]))[0].s)
{
  await as(rd.id, async () => {
    await q(`insert into library_entries (work_id, status, progress) values ($1, 'in_progress', 20)`, [lw.id])
    await q(`update library_entries set progress = 50 where work_id = $1`, [lw.id])
    await q(`update library_entries set progress = 30 where work_id = $1`, [lw.id])
    await q(`update library_entries set progress = 80 where work_id = $1`, [lw.id])
    await q(`update library_entries set progress = 9999 where work_id = $1`, [lw.id]).catch(() => {})
  })
  check('sayfa ilerlemesi günlüğe yazıldı, geri alıp ileri almak şişirmez, kitap uzunluğu aşılamaz', await logSum(rd.id, 'page') === 300)
  await expectFail('en yüksek ilerleme elle yazılamaz', () => as(rd.id, () => q(`update library_entries set progress_high = 0 where work_id = $1`, [lw.id])))
  await as(rd.id, () => q(`insert into library_entries (work_id, status, progress) values ($1, 'in_progress', 3)`, [sw.id]))
  check('dizi bölümü günlüğe yazıldı', await logSum(rd.id, 'episode') === 3)
  const [iw] = await as(rd.id, () => q(`insert into works (type, title, page_count, created_by) values ('book', 'İçe aktarılan', 200, $1) returning id`, [rd.id]))
  await as(rd.id, () => q(`insert into library_entries (work_id, status, progress, finished_at) values ($1, 'completed', 200, '2020-05-01')`, [iw.id]))
  check('içe aktarılan bitmiş kitap günlüğe yazılmaz', await logSum(rd.id, 'page') === 300)
  await expectFail('günlüğe elle yazılamaz', () => as(rd.id, () => q(`insert into reading_log (user_id, work_id, day, unit, amount) values ($1, $2, current_date, 'page', 500)`, [rd.id, lw.id])))
  await expectFail('günlük fonksiyonu doğrudan çağrılamaz', () => as(rd.id, () => q(`select log_reading_progress($1, $2, 0, 300)`, [rd.id, lw.id])))

  // Oturumlar
  const s1 = (await as(rd.id, () => q(`select * from start_reading_session($1)`, [lw.id])))[0]
  check('sayaç başladı', !!s1.id && !s1.ended_at)
  const sh = (await as(rd.id, () => q(`select * from stop_reading_session()`)))[0]
  check('1 dakikadan kısa oturum kaydedilmez', !sh.id && (await q(`select count(*)::int n from reading_sessions where user_id=$1`, [rd.id]))[0].n === 0)
  await as(rd.id, () => q(`select start_reading_session($1)`, [lw.id]))
  await q(`update reading_sessions set started_at = now() - interval '45 minutes' where user_id=$1 and ended_at is null`, [rd.id])
  await as(rd.id, () => q(`select start_reading_session($1)`, [sw.id]))
  const done = await q(`select minutes, manual from reading_sessions where user_id=$1 and ended_at is not null`, [rd.id])
  check('yeni sayaç çalışanı bitirir, süre sunucuda hesaplanır', done.length === 1 && done[0].minutes === 45 && !done[0].manual)
  await q(`update reading_sessions set started_at = now() - interval '30 hours' where user_id=$1 and ended_at is null`, [rd.id])
  const capped = (await as(rd.id, () => q(`select * from stop_reading_session()`)))[0]
  check('unutulan sayaç en çok 10 saat sayılır', capped.minutes === 600)
  await as(rd.id, () => q(`select add_reading_session($1, current_date - 1, 40)`, [lw.id]))
  await expectFail('gelecek güne elle oturum eklenemez', () => as(rd.id, () => q(`select add_reading_session($1, current_date + 1, 40)`, [lw.id])))
  await expectFail('10 saatten uzun elle oturum eklenemez', () => as(rd.id, () => q(`select add_reading_session($1, current_date, 700)`, [lw.id])))
  await expectFail('kütüphanede olmayan esere oturum açılamaz', () => as(rx.id, () => q(`select start_reading_session($1)`, [lw.id])))
  await expectFail('oturum tablosuna doğrudan yazılamaz', () => as(rd.id, () => q(`insert into reading_sessions (user_id, work_id, day, minutes, ended_at) values ($1, $2, current_date, 500, now())`, [rd.id, lw.id])))
  check('başkasının oturumları görünmez', (await as(rx.id, () => q(`select * from reading_sessions where user_id=$1`, [rd.id]))).length === 0)

  // İstatistik
  await as(rd.id, () => q(`update library_entries set status = 'completed', rating = 9 where work_id = $1`, [lw.id]))
  const st = (await as(rd.id, () => q(`select reading_stats($1, null) r`, [rd.id])))[0].r
  check('istatistik: sayfa, bölüm, süre, kitap, seri', st.totals.pages === 300 && st.totals.episodes === 3 && st.totals.minutes === 685
    && st.totals.books === 2 && st.streak >= 1 && st.months.length === 12 && st.creators[0]?.name === 'Yazar A' && st.ratings[8].count === 1)
  await q(`update profiles set is_private = true where id=$1`, [rd.id])
  check('gizli hesabın istatistiği yabancıya kapalı, takipçiye açık',
    (await as(rx.id, () => q(`select reading_stats($1, null) r`, [rd.id])))[0].r.can_view === false
    && (await as(rf.id, () => q(`select reading_stats($1, null) r`, [rd.id])))[0].r.can_view === true)
  await q(`update profiles set is_private = false where id=$1`, [rd.id])
  const st26 = (await as(rd.id, () => q(`select reading_stats($1, extract(year from now())::int) r`, [rd.id])))[0].r
  check('yıl seçince içe aktarılan eski yıl sayılmaz', st26.totals.books === 1 && st26.years.includes(2020))
}

console.log('--- Yarışmalar')
{
  await as(rf.id, () => q(`insert into library_entries (work_id, status, progress) values ($1, 'in_progress', 10)`, [lw.id]))
  const cid = (await as(rd.id, () => q(`select create_challenge('Kim çok okur', 'pages', now(), now() + interval '9 days', $1) id`, [[rf.id, rx.id]])))[0].id
  await expectFail('geçmişte başlayan yarışma kurulamaz', () => as(rd.id, () => q(`select create_challenge('Eski', 'pages', now() - interval '8 days', now() + interval '1 day', '{}')`)))
  await q(`update challenges set starts_at = now() - interval '8 days', ends_at = now() + interval '1 day' where id=$1`, [cid])
  const mem = await q(`select user_id, status from challenge_members where challenge_id=$1`, [cid])
  check('yalnızca karşılıklı takipleşilen davet edilir', mem.length === 2 && mem.some((m) => m.user_id === rf.id && m.status === 'invited'))
  check('davet bildirimi gitti', (await q(`select 1 from notifications where user_id=$1 and kind='challenge_invite' and challenge_id=$2`, [rf.id, cid])).length === 1)
  check('davetli olmayan yarışmayı göremez', (await as(rx.id, () => q(`select * from challenges where id=$1`, [cid]))).length === 0
    && (await as(rx.id, () => q(`select challenge_board($1) b`, [cid])))[0].b === null)
  await as(rf.id, () => q(`select answer_challenge($1, true)`, [cid]))
  const board = (await as(rf.id, () => q(`select challenge_board($1) b`, [cid])))[0].b
  const sc = Object.fromEntries(board.members.map((m) => [m.id, m.score]))
  check('sıralama tablosu puanları günlükten hesaplar', sc[rd.id] === 300 && sc[rf.id] === 10)
  await expectFail('yarışma tablosuna doğrudan yazılamaz', () => as(rf.id, () => q(`update challenges set winner_ids = array[$1::uuid] where id=$2`, [rf.id, cid])))
  await expectFail('sonuçlandırma doğrudan çağrılamaz', () => as(rf.id, () => q(`select finalize_challenge($1)`, [cid])))
  await q(`update reading_log set created_at = created_at - interval '1 hour'`)
  await q(`update reading_sessions set started_at = started_at - interval '1 hour', ended_at = ended_at - interval '1 hour'`)
  await q(`update challenges set ends_at = now() - interval '1 minute' where id=$1`, [cid])
  const fin = (await as(rf.id, () => q(`select challenge_board($1) b`, [cid])))[0].b
  check('bitince kazanan belirlenir', fin.challenge.finalized_at && fin.challenge.winner_ids.length === 1 && fin.challenge.winner_ids[0] === rd.id)
  check('kazanana bildirim ve 150 puan', (await q(`select 1 from notifications where user_id=$1 and kind='challenge_won'`, [rd.id])).length === 1
    && (await q(`select amount from point_events where user_id=$1 and kind='challenge'`, [rd.id]))[0]?.amount === 150)
  const ach = (await as(rd.id, () => q(`select check_achievements() a`))).map((r) => r.a.id)
  check('kazanınca başarım (kutlama + paylaşma)', ach.includes('challenge_win_1') && ach.includes('reading_hours_10'))
  const mine = (await as(rd.id, () => q(`select my_challenges() c`)))[0].c
  check('yarışmalarım listesi', mine.length === 1 && mine[0].i_won && mine[0].my_rank === 1)
  const lb = (await as(rd.id, () => q(`select monthly_leaderboard('pages') l`)))[0].l
  check('aylık sıralama: ben + takip ettiklerim', lb.length === 2 && lb[0].id === rd.id && lb[0].score === 300)
  const solo = (await as(rx.id, () => q(`select create_challenge('Yalnız', 'books', now(), now() + interval '8 days', '{}') id`)))[0].id
  await q(`update challenges set starts_at = now() - interval '9 days', ends_at = now() - interval '1 minute' where id=$1`, [solo])
  await as(rx.id, () => q(`select challenge_board($1)`, [solo]))
  check('tek kişilik yarışmada kazanan ve puan yok', (await q(`select winner_ids from challenges where id=$1`, [solo]))[0].winner_ids.length === 0)
}

console.log('--- Ödünç')
{
  const lid = (await as(rd.id, () => q(`select add_loan($1, 'lent', $2, null, current_date - 20, current_date - 1, 'Dikkatli oku') id`, [lw.id, rf.id])))[0].id
  check('ödünç iki tarafta da görünür', (await as(rf.id, () => q(`select * from loans where id=$1`, [lid]))).length === 1
    && (await as(rx.id, () => q(`select * from loans where id=$1`, [lid]))).length === 0)
  check('karşı tarafa bildirim', (await q(`select 1 from notifications where user_id=$1 and kind='loan_added' and loan_id=$2`, [rf.id, lid])).length === 1)
  await expectFail('karşılıklı takipleşmeyen kişiyle ödünç kaydı açılamaz', () => as(rd.id, () => q(`select add_loan($1, 'lent', $2, null)`, [lw.id, rx.id])))
  await expectFail('ödünç tablosuna doğrudan yazılamaz', () => as(rf.id, () => q(`update loans set status='returned' where id=$1`, [lid])))
  const n = (await as(rd.id, () => q(`select loan_due_check() n`)))[0].n
  check('geciken ödünç için bir kez bildirim', n === 1 && (await as(rd.id, () => q(`select loan_due_check() n`)))[0].n === 0
    && (await q(`select count(*)::int c from notifications where kind='loan_due' and loan_id=$1`, [lid]))[0].c === 2)
  check('ödünç alan "geri verdim" der, onay bekler', (await as(rf.id, () => q(`select loan_returned($1) r`, [lid])))[0].r === 'return_claimed')
  check('veren onaylar', (await as(rd.id, () => q(`select loan_returned($1) r`, [lid])))[0].r === 'returned'
    && (await q(`select returned_on from loans where id=$1`, [lid]))[0].returned_on)
  const l2 = (await as(rd.id, () => q(`select add_loan($1, 'borrowed', null, 'Kütüphane') id`, [lw.id])))[0].id
  check('serbest isimle ödünç aldım', (await q(`select lender_name, borrower_id from loans where id=$1`, [l2]))[0].lender_name === 'Kütüphane')
  check('serbest isimli kaydı kendim kapatırım', (await as(rd.id, () => q(`select loan_returned($1) r`, [l2])))[0].r === 'returned')
  const l3 = (await as(rd.id, () => q(`select add_loan($1, 'lent', $2, null) id`, [lw.id, rf.id])))[0].id
  await as(rf.id, () => q(`select remove_loan($1)`, [l3]))
  check('karşı taraf yanlış kaydı kendinden gizler', (await as(rf.id, () => q(`select * from loans where id=$1`, [l3]))).length === 0
    && (await as(rd.id, () => q(`select * from loans where id=$1`, [l3]))).length === 1)
}

console.log('--- Birlikte okuma')
{
  const mk = async (e) => (await q(`insert into auth.users (email) values ($1) returning id`, [e]))[0].id
  const A = await mk('ra-a@x.com'), B = await mk('ra-b@x.com'), C = await mk('ra-c@x.com'), D = await mk('ra-d@x.com')
  await q(`update profiles set onboarded = true where id = any($1)`, [[A, B, C, D]])
  await q(`insert into follows (follower_id, following_id, status) values ($1,$2,'accepted'),($2,$1,'accepted'),($1,$3,'accepted'),($3,$1,'accepted')`, [A, B, C])
  const g = (await as(A, () => q(`select create_group('Okuma grubu', array[$1::uuid, $2::uuid]) c`, [B, C])))[0].c
  const [bk] = await as(A, () => q(`insert into works (type, title, page_count, created_by) values ('book', 'Ortak Kitap', 150, $1) returning id`, [A]))
  await as(C, () => q(`insert into library_entries (work_id, status) values ($1, 'planned')`, [bk.id]))
  const stops = JSON.stringify([{ label: 's. 1-50', end_at: 50 }, { label: 's. 51-100', end_at: 100 }, { label: 's. 101-150', end_at: 150 }])
  const ra = (await as(A, () => q(`select create_readalong($1, null, $2, 'page', $3::jsonb) id`, [g, bk.id, stops])))[0].id
  const mem = await q(`select user_id, status from readalong_members where readalong_id=$1`, [ra])
  check('gruptakiler davetli, başlatan katıldı', mem.length === 3 && mem.find((m) => m.user_id === A).status === 'joined' && mem.filter((m) => m.status === 'invited').length === 2)
  check('başlama bildirimi gitti', (await q(`select count(*)::int n from notifications where kind='readalong_started' and readalong_id=$1`, [ra]))[0].n === 2)
  await expectFail('aynı sohbette ikinci birlikte okuma açılamaz', () => as(B, () => q(`select create_readalong($1, null, $2, 'page', $3::jsonb)`, [g, bk.id, stops])))
  await expectFail('sohbette olmayan başlatamaz', () => as(D, () => q(`select create_readalong($1, null, $2, 'page', $3::jsonb)`, [g, bk.id, stops])))
  await expectFail('sıralı olmayan duraklar reddedilir', () => as(A, () => q(`select readalong_set_stops($1, $2::jsonb)`, [ra, JSON.stringify([{ label: 'x', end_at: 90 }, { label: 'y', end_at: 10 }])])))
  check('dışarıdan görülemez', (await as(D, () => q(`select readalong_get($1) r`, [ra])))[0].r === null
    && (await as(D, () => q(`select * from readalongs where id=$1`, [ra]))).length === 0)
  await expectFail('tabloya doğrudan yazılamaz', () => as(A, () => q(`update readalongs set current_stop = 3 where id=$1`, [ra])))
  await expectFail('üye tablosuna doğrudan yazılamaz', () => as(A, () => q(`insert into readalong_members (readalong_id, user_id, status) values ($1, $2, 'joined')`, [ra, D])))
  await as(B, () => q(`select readalong_join($1)`, [ra]))
  await as(C, () => q(`select readalong_join($1)`, [ra]))
  check('herkes bitirmeden ilerlemez', (await as(A, () => q(`select readalong_mark($1, 1) r`, [ra])))[0].r.advanced === false
    && (await as(B, () => q(`select readalong_mark($1, 1) r`, [ra])))[0].r.advanced === false)
  await expectFail('açılmamış durak işaretlenemez', () => as(C, () => q(`select readalong_mark($1, 2)`, [ra])))
  await as(A, () => q(`select readalong_nudge($1, $2)`, [ra, C]))
  check('dürtme bildirimi', (await q(`select 1 from notifications where user_id=$1 and kind='readalong_nudge'`, [C])).length === 1)
  await expectFail('12 saatte bir dürtülür', () => as(B, () => q(`select readalong_nudge($1, $2)`, [ra, C])))
  await expectFail('bitirmiş biri dürtülemez', () => as(C, () => q(`select readalong_nudge($1, $2)`, [ra, A])))
  check('son kişi bitirince sonraki durak açılır', (await as(C, () => q(`select readalong_mark($1, 1) r`, [ra])))[0].r.advanced === true
    && (await q(`select current_stop from readalongs where id=$1`, [ra]))[0].current_stop === 2)
  check('durak açıldı bildirimi', (await q(`select count(*)::int n from notifications where kind='readalong_stop_open' and readalong_id=$1`, [ra]))[0].n === 2)
  const le = (await q(`select status, progress from library_entries where user_id=$1 and work_id=$2`, [C, bk.id]))[0]
  check('kütüphane ilerlemesi durağa göre güncellendi', le.status === 'in_progress' && le.progress === 50)
  // Tartışma
  await as(A, () => q(`select readalong_post($1, 0, 'Başlıyoruz!')`, [ra]))
  await expectFail('bitirmediği durağa yazamaz', () => as(B, () => q(`select readalong_post($1, 2, 'spoiler')`, [ra])))
  await as(A, () => q(`select readalong_mark($1, 2)`, [ra]))
  await as(A, () => q(`select readalong_post($1, 2, 'O sahne!')`, [ra]))
  const pb = (await as(B, () => q(`select readalong_posts_for($1) p`, [ra])))[0].p
  check('spoiler kilitli: bitirmeyen göremez, sayısını görür', pb.posts.length === 1 && pb.locked['2'] === 1)
  check('bitiren görür', (await as(A, () => q(`select readalong_posts_for($1) p`, [ra])))[0].p.posts.length === 2)
  check('tabloda da spoiler süzülür', (await as(B, () => q(`select stop from readalong_posts where readalong_id=$1`, [ra]))).length === 1
    && (await as(D, () => q(`select * from readalong_stops where readalong_id=$1`, [ra]))).length === 0)
  check('yabancı tartışmayı göremez', (await as(D, () => q(`select readalong_posts_for($1) p`, [ra])))[0].p === null)
  // Beklemeden aç
  await expectFail('3 gün dolmadan beklemeden açılamaz', () => as(A, () => q(`select readalong_force_advance($1)`, [ra])))
  await q(`update readalongs set stop_opened_at = now() - interval '4 days' where id=$1`, [ra])
  await expectFail('yönetici olmayan beklemeden açamaz', () => as(C, () => q(`select readalong_force_advance($1)`, [ra])))
  await as(A, () => q(`select readalong_force_advance($1)`, [ra]))
  check('başlatan 3 gün sonra beklemeden açtı', (await q(`select current_stop from readalongs where id=$1`, [ra]))[0].current_stop === 3)
  // Canlı seans
  await as(B, () => q(`select readalong_live_start($1, 30)`, [ra]))
  check('canlı seans bildirimi', (await q(`select count(*)::int n from notifications where kind='readalong_live' and readalong_id=$1`, [ra]))[0].n === 2)
  await expectFail('aynı anda ikinci canlı seans açılamaz', () => as(C, () => q(`select readalong_live_start($1, 30)`, [ra])))
  await as(C, () => q(`select readalong_live_join($1, true)`, [ra]))
  const live = (await as(A, () => q(`select readalong_get($1) r`, [ra])))[0].r
  check('canlı seansta kimlerin olduğu görünür', live.live?.minutes === 30 && live.members.filter((m) => m.live).length === 2)
  await expectFail('seansı açmayan üye bitiremez', () => as(C, () => q(`select readalong_live_end($1)`, [ra])))
  await as(B, () => q(`select readalong_live_end($1)`, [ra]))
  // Tempo
  await q(`update readalong_stops set due_on = current_date where readalong_id=$1 and idx=3`, [ra])
  check('bitiş tarihi yaklaşınca bir kez hatırlatılır', (await as(C, () => q(`select readalong_due_check() n`)))[0].n === 1
    && (await as(C, () => q(`select readalong_due_check() n`)))[0].n === 0)
  await expectFail('yönetici olmayan durakları değiştiremez', () => as(C, () => q(`select readalong_set_stops($1, $2::jsonb)`, [ra, stops])))
  await as(A, () => q(`select readalong_set_stops($1, $2::jsonb)`, [ra, JSON.stringify([{ label: 's. 101-130', end_at: 130 }, { label: 's. 131-150', end_at: 150, due_on: '2030-01-01' }])]))
  check('geçmiş duraklar korunup yeniler eklendi', (await q(`select count(*)::int n from readalong_stops where readalong_id=$1`, [ra]))[0].n === 4)
  // Sohbette spoiler etiketi
  await as(A, () => q(`insert into messages (conversation_id, sender_id, body, ra_stop) values ($1, $2, 'Sonu şaşırttı', 2)`, [g, A]))
  check('mesaja durak etiketi eklenebilir', (await q(`select ra_stop from messages where conversation_id=$1 and ra_stop is not null`, [g]))[0].ra_stop === 2)
  // Ayrılan beklenmez, sonuna gelince biter
  await as(C, () => q(`select readalong_leave($1)`, [ra]))
  for (const u of [A, B]) await as(u, () => q(`select readalong_mark($1, 2)`, [ra]))
  for (const n of [3, 4]) for (const u of [A, B]) await as(u, () => q(`select readalong_mark($1, $2)`, [ra, n]))
  check('ayrılan beklenmedi, okuma bitti', (await q(`select status from readalongs where id=$1`, [ra]))[0].status === 'finished'
    && (await q(`select 1 from notifications where kind='readalong_finished' and readalong_id=$1`, [ra])).length >= 1)
  check('biten okumada tüm tartışma açılır', (await as(C, () => q(`select readalong_posts_for($1) p`, [ra])))[0].p.posts.length === 2)
  check('sohbetin son birlikte okuması bulunur', (await as(B, () => q(`select readalong_for($1, null) r`, [g])))[0].r.status === 'finished')
  // Rafta yazısı: bölüm okununca kendiliğinden işaretlenir
  const wr = (await as(A, () => q(`select create_writing('book', 'Ortak Yol') id`)))[0].id
  const [c1] = await q(`select id from writing_chapters where writing_id=$1`, [wr])
  const c2 = (await as(A, () => q(`select add_chapter($1, 'İki') id`, [wr])))[0].id
  await as(A, () => q(`update writing_chapters set body = 'Metin.' where writing_id=$1`, [wr]))
  for (const c of [c1.id, c2]) await as(A, () => q(`select publish_chapter($1, true)`, [c]))
  const wk = (await q(`select work_id from writings where id=$1`, [wr]))[0].work_id
  const dm = (await as(A, () => q(`select start_direct_conversation($1) c`, [B])))[0].c
  const ra2 = (await as(A, () => q(`select create_readalong($1, null, $2, 'chapter', $3::jsonb) id`, [dm, wk, JSON.stringify([{ label: 'Bölüm 1', end_at: 1 }, { label: 'Bölüm 2', end_at: 2 }])])))[0].id
  await as(B, () => q(`select readalong_join($1)`, [ra2]))
  await as(A, () => q(`select readalong_mark($1, 1)`, [ra2]))
  await as(B, () => q(`select mark_chapter_read($1)`, [c1.id]))
  check('yazıda bölüm okununca durak kendiliğinden işaretlendi', (await q(`select done_upto from readalong_members where readalong_id=$1 and user_id=$2`, [ra2, B]))[0].done_upto === 1
    && (await q(`select current_stop from readalongs where id=$1`, [ra2]))[0].current_stop === 2)
  // Kulüp
  const club = (await as(A, () => q(`select create_club('Okur Kulübü', null, $1, true) id`, [bk.id])))[0].id
  await as(D, () => q(`select join_club($1)`, [club]))
  const ra3 = (await as(D, () => q(`select create_readalong(null, $1, $2, 'page', $3::jsonb) id`, [club, bk.id, stops])))[0].id
  check('kulüp üyesi başlatabilir, diğer üyeler davetli', (await q(`select status from readalong_members where readalong_id=$1 and user_id=$2`, [ra3, A]))[0].status === 'invited')
  await expectFail('kulüp üyesi olmayan katılamaz', () => as(B, () => q(`select readalong_join($1)`, [ra3])))
  await as(A, () => q(`select readalong_cancel($1)`, [ra3]))
  check('kulüp sahibi iptal edebilir', (await q(`select status from readalongs where id=$1`, [ra3]))[0].status === 'cancelled')
}

console.log('--- Otomatik tema')
{
  await as(pl.id, () => q(`update profiles set ui_theme_auto=true, ui_theme_dark='nord', ui_theme_light='mint' where id=$1`, [pl.id]))
  const r = (await q(`select ui_theme_auto, ui_theme_dark, ui_theme_light from profiles where id=$1`, [pl.id]))[0]
  check('otomatik tema seçimi kaydedildi', r.ui_theme_auto === true && r.ui_theme_dark === 'nord' && r.ui_theme_light === 'mint')
  await expectFail('geçersiz koyu tema reddedildi', () => as(pl.id, () => q(`update profiles set ui_theme_dark='hacker' where id=$1`, [pl.id])))
  await expectFail('başkasının tema ayarı değiştirilemez', () => as(pl.id, async () => {
    const res = await q(`update profiles set ui_theme_light='paper' where id<>$1 returning id`, [pl.id])
    if (res.length) return
    throw new Error('değişmedi')
  }))
}

console.log('--- Web profili ve paylaşım bağlantısı (girişsiz)')
{
  const W = (await q(`insert into auth.users (email, raw_user_meta_data) values ('web@x.com', '{"username":"webci"}') returning id`))[0].id
  await q(`update profiles set onboarded = true, bio = 'Merhaba' where id = $1`, [W])
  const [bk] = await as(W, () => q(`insert into works (type, title, created_by) values ('book', 'Web Kitabı', $1) returning id`, [W]))
  await as(W, () => q(`insert into library_entries (work_id, status, rating, review) values ($1, 'completed', 9, 'Çok iyi')`, [bk.id]))
  const pid = await as(W, async () => (await q(`select create_post(body => 'Web paylaşımı') as id`))[0].id)
  const anon = async (sql, params) => { await db.exec(`select set_config('request.jwt.claim.sub', '', false); set role anon`); try { return await q(sql, params) } finally { await db.exec('reset role') } }
  check('web görünürlüğü kapalıyken profil görünmez', (await anon(`select public_profile('webci') p`))[0].p === null)
  check('web görünürlüğü kapalıyken paylaşım görünmez', (await anon(`select public_post($1) p`, [pid]))[0].p === null)
  await as(W, () => q(`update profiles set web_visible = true where id = $1`, [W]))
  const pr = (await anon(`select public_profile('WEBCI') p`))[0].p
  check('açınca girişsiz profil görünür (büyük/küçük harf fark etmez)', pr?.username === 'webci' && pr.bio === 'Merhaba')
  check('profilde inceleme ve paylaşım var', pr.reviews.length === 1 && pr.reviews[0].rating === 9 && pr.posts.length === 1 && pr.completed.book === 1)
  check('web profilinde kimlik ve ayarlar yok', !('id' in pr) && !('email' in pr) && !('locale' in pr) && !JSON.stringify(pr).includes(W))
  const po = (await anon(`select public_post($1) p`, [pid]))[0].p
  check('paylaşım bağlantısı girişsiz açılır', po?.body === 'Web paylaşımı' && po.author.username === 'webci' && !('id' in po.author))
  await as(W, () => q(`update profiles set is_private = true where id = $1`, [W]))
  check('gizli hesap web\'de hiç görünmez', (await anon(`select public_profile('webci') p`))[0].p === null && (await anon(`select public_post($1) p`, [pid]))[0].p === null)
  await expectFail('girişsiz kullanıcı tabloları okuyamaz', () => anon(`select username from profiles limit 1`))
}

console.log('--- Oyunlar')
{
  const G = (await q(`insert into auth.users (email, raw_user_meta_data) values ('oyun@x.com', '{"username":"oyuncu"}') returning id`))[0].id
  const [mg] = await as(G, () => q(`insert into works (type, title, platforms, has_story, created_by) values ('game', 'Elle Oyun', '{pc,ps5}', false, $1) returning id, platforms, has_story`, [G]))
  check('elle oyun eklenir (platformlar + hikayesiz)', mg.platforms.join() === 'pc,ps5' && mg.has_story === false)
  await expectFail('geçersiz platform kodu yazılamaz', () => as(G, () => q(`insert into works (type, title, platforms, created_by) values ('game', 'Kötü', '{"PS 5"}', $1)`, [G])))
  const ext = { type: 'game', title: 'Dış Oyun', source: 'wikidata', external_id: 'Q999001', platforms: ['switch', 'kötü kod!', 'switch'], has_story: true }
  const wid = (await as(G, () => q(`select upsert_external_work($1::jsonb) id`, [JSON.stringify(ext)])))[0].id
  let w = (await q(`select platforms, has_story from works where id=$1`, [wid]))[0]
  check('dış kaynaklı oyun: geçersiz platform atılır, tekrarlar birleşir', w.platforms.join() === 'switch' && w.has_story === true)
  await as(G, () => q(`select upsert_external_work($1::jsonb)`, [JSON.stringify({ ...ext, platforms: ['pc'], has_story: false })]))
  w = (await q(`select platforms, has_story from works where id=$1`, [wid]))[0]
  check('tekrar eklenince platformlar birleşir, hikaye bilgisi korunur', w.platforms.sort().join() === 'pc,switch' && w.has_story === true)

  await as(G, () => q(`insert into library_entries (work_id, status, progress, platform) values ($1, 'in_progress', 10, 'ps5')`, [mg.id]))
  check('oynanan saat günlüğe yazıldı', await logSum(G, 'hour') === 10)
  await as(G, () => q(`update library_entries set progress = 40 where work_id = $1`, [mg.id]))
  check('bir günde en çok 24 saat sayılır', await logSum(G, 'hour') === 24)
  await expectFail('geçersiz oynadığım platform yazılamaz', () => as(G, () => q(`update library_entries set platform = 'PS 5' where work_id = $1`, [mg.id])))
  await as(G, () => q(`update library_entries set status = 'completed', full_completion = true where work_id = $1`, [mg.id]))
  await as(G, () => q(`insert into library_entries (work_id, status, platform) values ($1, 'planned', 'switch')`, [wid]))
  const st = (await as(G, () => q(`select reading_stats($1, null) r`, [G])))[0].r
  check('istatistik: oyun, %100, toplam saat, platform', st.totals.games === 1 && st.totals.games_full === 1 && st.totals.hours === 40
    && st.platforms.length === 1 && st.platforms[0].platform === 'ps5' && st.months.at(-1).hours === 24 && st.months.at(-1).games === 1 && st.months.at(-1).watched === 0)
  const ps = (await as(G, () => q(`select profile_stats($1) r`, [G])))[0].r
  check('profil yıllık sayısında oyun', ps.year_completed.game === 1 && ps.year_completed.movie === 0)
  const yr = (await as(G, () => q(`select year_in_review($1) r`, [G])))[0].r
  check('yıllık özette oyun, saat ve %100', yr.counts.game === 1 && yr.hours === 24 && yr.full_completions === 1)
  const sc = (h) => q(`select challenge_score($1, $2, now() - interval '1 day', now() + interval '1 day') s`, [G, h]).then((r) => r[0].s)
  check('yarışma: oynanan saat sayılır, oyun "izlenen" sayılmaz', await sc('hours') === 24 && await sc('watched') === 0)
  const lb = (await as(G, () => q(`select monthly_leaderboard('hours') l`)))[0].l
  check('aylık sıralamada oynanan saat', lb.length === 1 && lb[0].score === 24)
  const cid = (await as(G, () => q(`select create_challenge('Kim çok oynar', 'hours', now(), now() + interval '8 days', '{}') id`)))[0].id
  check('oynanan saat yarışması kurulur', !!cid)
  await expectFail('bilinmeyen ölçütle yarışma kurulamaz', () => as(G, () => q(`select create_challenge('X', 'levels', now(), now() + interval '8 days', '{}')`)))
}

console.log('--- Ölçek denetimleri')
{
  const slow = await q(`select tablename, policyname from pg_policies where schemaname = 'public'
    and (replace(coalesce(qual,'') || coalesce(with_check,''), 'SELECT auth.uid()', '') ~ 'auth\\.uid\\(\\)')`)
  check(`RLS kurallarında satır başına auth.uid() kalmadı${slow.length ? ': ' + slow.map(r => r.tablename + '.' + r.policyname) : ''}`, slow.length === 0)
  const noIdx = await q(`select c.conname from pg_constraint c join pg_class cl on cl.oid = c.conrelid
    join pg_namespace n on n.oid = cl.relnamespace and n.nspname = 'public'
    where c.contype = 'f' and not exists (select 1 from pg_index i where i.indrelid = c.conrelid
      and (i.indkey::int2[])[0:array_length(c.conkey, 1) - 1] = c.conkey)`)
  check(`her yabancı anahtarın dizini var${noIdx.length ? ': ' + noIdx.map(r => r.conname) : ''}`, noIdx.length === 0)
}

const noRead = await q(`select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
                          and not has_table_privilege('authenticated', c.oid, 'select')`)
check(`giriş yapan kullanıcı her tabloyu okuyabilir (satırlar RLS ile süzülür)${noRead.length ? ': İZİN YOK ' + noRead.map(r => r.relname) : ''}`, noRead.length === 0)
const anonFns = await q(`select p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace
                           and has_function_privilege('anon', p.oid, 'execute')`)
const anonOk = ['is_username_available', 'public_post', 'public_profile']
check(`giriş yapmadan sadece kullanıcı adı kontrolü ve web profili çağrılabilir (${anonFns.map(r => r.proname)})`, anonFns.map(r => r.proname).sort().join() === anonOk.join())
const anonTables = await q(`select table_name from information_schema.role_table_grants where grantee = 'anon' and table_schema = 'public' and privilege_type in ('INSERT','UPDATE','DELETE')`)
const anonWritable = []
for (const { table_name } of anonTables) {
  const pol = await q(`select 1 from pg_policies where schemaname='public' and tablename=$1 and ('anon' = any(roles) or 'public' = any(roles)) and cmd <> 'SELECT'`, [table_name])
  if (pol.length) anonWritable.push(table_name)
}
check(`giriş yapmadan hiçbir tabloya yazılamaz${anonWritable.length ? ': ' + anonWritable : ''}`, anonWritable.length === 0)
console.log(process.exitCode ? 'BAZI TESTLER BAŞARISIZ' : 'TÜM TESTLER GEÇTİ')
