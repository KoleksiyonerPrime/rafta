-- =====================================================================
-- Adım 3: Profil, favori vitrini, yıllık hedef, istatistik, medya
-- =====================================================================

alter table public.profiles
  add column cover_url text,
  -- Google ile gelenler henüz kullanıcı adı seçmedi: ilk girişte sorulur
  add column onboarded boolean not null default false;

-- Kayıt formunda seçilen kullanıcı adı aynen alındıysa onboarding gerekmez
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  wanted text := new.raw_user_meta_data ->> 'username';
  base text;
  candidate text;
  n int := 0;
begin
  base := lower(regexp_replace(
    coalesce(wanted, split_part(coalesce(new.email, ''), '@', 1)),
    '[^A-Za-z0-9_.]', '', 'g'));
  if char_length(base) < 3 then base := base || 'user'; end if;
  base := left(base, 24);
  candidate := base;
  while exists (select 1 from public.profiles where lower(username) = candidate) loop
    n := n + 1;
    candidate := base || n::text;
  end loop;

  insert into public.profiles (id, username, display_name, avatar_url, locale, onboarded)
  values (
    new.id,
    candidate,
    left(coalesce(nullif(new.raw_user_meta_data ->> 'display_name', ''),
                  nullif(new.raw_user_meta_data ->> 'full_name', ''),   -- Google
                  candidate), 60),
    new.raw_user_meta_data ->> 'avatar_url',                           -- Google profil fotoğrafı
    case when new.raw_user_meta_data ->> 'locale' = 'en' then 'en' else 'tr' end,
    wanted is not null and lower(wanted) = candidate
  );
  return new;
end $$;

-- Kayıt formunda anlık "bu kullanıcı adı müsait mi?" kontrolü (giriş yapmadan da çağrılabilir)
create or replace function public.is_username_available(name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select name ~ '^[A-Za-z0-9_.]{3,30}$'
     and not exists (select 1 from public.profiles
                     where lower(username) = lower(name)
                       and id is distinct from auth.uid());
$$;
grant execute on function public.is_username_available(text) to anon, authenticated;

-- ---------------------------------------------------------------------
-- Favoriler vitrini: profilin üstünde 4 eser
-- ---------------------------------------------------------------------
create table public.profile_favorites (
  user_id  uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  position smallint not null check (position between 1 and 4),
  work_id  uuid not null references public.works (id) on delete cascade,
  primary key (user_id, position),
  unique (user_id, work_id)
);

-- ---------------------------------------------------------------------
-- Yıllık hedefler: "2027'de 30 kitap"
-- ---------------------------------------------------------------------
create table public.yearly_goals (
  user_id   uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  year      int not null check (year between 2000 and 2100),
  work_type public.work_type not null,
  target    int not null check (target between 1 and 10000),
  primary key (user_id, year, work_type)
);

alter table public.profile_favorites enable row level security;
alter table public.yearly_goals      enable row level security;

create policy favorites_select on public.profile_favorites for select to authenticated
  using (public.can_view_user(user_id));
create policy favorites_write on public.profile_favorites for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy goals_select on public.yearly_goals for select to authenticated
  using (public.can_view_user(user_id));
create policy goals_write on public.yearly_goals for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ---------------------------------------------------------------------
-- Profil istatistikleri (gizli hesapta sadece takipçi sayıları döner)
-- ---------------------------------------------------------------------
create or replace function public.profile_stats(target uuid, yr int default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  y int := coalesce(yr, extract(year from now())::int);
  base jsonb;
  lib jsonb;
begin
  base := jsonb_build_object(
    'followers', (select count(*) from public.follows where following_id = target and status = 'accepted'),
    'following', (select count(*) from public.follows where follower_id = target and status = 'accepted'),
    'can_view',  public.can_view_user(target),
    'follow_status', (select status from public.follows where follower_id = auth.uid() and following_id = target),
    'year', y
  );
  if not public.can_view_user(target) then return base; end if;

  select jsonb_build_object(
    'year_completed', jsonb_build_object(
      'book',   count(*) filter (where w.type = 'book'   and e.status = 'completed' and extract(year from e.finished_at) = y),
      'movie',  count(*) filter (where w.type = 'movie'  and e.status = 'completed' and extract(year from e.finished_at) = y),
      'series', count(*) filter (where w.type = 'series' and e.status = 'completed' and extract(year from e.finished_at) = y)),
    'total_completed', count(*) filter (where e.status = 'completed'),
    'in_progress',     count(*) filter (where e.status = 'in_progress'),
    'planned',         count(*) filter (where e.status = 'planned'),
    'avg_rating',      round(avg(e.rating)::numeric, 1),
    'top_languages',   coalesce((
      select jsonb_agg(l.lang order by l.c desc)
      from (select w2.original_language as lang, count(*) as c
            from public.library_entries e2 join public.works w2 on w2.id = e2.work_id
            where e2.user_id = target and e2.status = 'completed' and w2.original_language is not null
            group by w2.original_language order by c desc limit 3) l), '[]'::jsonb)
  ) into lib
  from public.library_entries e join public.works w on w.id = e.work_id
  where e.user_id = target;

  return base || lib;
end $$;

-- ---------------------------------------------------------------------
-- Profil ve kapak fotoğrafları (Supabase Storage)
-- Dosya yolu: <kullanıcı-id>/avatar.webp, <kullanıcı-id>/cover.webp
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('avatars', 'avatars', true, 2097152, array['image/webp', 'image/png', 'image/jpeg', 'image/gif']),
  ('covers',  'covers',  true, 5242880, array['image/webp', 'image/png', 'image/jpeg'])
on conflict (id) do nothing;

create policy media_select on storage.objects for select to authenticated
  using (bucket_id in ('avatars', 'covers'));
create policy media_insert on storage.objects for insert to authenticated
  with check (bucket_id in ('avatars', 'covers') and (storage.foldername(name))[1] = auth.uid()::text);
create policy media_update on storage.objects for update to authenticated
  using (bucket_id in ('avatars', 'covers') and (storage.foldername(name))[1] = auth.uid()::text);
create policy media_delete on storage.objects for delete to authenticated
  using (bucket_id in ('avatars', 'covers') and (storage.foldername(name))[1] = auth.uid()::text);
