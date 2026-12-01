-- =====================================================================
-- Kültür Platformu - temel şema (Adım 2)
-- Kitaplar, filmler, diziler, kütüphane, takip, zaman akışı, sohbet
-- Tüm metinler UTF-8: Türkçe, Farsça, İngilizce... her dil desteklenir.
-- =====================================================================

create extension if not exists pg_trgm with schema extensions;
create extension if not exists unaccent with schema extensions;

-- ---------------------------------------------------------------------
-- Arama normalleştirme
--   "Öğretmen" = "ogretmen" = "OĞRETMEN"
--   Farsça: Arapça ي/ك -> Farsça ی/ک, harekeler ve ZWNJ (yarım boşluk)
--   yok sayılır, ۱۲۳ -> 123. Böylece "میخوانم" ile "می‌خوانم" eşleşir.
-- ---------------------------------------------------------------------
create or replace function public.normalize_search(input text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select lower(
    extensions.unaccent(
      'extensions.unaccent'::regdictionary,
      translate(
        coalesce(input, ''),
        -- dönüştürülecekler                          | silinecekler (harekeler, tatweel, ZWNJ, ZWJ)
        'İIıيكىۀةأإآ۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩' || 'ًٌٍَُِّْـ' || chr(8204) || chr(8205),
        'iiiیکیههااا01234567890123456789'
      )
    )
  );
$$;

-- ---------------------------------------------------------------------
-- Tipler
-- ---------------------------------------------------------------------
create type public.work_type    as enum ('book', 'movie', 'series');
create type public.entry_status as enum ('in_progress', 'completed', 'planned', 'dropped');
create type public.work_source  as enum ('tmdb', 'openlibrary', 'googlebooks', 'manual');
create type public.follow_status as enum ('pending', 'accepted');

create or replace function public.touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ---------------------------------------------------------------------
-- Profiller
-- ---------------------------------------------------------------------
create table public.profiles (
  id           uuid primary key references auth.users (id) on delete cascade,
  username     text not null check (username ~ '^[A-Za-z0-9_.]{3,30}$'),
  display_name text check (char_length(display_name) <= 60),
  bio          text check (char_length(bio) <= 500),
  avatar_url   text,
  locale       text not null default 'tr' check (locale in ('tr', 'en')),
  is_private   boolean not null default false,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create unique index profiles_username_ci on public.profiles (lower(username));
create trigger profiles_touch before update on public.profiles
  for each row execute function public.touch_updated_at();

-- Yeni kullanıcı kaydolunca otomatik profil oluştur (kullanıcı adı çakışırsa sonuna sayı ekler)
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  base text;
  candidate text;
  n int := 0;
begin
  base := lower(regexp_replace(
    coalesce(new.raw_user_meta_data ->> 'username', split_part(coalesce(new.email, ''), '@', 1)),
    '[^A-Za-z0-9_.]', '', 'g'));
  if char_length(base) < 3 then base := base || 'user'; end if;
  base := left(base, 24);
  candidate := base;
  while exists (select 1 from public.profiles where lower(username) = candidate) loop
    n := n + 1;
    candidate := base || n::text;
  end loop;

  insert into public.profiles (id, username, display_name, locale)
  values (
    new.id,
    candidate,
    left(coalesce(nullif(new.raw_user_meta_data ->> 'display_name', ''), candidate), 60),
    case when new.raw_user_meta_data ->> 'locale' = 'en' then 'en' else 'tr' end
  );
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------
-- Takip (gizli hesaplarda istek onaylanana kadar 'pending')
-- ---------------------------------------------------------------------
create table public.follows (
  follower_id  uuid not null references public.profiles (id) on delete cascade,
  following_id uuid not null references public.profiles (id) on delete cascade,
  status       public.follow_status not null default 'accepted',
  created_at   timestamptz not null default now(),
  primary key (follower_id, following_id),
  check (follower_id <> following_id)
);
create index follows_following on public.follows (following_id, status);

create or replace function public.follows_set_status()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- İstemci durumu kendisi belirleyemez
  select case when p.is_private then 'pending' else 'accepted' end::public.follow_status
    into new.status
    from public.profiles p where p.id = new.following_id;
  return new;
end $$;

create trigger follows_before_insert before insert on public.follows
  for each row execute function public.follows_set_status();

-- Bir kullanıcının içeriğini görebilir miyim?
create or replace function public.can_view_user(target uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select target = auth.uid()
      or exists (select 1 from public.profiles p where p.id = target and not p.is_private)
      or exists (select 1 from public.follows f
                 where f.follower_id = auth.uid() and f.following_id = target and f.status = 'accepted');
$$;

-- ---------------------------------------------------------------------
-- Eserler (kitap / film / dizi) - herkesin ortak kullandığı katalog
-- ---------------------------------------------------------------------
create table public.works (
  id                uuid primary key default gen_random_uuid(),
  type              public.work_type not null,
  title             text not null check (char_length(title) between 1 and 500),
  original_title    text check (char_length(original_title) <= 500),
  alt_titles        text[] not null default '{}',   -- diğer dillerdeki adları
  original_language text check (original_language ~ '^[a-z]{2,3}$'),  -- 'tr', 'fa', 'en'...
  creators          text[] not null default '{}',   -- yazar(lar) / yönetmen / yaratıcı
  year              int check (year between 0 and 2100),
  cover_url         text,
  description       text check (char_length(description) <= 10000),
  isbn13            text check (isbn13 ~ '^[0-9]{13}$'),
  page_count        int check (page_count > 0),
  episode_count     int check (episode_count > 0),
  source            public.work_source not null default 'manual',
  external_id       text,
  search_text       text not null default '',
  created_by        uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (source, external_id)
);
create unique index works_isbn13 on public.works (isbn13) where isbn13 is not null;
create index works_type on public.works (type);
create index works_search_trgm on public.works using gin (search_text extensions.gin_trgm_ops);

create or replace function public.works_before_write()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.search_text := public.normalize_search(concat_ws(' ',
    new.title, new.original_title,
    array_to_string(new.alt_titles, ' '),
    array_to_string(new.creators, ' '),
    new.isbn13));
  if tg_op = 'UPDATE' then new.updated_at := now(); end if;
  return new;
end $$;

create trigger works_before_write before insert or update on public.works
  for each row execute function public.works_before_write();

-- Çok dilli arama: "kurk mantolu" -> "Kürk Mantolu Madonna", "بوف کور" -> "Bûf-e Kûr"
create or replace function public.search_works(q text, kind public.work_type default null, lim int default 20)
returns setof public.works
language sql stable set search_path = '' as $$
  with n as (select public.normalize_search(q) as nq)
  select w.*
  from public.works w, n
  where char_length(n.nq) > 0
    and (kind is null or w.type = kind)
    and (
      w.search_text like '%' || replace(replace(replace(n.nq, '\', '\\'), '%', '\%'), '_', '\_') || '%'
      or n.nq operator(extensions.<%) w.search_text
    )
  order by extensions.word_similarity(n.nq, w.search_text) desc, w.year desc nulls last
  limit least(greatest(lim, 1), 50);
$$;

-- ---------------------------------------------------------------------
-- Kişisel kütüphane kayıtları
-- ---------------------------------------------------------------------
create table public.library_entries (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  work_id         uuid not null references public.works (id) on delete cascade,
  status          public.entry_status not null,
  rating          smallint check (rating between 1 and 10),
  progress        int check (progress >= 0),        -- kitapta sayfa, dizide bölüm
  times_completed int not null default 0 check (times_completed >= 0),  -- tekrar okuma/izleme
  started_at      date,
  finished_at     date,
  review          text check (char_length(review) <= 10000),
  is_favorite     boolean not null default false,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (user_id, work_id),
  check (finished_at is null or started_at is null or finished_at >= started_at)
);
create index library_user_status on public.library_entries (user_id, status, updated_at desc);

create or replace function public.library_before_write()
returns trigger language plpgsql set search_path = '' as $$
begin
  -- "Bitirdim"e geçince sayaç artar ve bitiş tarihi bugünse otomatik dolar
  if new.status = 'completed'
     and (tg_op = 'INSERT' or old.status is distinct from 'completed') then
    new.times_completed := new.times_completed + 1;
    new.finished_at := coalesce(new.finished_at, current_date);
  end if;
  if new.status = 'in_progress' and new.started_at is null then
    new.started_at := current_date;
  end if;
  if tg_op = 'UPDATE' then new.updated_at := now(); end if;
  return new;
end $$;

create trigger library_before_write before insert or update on public.library_entries
  for each row execute function public.library_before_write();

-- ---------------------------------------------------------------------
-- Zaman akışı: paylaşımlar, beğeniler, yorumlar
-- ---------------------------------------------------------------------
create table public.posts (
  id         uuid primary key default gen_random_uuid(),
  author_id  uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  body       text check (char_length(body) <= 5000),
  work_id    uuid references public.works (id) on delete set null,
  entry_id   uuid references public.library_entries (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (body is not null or work_id is not null)
);
create index posts_author_created on public.posts (author_id, created_at desc);
create index posts_created on public.posts (created_at desc);
create trigger posts_touch before update on public.posts
  for each row execute function public.touch_updated_at();

create table public.post_likes (
  post_id    uuid not null references public.posts (id) on delete cascade,
  user_id    uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

create table public.post_comments (
  id         uuid primary key default gen_random_uuid(),
  post_id    uuid not null references public.posts (id) on delete cascade,
  author_id  uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  body       text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index post_comments_post on public.post_comments (post_id, created_at);

create or replace function public.can_view_post(p_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.posts p where p.id = p_id and public.can_view_user(p.author_id));
$$;

-- Ana akış: kendi paylaşımlarım + takip ettiklerim (sayfalama: before)
create or replace function public.get_feed(before timestamptz default now(), lim int default 30)
returns setof public.posts
language sql stable set search_path = '' as $$
  select p.*
  from public.posts p
  where p.created_at < before
    and (p.author_id = auth.uid()
         or exists (select 1 from public.follows f
                    where f.follower_id = auth.uid()
                      and f.following_id = p.author_id
                      and f.status = 'accepted'))
  order by p.created_at desc
  limit least(greatest(lim, 1), 100);
$$;

-- ---------------------------------------------------------------------
-- Sohbet: birebir ve grup
-- ---------------------------------------------------------------------
create table public.conversations (
  id              uuid primary key default gen_random_uuid(),
  is_group        boolean not null default false,
  title           text check (char_length(title) <= 100),
  created_by      uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at      timestamptz not null default now(),
  last_message_at timestamptz
);

create table public.conversation_members (
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  user_id         uuid not null references public.profiles (id) on delete cascade,
  joined_at       timestamptz not null default now(),
  last_read_at    timestamptz,
  primary key (conversation_id, user_id)
);
create index conversation_members_user on public.conversation_members (user_id);

create table public.messages (
  id              uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  sender_id       uuid default auth.uid() references public.profiles (id) on delete set null,
  body            text not null check (char_length(body) between 1 and 4000),
  created_at      timestamptz not null default now()
);
create index messages_conversation on public.messages (conversation_id, created_at desc);

create or replace function public.is_member(conv uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.conversation_members m
                 where m.conversation_id = conv and m.user_id = auth.uid());
$$;

create or replace function public.messages_after_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.conversations set last_message_at = new.created_at where id = new.conversation_id;
  update public.conversation_members set last_read_at = new.created_at
    where conversation_id = new.conversation_id and user_id = new.sender_id;
  return new;
end $$;

create trigger messages_after_insert after insert on public.messages
  for each row execute function public.messages_after_insert();

-- Birebir sohbet başlat (varsa mevcut olanı döndürür)
create or replace function public.start_direct_conversation(other uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  conv uuid;
begin
  if me is null then raise exception 'not authenticated'; end if;
  if other = me then raise exception 'cannot message yourself'; end if;
  if not exists (select 1 from public.profiles where id = other) then
    raise exception 'user not found';
  end if;

  select c.id into conv
  from public.conversations c
  join public.conversation_members a on a.conversation_id = c.id and a.user_id = me
  join public.conversation_members b on b.conversation_id = c.id and b.user_id = other
  where not c.is_group
  limit 1;

  if conv is null then
    insert into public.conversations (is_group, created_by) values (false, me) returning id into conv;
    insert into public.conversation_members (conversation_id, user_id) values (conv, me), (conv, other);
  end if;
  return conv;
end $$;

-- =====================================================================
-- Güvenlik: Row Level Security
-- =====================================================================
alter table public.profiles             enable row level security;
alter table public.follows              enable row level security;
alter table public.works                enable row level security;
alter table public.library_entries      enable row level security;
alter table public.posts                enable row level security;
alter table public.post_likes           enable row level security;
alter table public.post_comments        enable row level security;
alter table public.conversations        enable row level security;
alter table public.conversation_members enable row level security;
alter table public.messages             enable row level security;

-- Profiller: ad/avatar herkese görünür (gizli hesaplarda bile), düzenleme sadece sahibine
create policy profiles_select on public.profiles for select to authenticated using (true);
create policy profiles_update on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

-- Takip
create policy follows_select on public.follows for select to authenticated
  using (status = 'accepted' or auth.uid() in (follower_id, following_id));
create policy follows_insert on public.follows for insert to authenticated
  with check (follower_id = auth.uid());
create policy follows_update on public.follows for update to authenticated  -- isteği onayla
  using (following_id = auth.uid()) with check (following_id = auth.uid());
create policy follows_delete on public.follows for delete to authenticated  -- takipten çık / takipçi çıkar / isteği reddet
  using (auth.uid() in (follower_id, following_id));
revoke update on public.follows from authenticated, anon;
grant update (status) on public.follows to authenticated;

-- Eserler: herkes okur ve ekler; elle eklenenleri ekleyen düzeltebilir
create policy works_select on public.works for select to authenticated using (true);
create policy works_insert on public.works for insert to authenticated
  with check (created_by = auth.uid());
create policy works_update on public.works for update to authenticated
  using (created_by = auth.uid() and source = 'manual')
  with check (created_by = auth.uid() and source = 'manual');

-- Kütüphane
create policy library_select on public.library_entries for select to authenticated
  using (public.can_view_user(user_id));
create policy library_insert on public.library_entries for insert to authenticated
  with check (user_id = auth.uid());
create policy library_update on public.library_entries for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy library_delete on public.library_entries for delete to authenticated
  using (user_id = auth.uid());

-- Paylaşımlar
create policy posts_select on public.posts for select to authenticated
  using (public.can_view_user(author_id));
create policy posts_insert on public.posts for insert to authenticated
  with check (author_id = auth.uid());
create policy posts_update on public.posts for update to authenticated
  using (author_id = auth.uid()) with check (author_id = auth.uid());
create policy posts_delete on public.posts for delete to authenticated
  using (author_id = auth.uid());

create policy likes_select on public.post_likes for select to authenticated
  using (public.can_view_post(post_id));
create policy likes_insert on public.post_likes for insert to authenticated
  with check (user_id = auth.uid() and public.can_view_post(post_id));
create policy likes_delete on public.post_likes for delete to authenticated
  using (user_id = auth.uid());

create policy comments_select on public.post_comments for select to authenticated
  using (public.can_view_post(post_id));
create policy comments_insert on public.post_comments for insert to authenticated
  with check (author_id = auth.uid() and public.can_view_post(post_id));
create policy comments_delete on public.post_comments for delete to authenticated  -- yorumu yazan veya paylaşım sahibi silebilir
  using (author_id = auth.uid()
         or exists (select 1 from public.posts p where p.id = post_id and p.author_id = auth.uid()));

-- Sohbet: yalnızca üyeler
create policy conv_select on public.conversations for select to authenticated
  using (public.is_member(id));
create policy members_select on public.conversation_members for select to authenticated
  using (public.is_member(conversation_id));
create policy members_update on public.conversation_members for update to authenticated  -- okundu bilgisi
  using (user_id = auth.uid()) with check (user_id = auth.uid());
revoke update on public.conversation_members from authenticated, anon;
grant update (last_read_at) on public.conversation_members to authenticated;
create policy messages_select on public.messages for select to authenticated
  using (public.is_member(conversation_id));
create policy messages_insert on public.messages for insert to authenticated
  with check (sender_id = auth.uid() and public.is_member(conversation_id));

-- Yeni mesajlar anlık gelsin
alter publication supabase_realtime add table public.messages;
