-- =====================================================================
-- Yıllık özet ("Rafta Yılın"): bir yılda bitirilenlerin özeti.
-- Profili görebilen herkes bakabilir (gizli hesap: sadece takipçiler).
-- =====================================================================

create index if not exists library_user_finished on public.library_entries (user_id, finished_at) where status = 'completed';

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
        'series', (select count(*) from done where type = 'series')),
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
