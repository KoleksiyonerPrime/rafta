-- =====================================================================
-- Oyunlar (hikayeli ve hikayesiz tüm video oyunları)
-- * works.platforms: oyunun çıktığı platformlar (kısa kodlar: pc, ps5, switch, xsx...)
-- * works.has_story: hikayeli mi (false: "Oynadım", boş/true: "Bitirdim")
-- * library_entries.platform: kullanıcının oynadığı platform; full_completion: %100 / platin
-- * İlerleme oyunlarda oynanan saat: günlüğe 'hour' birimiyle düşer (günde en çok 24 saat sayılır)
-- * İstatistik, yıllık özet, profil sayıları ve yarışmalar ("oynanan saat") oyunları da sayar;
--   "izlenen" ölçütü artık yalnızca film + dizi.
-- Uyumluluk: eski sürümler yeni sütunlara dokunmaz, yeni JSON alanlarını yok sayar.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Eser: platformlar + hikaye
-- ---------------------------------------------------------------------
alter table public.works add column if not exists platforms text[] not null default '{}';
alter table public.works add column if not exists has_story boolean;
alter table public.works drop constraint if exists works_platforms_ok;
alter table public.works add constraint works_platforms_ok
  check (cardinality(platforms) <= 30 and array_to_string(platforms, ',') ~ '^([a-z0-9]{1,12}(,[a-z0-9]{1,12})*)?$');

-- Elle eklenen oyunun sahibi platformları ve hikaye bilgisini düzeltebilir (RLS 0001'deki gibi)
grant update (platforms, has_story) on public.works to authenticated;

-- ---------------------------------------------------------------------
-- Kütüphane: oynadığım platform + %100
-- ---------------------------------------------------------------------
alter table public.library_entries add column if not exists platform text;
alter table public.library_entries add column if not exists full_completion boolean not null default false;
alter table public.library_entries drop constraint if exists library_platform_ok;
alter table public.library_entries add constraint library_platform_ok check (platform is null or platform ~ '^[a-z0-9]{1,12}$');
grant insert (platform, full_completion), update (platform, full_completion) on public.library_entries to authenticated;

-- Dış kaynaktan (Wikidata) gelen oyun platformlarını ve hikaye bilgisini taşır
create or replace function public.upsert_external_work(w jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  src  public.work_source := (w ->> 'source')::public.work_source;
  ext  text := nullif(w ->> 'external_id', '');
  isbn text := case when w ->> 'isbn13' ~ '^[0-9]{13}$' then w ->> 'isbn13' end;
  lang text := case when w ->> 'original_language' ~ '^[a-z]{2,3}$' then w ->> 'original_language' end;
  alts text[] := coalesce((select array_agg(x) from jsonb_array_elements_text(coalesce(w -> 'alt_titles', '[]')) x), '{}');
  plats text[] := coalesce((select array_agg(distinct x) from (
                    select x from jsonb_array_elements_text(case when jsonb_typeof(w -> 'platforms') = 'array' then w -> 'platforms' else '[]' end) x
                    where x ~ '^[a-z0-9]{1,12}$' limit 30) z), '{}');
  story boolean := case when jsonb_typeof(w -> 'has_story') = 'boolean' then (w ->> 'has_story')::boolean end;
  wid  uuid;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if src = 'manual' or ext is null then raise exception 'external works need a source and external_id'; end if;

  select id into wid from public.works where source = src and external_id = ext;
  if wid is null and isbn is not null then
    select id into wid from public.works where isbn13 = isbn;
  end if;

  if wid is not null then
    update public.works set
      cover_url         = coalesce(cover_url, w ->> 'cover_url'),
      description       = coalesce(description, left(w ->> 'description', 10000)),
      page_count        = coalesce(page_count, nullif((w ->> 'page_count')::int, 0)),
      episode_count     = coalesce(episode_count, nullif((w ->> 'episode_count')::int, 0)),
      original_language = coalesce(original_language, lang),
      isbn13            = coalesce(isbn13, isbn),
      publisher         = coalesce(publisher, nullif(left(btrim(w ->> 'publisher'), 200), '')),
      platforms         = (select coalesce(array_agg(distinct p), '{}') from (select unnest(platforms || plats) p limit 30) z),
      has_story         = coalesce(has_story, story),
      alt_titles        = (select coalesce(array_agg(distinct t), '{}')
                           from unnest(alt_titles || alts) t
                           where t is not null and t <> '' and t <> title)
    where id = wid;
    return wid;
  end if;

  insert into public.works (type, title, original_title, alt_titles, original_language, creators, year,
                            cover_url, description, isbn13, page_count, episode_count, publisher, platforms, has_story, source, external_id, created_by)
  values (
    (w ->> 'type')::public.work_type,
    left(w ->> 'title', 500),
    nullif(left(w ->> 'original_title', 500), w ->> 'title'),
    (select coalesce(array_agg(distinct t), '{}') from unnest(alts) t where t <> '' and t <> w ->> 'title'),
    lang,
    coalesce((select array_agg(x) from jsonb_array_elements_text(coalesce(w -> 'creators', '[]')) x), '{}'),
    case when (w ->> 'year') ~ '^[0-9]{1,4}$' then (w ->> 'year')::int end,
    w ->> 'cover_url',
    left(w ->> 'description', 10000),
    isbn,
    nullif((w ->> 'page_count')::int, 0),
    nullif((w ->> 'episode_count')::int, 0),
    nullif(left(btrim(w ->> 'publisher'), 200), ''),
    plats,
    story,
    src,
    ext,
    auth.uid()
  )
  returning id into wid;
  return wid;
end $$;

-- ---------------------------------------------------------------------
-- Oynanan saat günlüğü
-- ---------------------------------------------------------------------
alter table public.reading_log drop constraint if exists reading_log_unit_check;
alter table public.reading_log add constraint reading_log_unit_check check (unit in ('page', 'episode', 'hour'));

create or replace function public.log_reading_progress(uid uuid, p_work uuid, p_high int, p_progress int)
returns void language plpgsql security definer set search_path = '' as $$
declare
  wtype public.work_type;
  total int;
  delta int;
  today date;
begin
  select w.type, case when w.type = 'book' then w.page_count else w.episode_count end into wtype, total
  from public.works w where w.id = p_work;
  if wtype is null or wtype = 'movie' then return; end if;
  if wtype = 'game' then
    -- Oyunda ilerleme = toplam oynanan saat. Bir günde en çok 24 saat sayılır:
    -- eski saatleri bir kerede girmek yarışmayı ve günlüğü şişirmez.
    today := public.local_day(uid);
    delta := least(p_progress, 100000) - coalesce(p_high, 0);
    delta := least(delta, 24 - (select coalesce(sum(amount), 0) from public.reading_log
                                where user_id = uid and unit = 'hour' and day = today)::int);
    if delta > 0 then
      insert into public.reading_log (user_id, work_id, day, unit, amount) values (uid, p_work, today, 'hour', delta);
    end if;
    return;
  end if;
  -- Eserin uzunluğunu aşan ilerleme sayılmaz (uzunluk bilinmiyorsa makul üst sınır)
  delta := least(p_progress, coalesce(total, case when wtype = 'book' then 3000 else 500 end)) - coalesce(p_high, 0);
  if delta > 0 then
    insert into public.reading_log (user_id, work_id, day, unit, amount)
    values (uid, p_work, public.local_day(uid), case when wtype = 'book' then 'page' else 'episode' end, delta);
  end if;
end $$;
revoke all on function public.log_reading_progress(uuid, uuid, int, int) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- İstatistikler: oyun sayısı, saat, %100, platform dağılımı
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
      'games', (select count(*) from done where type = 'game'),
      'games_full', (select count(*) from done where type = 'game' and full_completion),
      -- Oyun saati: tüm zamanlarda oyunlara yazılan toplam saat, yıl seçiliyse o yıl günlüğe düşen saat
      'hours', case when y0 is null then (select coalesce(sum(progress), 0) from e where type = 'game')
                    else (select coalesce(sum(amount), 0) from lg where unit = 'hour') end,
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
        'hours', (select coalesce(sum(amount), 0) from public.reading_log l where l.user_id = target and l.unit = 'hour' and l.day >= m and l.day < m + interval '1 month'),
        'games', (select count(*) from e where e.status = 'completed' and e.type = 'game' and e.finished_at >= m and e.finished_at < m + interval '1 month'),
        'watched', (select count(*) from e where e.status = 'completed' and e.type in ('movie', 'series') and e.finished_at >= m and e.finished_at < m + interval '1 month')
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
    -- Oyunların oynandığı platformlar (yıl seçiliyse o yıl bitirilenler)
    'platforms', (select coalesce(jsonb_agg(jsonb_build_object('platform', platform, 'count', n) order by n desc, platform), '[]') from (
        select platform, count(*)::int n from e
        where type = 'game' and platform is not null and status <> 'planned'
          and (y0 is null or (status = 'completed' and finished_at >= y0 and finished_at < y1))
        group by platform order by n desc limit 12) z),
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

-- Profil başlığındaki yıllık sayılar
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
    'i_blocked', exists (select 1 from public.user_blocks b where b.blocker_id = auth.uid() and b.blocked_id = target),
    'blocked_me', exists (select 1 from public.user_blocks b where b.blocker_id = target and b.blocked_id = auth.uid()),
    'muted', exists (select 1 from public.user_mutes m where m.muter_id = auth.uid() and m.muted_id = target),
    'year', y
  );
  if not public.can_view_user(target) then return base; end if;

  select jsonb_build_object(
    'year_completed', jsonb_build_object(
      'book',   count(*) filter (where w.type = 'book'   and e.status = 'completed' and extract(year from e.finished_at) = y),
      'movie',  count(*) filter (where w.type = 'movie'  and e.status = 'completed' and extract(year from e.finished_at) = y),
      'series', count(*) filter (where w.type = 'series' and e.status = 'completed' and extract(year from e.finished_at) = y),
      'game',   count(*) filter (where w.type = 'game'   and e.status = 'completed' and extract(year from e.finished_at) = y)),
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
revoke all on function public.profile_stats(uuid, int) from public, anon;
grant execute on function public.profile_stats(uuid, int) to authenticated;

-- Yıllık özet: bitirilen oyunlar, oynanan saat, %100'ler
create or replace function public.year_in_review(target uuid, yr int default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  y int := coalesce(yr, extract(year from now())::int);
  d0 date;
  d1 date;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if y < 1900 or y > 2200 then raise exception 'bad year'; end if;
  if not public.can_view_user(target) then return jsonb_build_object('year', y, 'can_view', false); end if;
  d0 := make_date(y, 1, 1);
  d1 := make_date(y + 1, 1, 1);

  return (
    with done as (
      select e.*, w.type, w.title, w.cover_url, w.creators, w.page_count, w.episode_count, w.original_language
      from public.library_entries e join public.works w on w.id = e.work_id
      where e.user_id = target and e.status = 'completed' and e.finished_at >= d0 and e.finished_at < d1
    ),
    work_j as (
      select d.*, jsonb_build_object('id', d.work_id, 'title', d.title, 'type', d.type, 'cover_url', d.cover_url,
                                     'creators', d.creators, 'rating', d.rating, 'finished_at', d.finished_at,
                                     'page_count', d.page_count) as j
      from done d
    )
    select jsonb_build_object(
      'year', y,
      'can_view', true,
      'counts', jsonb_build_object(
        'book',   (select count(*) from done where type = 'book'),
        'movie',  (select count(*) from done where type = 'movie'),
        'series', (select count(*) from done where type = 'series'),
        'game',   (select count(*) from done where type = 'game')),
      'hours',    coalesce((select sum(amount) from public.reading_log l where l.user_id = target and l.unit = 'hour'
                              and l.day >= d0 and l.day < d1), 0),
      'full_completions', (select count(*) from done where type = 'game' and full_completion),
      'pages',    coalesce((select sum(page_count) from done where type = 'book'), 0),
      'episodes', coalesce((select sum(episode_count) from done where type = 'series'), 0),
      'avg_rating', (select round(avg(rating)::numeric, 1) from done where rating is not null),
      'top_rated', coalesce((select jsonb_agg(j order by rating desc, finished_at desc)
                             from (select * from work_j where rating is not null order by rating desc, finished_at desc limit 5) t), '[]'::jsonb),
      'top_creator', (select jsonb_build_object('name', c, 'count', n)
                      from (select c, count(*) as n from done, unnest(creators) c group by c order by n desc, c limit 1) t
                      where n >= 2),
      'languages', coalesce((select jsonb_agg(jsonb_build_object('lang', l, 'count', n) order by n desc)
                             from (select original_language as l, count(*) as n from done
                                   where original_language is not null group by 1 order by 2 desc limit 6) t), '[]'::jsonb),
      'language_count', (select count(distinct original_language) from done),
      'months', (select jsonb_agg(coalesce(m.n, 0) order by g.m)
                 from generate_series(1, 12) g(m)
                 left join (select extract(month from finished_at)::int as m, count(*) as n from done group by 1) m on m.m = g.m),
      'longest_book', (select j from work_j where type = 'book' and page_count is not null order by page_count desc limit 1),
      'first', (select j from work_j order by finished_at, updated_at limit 1),
      'last',  (select j from work_j order by finished_at desc, updated_at desc limit 1),
      'reviews', (select count(*) from done where review is not null and btrim(review) <> ''),
      'rewatches', (select count(*) from done where times_completed > 1),
      'quotes', (select count(*) from public.posts p where p.author_id = target and p.quote_text is not null
                   and p.created_at >= d0 and p.created_at < d1),
      'posts', (select count(*) from public.posts p where p.author_id = target and p.created_at >= d0 and p.created_at < d1),
      'achievements', (select count(*) from public.user_achievements a where a.user_id = target
                         and a.earned_at >= d0 and a.earned_at < d1)
    )
  );
end $$;
revoke execute on function public.year_in_review(uuid, int) from public, anon;
grant execute on function public.year_in_review(uuid, int) to authenticated;

-- ---------------------------------------------------------------------
-- Yarışmalar: "oynanan saat" ölçütü; "izlenen" yalnızca film + dizi
-- ---------------------------------------------------------------------
alter table public.challenges drop constraint if exists challenges_metric_check;
alter table public.challenges add constraint challenges_metric_check
  check (metric in ('pages', 'books', 'watched', 'episodes', 'minutes', 'hours'));

create or replace function public.challenge_score(uid uuid, p_metric text, p_from timestamptz, p_to timestamptz)
returns int language sql stable security definer set search_path = '' as $$
  select case p_metric
    when 'pages' then (select coalesce(sum(amount), 0) from public.reading_log where user_id = uid and unit = 'page' and created_at >= p_from and created_at < p_to)
    when 'episodes' then (select coalesce(sum(amount), 0) from public.reading_log where user_id = uid and unit = 'episode' and created_at >= p_from and created_at < p_to)
    when 'minutes' then (select coalesce(sum(minutes), 0) from public.reading_sessions where user_id = uid and not manual and ended_at is not null and started_at >= p_from and started_at < p_to)
    when 'hours' then (select coalesce(sum(amount), 0) from public.reading_log where user_id = uid and unit = 'hour' and created_at >= p_from and created_at < p_to)
    when 'books' then (select count(*) from public.library_entries e join public.works w on w.id = e.work_id
                       where e.user_id = uid and w.type = 'book' and e.status = 'completed' and e.completed_at >= p_from and e.completed_at < p_to)
    when 'watched' then (select count(*) from public.library_entries e join public.works w on w.id = e.work_id
                         where e.user_id = uid and w.type in ('movie', 'series') and e.status = 'completed' and e.completed_at >= p_from and e.completed_at < p_to)
  end::int
$$;
revoke all on function public.challenge_score(uuid, text, timestamptz, timestamptz) from public, anon, authenticated;

create or replace function public.monthly_leaderboard(p_metric text, p_month date default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  m0 timestamptz := date_trunc('month', coalesce(p_month, now()::date)::timestamptz);
  m1 timestamptz := date_trunc('month', coalesce(p_month, now()::date)::timestamptz) + interval '1 month';
begin
  if p_metric not in ('pages', 'books', 'watched', 'episodes', 'minutes', 'hours') then raise exception 'bad metric'; end if;
  return (select coalesce(jsonb_agg(x order by (x->>'score')::int desc, x->>'display_name'), '[]') from (
    select jsonb_build_object('id', p.id, 'username', p.username, 'display_name', p.display_name, 'avatar_url', p.avatar_url,
             'me', p.id = uid, 'score', public.challenge_score(p.id, p_metric, m0, m1)) x
    from public.profiles p
    where p.id = uid or (p.id in (select following_id from public.follows where follower_id = uid and status = 'accepted')
                         and public.can_view_user(p.id))
    limit 51) z);
end $$;
revoke all on function public.monthly_leaderboard(text, date) from public, anon;
grant execute on function public.monthly_leaderboard(text, date) to authenticated;
