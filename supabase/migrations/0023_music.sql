-- =====================================================================
-- Müzik: YouTube (tam çalma) ve Spotify (önizleme) parçaları
--   - "Şu an dinliyor": profilimi görebilenler görür (gizli hesap / engel kurallarına uyar)
--   - Yazarlar bölümlerine "okurken dinle" müziği ekleyebilir (en fazla 10 parça)
--   - YouTube araması sunucudaki fonksiyondan yapılır; ortak günlük kota korunur
-- Parça biçimi: {"s":"yt","id":"dQw4w9WgXcQ","t":"Başlık","a":"Sanatçı","d":240}
--               {"s":"sp","k":"track","id":"<22 karakter>","t":"Başlık","a":"Sanatçı"}
-- =====================================================================

create or replace function public.valid_track(x jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select coalesce(jsonb_typeof(x) = 'object'
     and not exists (select 1 from jsonb_object_keys(x) k where k not in ('s', 'k', 'id', 't', 'a', 'd'))
     and jsonb_typeof(x -> 't') = 'string' and char_length(x ->> 't') between 1 and 200
     and (x -> 'a' is null or (jsonb_typeof(x -> 'a') = 'string' and char_length(x ->> 'a') <= 200))
     and (x -> 'd' is null or (jsonb_typeof(x -> 'd') = 'number' and (x ->> 'd')::numeric between 0 and 86400))
     and jsonb_typeof(x -> 'id') = 'string'
     and case x ->> 's'
           when 'yt' then (x ->> 'id') ~ '^[A-Za-z0-9_-]{11}$' and x -> 'k' is null
           when 'sp' then (x ->> 'id') ~ '^[A-Za-z0-9]{22}$'
                          and (x ->> 'k') in ('track', 'album', 'playlist', 'episode', 'show', 'artist')
           else false
         end, false);
$$;

create or replace function public.valid_tracks(x jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select coalesce(jsonb_typeof(x) = 'array' and jsonb_array_length(x) <= 10
     and not exists (select 1 from jsonb_array_elements(x) e where not public.valid_track(e)), false);
$$;

-- ---------------------------------------------------------------------
-- Şu an dinliyor
-- ---------------------------------------------------------------------
create table public.now_playing (
  user_id    uuid primary key default auth.uid() references public.profiles (id) on delete cascade,
  track      jsonb not null check (public.valid_track(track)),
  until      timestamptz not null,
  updated_at timestamptz not null default now()
);
alter table public.now_playing enable row level security;
create policy now_playing_select on public.now_playing for select to authenticated
  using (public.can_view_user(user_id));
create policy now_playing_insert on public.now_playing for insert to authenticated with check (user_id = auth.uid());
create policy now_playing_update on public.now_playing for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy now_playing_delete on public.now_playing for delete to authenticated using (user_id = auth.uid());
revoke all on public.now_playing from anon, authenticated;
grant select, delete on public.now_playing to authenticated;
grant insert (user_id, track, until), update (track, until) on public.now_playing to authenticated;

-- Süre sunucuda sınırlanır: en fazla 6 saat sonrası; zaman damgası sunucudan
create or replace function public.now_playing_before_write()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  new.until := least(greatest(new.until, now()), now() + interval '6 hours');
  return new;
end $$;
create trigger now_playing_before_write before insert or update on public.now_playing
  for each row execute function public.now_playing_before_write();

-- ---------------------------------------------------------------------
-- Bölüm müziği ("okurken dinle")
-- ---------------------------------------------------------------------
alter table public.writing_chapters
  add column music jsonb not null default '[]'::jsonb check (public.valid_tracks(music));
grant update (music) on public.writing_chapters to authenticated;

-- get_writing/okuyucu bölüm satırını doğrudan okur; music sütunu RLS ile zaten korunuyor.

-- ---------------------------------------------------------------------
-- YouTube arama kotası (sunucu fonksiyonu çağırır)
--   Kişi başı: saatte 30, günde 100 arama. Herkes için toplam: günde 90 arama
--   (YouTube'un ücretsiz kotası ~100 arama/gün; Pasifik saatiyle gece yarısı sıfırlanır)
-- ---------------------------------------------------------------------
create table public.music_searches (
  user_id    uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index music_searches_user_created on public.music_searches (user_id, created_at desc);
create index music_searches_created on public.music_searches (created_at desc);
alter table public.music_searches enable row level security;
revoke all on public.music_searches from anon, authenticated;
grant select on public.music_searches to authenticated;
create policy music_searches_select on public.music_searches for select to authenticated using (user_id = auth.uid());

create trigger music_searches_rate_limit before insert on public.music_searches
  for each row execute function public.rate_limit('user_id', '30', '1 hour');
create trigger music_searches_rate_limit_day before insert on public.music_searches
  for each row execute function public.rate_limit('user_id', '100', '1 day');

create or replace function public.consume_music_search()
returns void language plpgsql security definer set search_path = '' as $$
declare
  day_start timestamptz := date_trunc('day', now() at time zone 'America/Los_Angeles') at time zone 'America/Los_Angeles';
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if (select count(*) from public.music_searches where created_at >= day_start) >= 90 then
    raise exception 'search quota exhausted' using errcode = 'P0429';
  end if;
  insert into public.music_searches (user_id) values (auth.uid());
  delete from public.music_searches where created_at < now() - interval '2 days';
end $$;

revoke execute on function public.now_playing_before_write(), public.consume_music_search(),
  public.valid_track(jsonb), public.valid_tracks(jsonb) from public, anon, authenticated;
grant execute on function public.consume_music_search(), public.valid_track(jsonb), public.valid_tracks(jsonb) to authenticated;
