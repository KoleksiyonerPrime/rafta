-- =====================================================================
-- Kişiselleştirme: arayüz temaları + inceleme puanları + puan dükkanı
-- İncelemeler (en az 50 kelimelik anlamlı metin) puan kazandırır;
-- puanlarla duvar kağıtları açılır. Tüm kurallar sunucuda uygulanır.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Arayüz tercihleri (hesaba kaydedilir, her bilgisayarda aynı görünür)
-- ---------------------------------------------------------------------
alter table public.profiles
  add column ui_theme text not null default 'night'
    check (ui_theme in ('night', 'library', 'paper', 'forest', 'ocean', 'rose')),
  add column ui_scale text not null default 'md' check (ui_scale in ('sm', 'md', 'lg'));

-- ---------------------------------------------------------------------
-- Dükkân ürünleri ve sahiplik
-- ---------------------------------------------------------------------
create table public.shop_items (
  id       text primary key,                      -- görseli ve adı uygulamada: wallpapers.<id>
  kind     text not null default 'wallpaper' check (kind in ('wallpaper')),
  tier     public.achievement_tier not null,
  price    int not null check (price > 0),
  animated boolean not null default false,
  sort     int not null
);

insert into public.shop_items (id, tier, price, animated, sort) values
  ('parchment', 'bronze',    300,  false, 10),
  ('ink',       'bronze',    300,  false, 11),
  ('waves',     'bronze',    300,  false, 12),
  ('filmstrip', 'bronze',    300,  false, 13),
  ('aurora',    'silver',    800,  false, 20),
  ('tehran',    'silver',    800,  false, 21),
  ('sakura',    'silver',    800,  false, 22),
  ('shelves',   'silver',    800,  false, 23),
  ('istanbul',  'gold',      1500, false, 30),
  ('synthwave', 'gold',      1500, false, 31),
  ('starlit',   'legendary', 3000, true,  40),
  ('nebula',    'legendary', 3000, true,  41);

create table public.user_items (
  user_id     uuid not null references public.profiles (id) on delete cascade,
  item_id     text not null references public.shop_items (id) on delete cascade,
  acquired_at timestamptz not null default now(),
  primary key (user_id, item_id)
);

alter table public.profiles
  add column profile_wallpaper text references public.shop_items (id) on delete set null,   -- profilinde herkes görür
  add column app_wallpaper     text references public.shop_items (id) on delete set null;   -- sadece kendi uygulamanda

-- Sadece sahip olunan duvar kağıdı kullanılabilir
create or replace function public.profiles_check_wallpapers()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.profile_wallpaper is not null and new.profile_wallpaper is distinct from old.profile_wallpaper
     and not exists (select 1 from public.user_items where user_id = new.id and item_id = new.profile_wallpaper) then
    raise exception 'wallpaper not owned';
  end if;
  if new.app_wallpaper is not null and new.app_wallpaper is distinct from old.app_wallpaper
     and not exists (select 1 from public.user_items where user_id = new.id and item_id = new.app_wallpaper) then
    raise exception 'wallpaper not owned';
  end if;
  return new;
end $$;
create trigger profiles_check_wallpapers before update of profile_wallpaper, app_wallpaper on public.profiles
  for each row execute function public.profiles_check_wallpapers();

-- ---------------------------------------------------------------------
-- Puan defteri: + kazanımlar, - harcamalar. Bakiye = toplam.
-- ---------------------------------------------------------------------
create table public.point_events (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles (id) on delete cascade,
  kind       text not null check (kind in ('review', 'purchase')),
  amount     int not null,
  work_id    uuid references public.works (id) on delete set null,
  item_id    text references public.shop_items (id) on delete set null,
  text_hash  text,
  words      text[],          -- ödül alan incelemenin tekil kelimeleri (kopya tespiti için)
  created_at timestamptz not null default now()
);
create index point_events_user on public.point_events (user_id, created_at desc);
-- Her eser için kişi başı tek inceleme ödülü; aynı metin iki kez ödül almaz
create unique index point_events_review_once on public.point_events (user_id, work_id) where kind = 'review';
create index point_events_review_work on public.point_events (work_id) where kind = 'review';

alter table public.shop_items   enable row level security;
alter table public.user_items   enable row level security;
alter table public.point_events enable row level security;
create policy shop_items_select on public.shop_items for select to authenticated using (true);
create policy user_items_select on public.user_items for select to authenticated using (user_id = auth.uid());
create policy point_events_select on public.point_events for select to authenticated using (user_id = auth.uid());
-- Ekleme sadece aşağıdaki fonksiyonlarla (security definer)

-- ---------------------------------------------------------------------
-- İnceleme kalitesi: en az 50 kelime, tekrar ve anlamsız metin kontrolü
-- (uygulamadaki canlı sayaç aynı kuralları kullanır: lib/reviewQuality.ts)
-- ---------------------------------------------------------------------
create or replace function public.review_quality(txt text)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare
  clean text;
  toks text[];
  n int;
  uniq int;
  maxf int;
  junk int;
  reason text := null;
begin
  clean := lower(coalesce(txt, ''));
  clean := regexp_replace(clean, 'https?://\S+', ' ', 'g');         -- bağlantılar sayılmaz
  clean := regexp_replace(clean, '@[a-z0-9_.]+', ' ', 'g');          -- @bahsetmeler sayılmaz
  clean := replace(clean, chr(8204), '');                             -- Farsça yarım boşluk
  clean := regexp_replace(clean, '[''’`]', '', 'g');                  -- kesme işareti kelimeyi bölmez (Efendi'nin)
  clean := regexp_replace(clean, '[[:punct:]0-9۰-۹٠-٩،؛؟«»“”‘’…–—•·|]', ' ', 'g');

  -- En az bir harf içeren, 2+ karakterlik kelimeler
  select array_agg(t) into toks
  from regexp_split_to_table(btrim(clean), '\s+') t
  where char_length(t) >= 2
    and t ~ '[a-zÀ-ɏͰ-ϿЀ-ӿ֐-׿؀-ۿ]';

  n := coalesce(cardinality(toks), 0);
  if n = 0 then
    return jsonb_build_object('ok', false, 'words', 0, 'reason', 'too_short');
  end if;

  select count(distinct t), max(c) into uniq, maxf
  from (select t, count(*) over (partition by t) as c from unnest(toks) t) x;

  -- Anlamsız: çok uzun "kelime", aynı harfin 4+ tekrarı, Latin harfli olup sesli harfi olmayan
  select count(*) into junk from unnest(toks) t
  where char_length(t) > 25
     or t ~ '(.)\1\1\1'
     or (t ~ '^[a-zÀ-ɏ]+$' and t !~ '[aeıioöuüâîûyà-æè-ïò-öù-ü]');

  if n < 50 then reason := 'too_short';
  elsif uniq < 30 or uniq::numeric / n < 0.45 or maxf::numeric / n > 0.2 then reason := 'repetitive';
  elsif junk::numeric / n > 0.15 then reason := 'gibberish';
  end if;

  return jsonb_build_object(
    'ok', reason is null,
    'words', n,
    'unique', uniq,
    'reason', reason,
    -- kopya tespiti için: kelimelerin sıralı, tekil hali
    'hash', md5(array_to_string(array(select distinct t from unnest(toks) t order by t), ' ')),
    'vocab', to_jsonb(array(select distinct t from unnest(toks) t order by t))
  );
end $$;

-- İki kelime kümesinin benzerliği (Jaccard: ortak / toplam)
create or replace function public.word_overlap(a text[], b text[])
returns numeric language sql immutable set search_path = '' as $$
  select case when cardinality(a) = 0 or cardinality(b) = 0 then 0
    else (select count(*) from (select unnest(a) intersect select unnest(b)) i)::numeric
       / (select count(*) from (select unnest(a) union select unnest(b)) u) end;
$$;

-- Ödül: bitirilen (veya yarım bırakılan) eserin incelemesi kaliteyi geçerse +100 puan
create or replace function public.award_review_points()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  q jsonb;
  w text[];
begin
  if new.review is null or new.status not in ('completed', 'dropped') then return new; end if;
  if exists (select 1 from public.point_events where user_id = new.user_id and work_id = new.work_id and kind = 'review') then
    return new;
  end if;
  q := public.review_quality(new.review);
  if not (q ->> 'ok')::boolean then return new; end if;
  -- günde en fazla 10 inceleme ödülü
  if (select count(*) from public.point_events
      where user_id = new.user_id and kind = 'review' and created_at > now() - interval '24 hours') >= 10 then
    return new;
  end if;
  -- Kopya: aynı metin her yerde; kişinin kendi ödüllü incelemelerine veya başkasının aynı esere
  -- yazdığı ödüllü incelemeye %70'ten fazla benzeyen metin ödül almaz
  w := array(select jsonb_array_elements_text(q -> 'vocab'));
  if exists (select 1 from public.point_events p
             where p.kind = 'review'
               and (p.text_hash = q ->> 'hash'
                    or ((p.user_id = new.user_id or p.work_id = new.work_id) and public.word_overlap(p.words, w) > 0.7))) then
    return new;
  end if;
  insert into public.point_events (user_id, kind, amount, work_id, text_hash, words)
  values (new.user_id, 'review', 100, new.work_id, q ->> 'hash', w);
  return new;
end $$;
create trigger library_award_review_points after insert or update of review, status on public.library_entries
  for each row execute function public.award_review_points();

-- Bakiye ve kurallar
create or replace function public.my_points()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'balance', coalesce((select sum(amount) from public.point_events where user_id = auth.uid()), 0),
    'earned',  coalesce((select sum(amount) from public.point_events where user_id = auth.uid() and amount > 0), 0),
    'reviews_today', (select count(*) from public.point_events
                      where user_id = auth.uid() and kind = 'review' and created_at > now() - interval '24 hours'),
    'daily_limit', 10,
    'per_review', 100,
    'rewarded_works', coalesce((select jsonb_agg(work_id) from public.point_events
                                where user_id = auth.uid() and kind = 'review' and work_id is not null), '[]'::jsonb)
  );
$$;

-- Satın alma (çift harcamaya karşı kullanıcı başına kilit)
create or replace function public.buy_item(item text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  cost int;
  bal int;
begin
  if uid is null then raise exception 'not authenticated'; end if;
  perform pg_advisory_xact_lock(hashtext(uid::text));
  select price into cost from public.shop_items where id = item;
  if cost is null then raise exception 'item not found'; end if;
  if exists (select 1 from public.user_items where user_id = uid and item_id = item) then raise exception 'already owned'; end if;
  select coalesce(sum(amount), 0) into bal from public.point_events where user_id = uid;
  if bal < cost then raise exception 'not enough points'; end if;
  insert into public.user_items (user_id, item_id) values (uid, item);
  insert into public.point_events (user_id, kind, amount, item_id) values (uid, 'purchase', -cost, item);
  return jsonb_build_object('balance', bal - cost, 'item', item);
end $$;
