-- Okuma etkinliği: günlük (ilerleme farkları), oturumlar (sayaç + elle) ve profil istatistikleri
-- * reading_log: kitapta sayfa / dizide bölüm ilerlemesi her arttığında fark yazılır (sunucu tutar).
--   Aynı sayfaları ileri geri oynatıp şişirmek işe yaramaz: yalnızca o okumadaki en yüksek ilerlemenin üstü sayılır.
-- * reading_sessions: sayaç sunucu saatiyle başlar/biter; elle eklenenler "manual" işaretlidir.
-- * reading_stats(): profilde "İstatistikler" sekmesi (gizli hesapta yalnızca takipçiler görür).
-- Eski sürümler bu tablolara dokunmaz; library_entries'e eklenen sütun sunucuda dolar. Uyumlu.

-- ---------------------------------------------------------------------
-- Okuma günlüğü
-- ---------------------------------------------------------------------
alter table public.library_entries add column if not exists progress_high int not null default 0;
update public.library_entries set progress_high = coalesce(progress, 0) where progress_high = 0 and progress is not null;

create table if not exists public.reading_log (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles (id) on delete cascade,
  work_id    uuid not null references public.works (id) on delete cascade,
  day        date not null,
  unit       text not null check (unit in ('page', 'episode')),
  amount     int not null check (amount > 0),
  created_at timestamptz not null default now()
);
create index if not exists reading_log_user_day on public.reading_log (user_id, day);
create index if not exists reading_log_user_created on public.reading_log (user_id, created_at);
create index if not exists reading_log_work on public.reading_log (work_id);
alter table public.reading_log enable row level security;
create policy reading_log_select on public.reading_log for select to authenticated using (user_id = (select auth.uid()));
grant select on public.reading_log to authenticated;

-- Kullanıcının yerel günü
create or replace function public.local_day(uid uuid, at timestamptz default now())
returns date language sql stable security definer set search_path = '' as $$
  select (at at time zone coalesce((select nullif(p.timezone, '') from public.profiles p where p.id = uid), 'UTC'))::date
$$;
revoke all on function public.local_day(uuid, timestamptz) from public, anon, authenticated;

-- İlerleme farkını günlüğe yaz (yalnızca sunucu çağırır)
create or replace function public.log_reading_progress(uid uuid, p_work uuid, p_high int, p_progress int)
returns void language plpgsql security definer set search_path = '' as $$
declare
  wtype public.work_type;
  total int;
  delta int;
begin
  select w.type, case when w.type = 'book' then w.page_count else w.episode_count end into wtype, total
  from public.works w where w.id = p_work;
  if wtype is null or wtype = 'movie' then return; end if;
  -- Eserin uzunluğunu aşan ilerleme sayılmaz (uzunluk bilinmiyorsa makul üst sınır)
  delta := least(p_progress, coalesce(total, case when wtype = 'book' then 3000 else 500 end)) - coalesce(p_high, 0);
  if delta > 0 then
    insert into public.reading_log (user_id, work_id, day, unit, amount)
    values (uid, p_work, public.local_day(uid), case when wtype = 'book' then 'page' else 'episode' end, delta);
  end if;
end $$;
revoke all on function public.log_reading_progress(uuid, uuid, int, int) from public, anon, authenticated;

-- Günlük yazmak için tanımlayıcı yetkisiyle çalışır (yalnızca NEW satırına dokunur)
create or replace function public.library_before_write()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'completed'
     and (tg_op = 'INSERT' or old.status is distinct from 'completed') then
    new.times_completed := new.times_completed + 1;
    new.finished_at := coalesce(new.finished_at, current_date);
    -- "Şimdi bitirdim" (içe aktarma gibi geçmiş tarihli değil): tam zamanı sakla
    if new.finished_at >= current_date - 1 then new.completed_at := now(); end if;
  end if;
  if new.status = 'in_progress' and new.started_at is null then
    new.started_at := current_date;
  end if;
  -- Okuma günlüğü: yalnızca o okumadaki en yüksek ilerlemenin üstü sayılır (ileri geri oynatmak şişirmez).
  -- İçe aktarılan bitmiş eserler sayılmaz; yeniden okumaya başlayınca sıfırlanır.
  if tg_op = 'INSERT' then
    new.progress_high := 0;
    if new.status <> 'in_progress' then new.progress_high := coalesce(new.progress, 0); end if;
  else
    new.progress_high := old.progress_high;
    if old.status = 'completed' and new.status = 'in_progress' then new.progress_high := 0; end if;
  end if;
  if new.progress is not null and new.progress > new.progress_high then
    perform public.log_reading_progress(new.user_id, new.work_id, new.progress_high, new.progress);
    new.progress_high := new.progress;
  end if;
  if tg_op = 'UPDATE' then
    if (to_jsonb(new) - 'queue_pos' - 'updated_at') = (to_jsonb(old) - 'queue_pos' - 'updated_at') then
      new.updated_at := old.updated_at;
    else
      new.updated_at := now();
    end if;
  end if;
  return new;
end $$;
revoke all on function public.library_before_write() from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Okuma oturumları
-- ---------------------------------------------------------------------
create table if not exists public.reading_sessions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles (id) on delete cascade,
  work_id    uuid not null references public.works (id) on delete cascade,
  started_at timestamptz not null default now(),
  ended_at   timestamptz,
  minutes    int check (minutes between 1 and 600),
  day        date not null,
  manual     boolean not null default false,
  created_at timestamptz not null default now(),
  check (ended_at is null or minutes is not null)
);
create unique index if not exists reading_sessions_one_running on public.reading_sessions (user_id) where ended_at is null;
create index if not exists reading_sessions_user_day on public.reading_sessions (user_id, day);
create index if not exists reading_sessions_work on public.reading_sessions (work_id);
alter table public.reading_sessions enable row level security;
create policy reading_sessions_select on public.reading_sessions for select to authenticated using (user_id = (select auth.uid()));
create policy reading_sessions_delete on public.reading_sessions for delete to authenticated using (user_id = (select auth.uid()));
grant select, delete on public.reading_sessions to authenticated;
-- Ekleme ve bitirme yalnızca aşağıdaki fonksiyonlarla (süre sunucu saatiyle hesaplanır)

-- Sayacı başlat (çalışan varsa önce onu bitirir); eser kütüphanemde olmalı
create or replace function public.start_reading_session(p_work uuid)
returns public.reading_sessions language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  s public.reading_sessions;
begin
  if uid is null then raise exception 'not authenticated'; end if;
  if not exists (select 1 from public.library_entries e where e.user_id = uid and e.work_id = p_work) then
    raise exception 'not in library';
  end if;
  perform public.stop_reading_session();
  insert into public.reading_sessions (user_id, work_id, day) values (uid, p_work, public.local_day(uid)) returning * into s;
  return s;
end $$;

-- Sayacı durdur: dakika sunucuda hesaplanır (en çok 10 saat); 1 dakikadan kısa oturum silinir
create or replace function public.stop_reading_session()
returns public.reading_sessions language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  s public.reading_sessions;
  mins int;
begin
  select * into s from public.reading_sessions where user_id = uid and ended_at is null;
  if not found then return null; end if;
  mins := least(600, floor(extract(epoch from now() - s.started_at) / 60)::int);
  if mins < 1 then
    delete from public.reading_sessions where id = s.id;
    return null;
  end if;
  update public.reading_sessions set ended_at = now(), minutes = mins where id = s.id returning * into s;
  return s;
end $$;

-- Elle ekle: son 30 gün içinde bir gün, 1-600 dakika
create or replace function public.add_reading_session(p_work uuid, p_day date, p_minutes int)
returns public.reading_sessions language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  today date := public.local_day((select auth.uid()));
  s public.reading_sessions;
begin
  if uid is null then raise exception 'not authenticated'; end if;
  if not exists (select 1 from public.library_entries e where e.user_id = uid and e.work_id = p_work) then
    raise exception 'not in library';
  end if;
  if p_day is null or p_day > today or p_day < today - 30 then raise exception 'bad day'; end if;
  if p_minutes is null or p_minutes < 1 or p_minutes > 600 then raise exception 'bad minutes'; end if;
  if (select coalesce(sum(minutes), 0) from public.reading_sessions where user_id = uid and day = p_day) + p_minutes > 1440 then
    raise exception 'too many minutes';
  end if;
  insert into public.reading_sessions (user_id, work_id, day, started_at, ended_at, minutes, manual)
  values (uid, p_work, p_day, now(), now(), p_minutes, true) returning * into s;
  return s;
end $$;

revoke all on function public.start_reading_session(uuid), public.stop_reading_session(),
  public.add_reading_session(uuid, date, int) from public, anon;
grant execute on function public.start_reading_session(uuid), public.stop_reading_session(),
  public.add_reading_session(uuid, date, int) to authenticated;

-- ---------------------------------------------------------------------
-- İstatistikler (yr boşsa tüm zamanlar)
-- ---------------------------------------------------------------------
create or replace function public.reading_stats(target uuid, yr int default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  today date := public.local_day(target);
  y0 date := case when yr is null then null else make_date(yr, 1, 1) end;
  y1 date := case when yr is null then null else make_date(yr + 1, 1, 1) end;
  res jsonb;
  cur_streak int := 0;
  best_streak int := 0;
begin
  if not public.can_view_user(target) then return jsonb_build_object('can_view', false); end if;

  -- Seri: okuma günlüğü, oturum ya da bitirme olan ardışık günler
  with days as (
    select distinct d from (
      select day as d from public.reading_log where user_id = target
      union all select day from public.reading_sessions where user_id = target and ended_at is not null
      union all select (completed_at at time zone coalesce((select nullif(timezone, '') from public.profiles where id = target), 'UTC'))::date
        from public.library_entries where user_id = target and completed_at is not null
    ) x where d is not null
  ), grp as (
    select d, d - (row_number() over (order by d))::int as g from days
  ), runs as (
    select min(d) as s, max(d) as e, count(*)::int as n from grp group by g
  )
  select coalesce(max(n), 0), coalesce(max(n) filter (where e >= today - 1), 0) into best_streak, cur_streak from runs;

  with e as (
    select e.*, w.type, w.creators, w.original_language, w.year as wyear, w.page_count, w.episode_count, w.title
    from public.library_entries e join public.works w on w.id = e.work_id
    where e.user_id = target
  ), done as (
    select * from e where status = 'completed' and (y0 is null or (finished_at >= y0 and finished_at < y1))
  ), lg as (
    select * from public.reading_log where user_id = target and (y0 is null or (day >= y0 and day < y1))
  ), ss as (
    select * from public.reading_sessions where user_id = target and ended_at is not null and (y0 is null or (day >= y0 and day < y1))
  )
  select jsonb_build_object(
    'can_view', true,
    'year', yr,
    'streak', cur_streak,
    'best_streak', best_streak,
    'years', (select coalesce(jsonb_agg(v order by v desc), '[]') from (
        select distinct extract(year from finished_at)::int v from e where status = 'completed' and finished_at is not null
        union select distinct extract(year from day)::int from public.reading_log where user_id = target
        union select distinct extract(year from day)::int from public.reading_sessions where user_id = target) yy),
    'totals', jsonb_build_object(
      'books', (select count(*) from done where type = 'book'),
      'movies', (select count(*) from done where type = 'movie'),
      'series', (select count(*) from done where type = 'series'),
      'pages', (select coalesce(sum(amount), 0) from lg where unit = 'page'),
      'episodes', (select coalesce(sum(amount), 0) from lg where unit = 'episode'),
      'minutes', (select coalesce(sum(minutes), 0) from ss),
      'sessions', (select count(*) from ss),
      'book_pages', (select coalesce(sum(page_count), 0) from done where type = 'book'),
      'avg_rating', (select round(avg(rating)::numeric, 1) from done where rating is not null),
      'in_progress', (select count(*) from e where status = 'in_progress'),
      'planned', (select count(*) from e where status = 'planned')
    ),
    -- Ay ay (yıl seçiliyse 12 ay; tüm zamanlarda son 12 ay)
    'months', (
      select jsonb_agg(jsonb_build_object(
        'month', to_char(m, 'YYYY-MM'),
        'pages', (select coalesce(sum(amount), 0) from public.reading_log l where l.user_id = target and l.unit = 'page' and l.day >= m and l.day < m + interval '1 month'),
        'episodes', (select coalesce(sum(amount), 0) from public.reading_log l where l.user_id = target and l.unit = 'episode' and l.day >= m and l.day < m + interval '1 month'),
        'minutes', (select coalesce(sum(minutes), 0) from public.reading_sessions s where s.user_id = target and s.ended_at is not null and s.day >= m and s.day < m + interval '1 month'),
        'books', (select count(*) from e where e.status = 'completed' and e.type = 'book' and e.finished_at >= m and e.finished_at < m + interval '1 month'),
        'watched', (select count(*) from e where e.status = 'completed' and e.type <> 'book' and e.finished_at >= m and e.finished_at < m + interval '1 month')
      ) order by m)
      from generate_series(
        coalesce(y0, date_trunc('month', today) - interval '11 months')::date,
        coalesce(y1 - 1, today),
        interval '1 month') m
    ),
    'creators', (select coalesce(jsonb_agg(jsonb_build_object('name', c, 'count', n, 'type', t) order by n desc, c), '[]') from (
        select c, t, count(*)::int n from (select unnest(creators[1:1]) c, type t from done) x
        where c is not null and c <> '' group by c, t order by n desc, c limit 10) z),
    'languages', (select coalesce(jsonb_agg(jsonb_build_object('lang', l, 'count', n) order by n desc), '[]') from (
        select coalesce(nullif(read_language, ''), nullif(original_language, '')) l, count(*)::int n from done
        group by 1 having coalesce(nullif(read_language, ''), nullif(original_language, '')) is not null order by n desc limit 8) z),
    'ratings', (select jsonb_agg(jsonb_build_object('rating', r, 'count', (select count(*) from done where rating = r)) order by r)
        from generate_series(1, 10) r),
    'decades', (select coalesce(jsonb_agg(jsonb_build_object('decade', dd, 'count', n) order by dd), '[]') from (
        select (wyear / 10) * 10 dd, count(*)::int n from done where wyear is not null group by 1) z),
    'longest', (select jsonb_build_object('title', title, 'pages', page_count, 'work_id', work_id) from done
        where type = 'book' and page_count is not null order by page_count desc limit 1),
    'top_rated', (select coalesce(jsonb_agg(jsonb_build_object('work_id', work_id, 'title', title, 'type', type, 'rating', rating)), '[]') from (
        select work_id, title, type, rating from done where rating is not null order by rating desc, finished_at desc nulls last limit 5) z)
  ) into res;
  return res;
end $$;
revoke all on function public.reading_stats(uuid, int) from public, anon;
grant execute on function public.reading_stats(uuid, int) to authenticated;
