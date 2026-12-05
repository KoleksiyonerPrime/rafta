-- =====================================================================
-- Sana özel öneriler
--   recommend_for_me : seninle aynı şeyleri sevenlerin sevdikleri (+ yedek: son dönemin sevilenleri)
--   similar_works    : "bunu sevenler şunları da sevdi"
--   friends_now      : takip ettiklerinin şu an okuduğu / izlediği
-- "Sevmek" = 8+ puan ya da favori. Sadece görebildiğin hesaplar sayılır
-- (gizli hesaplar yalnızca takipçilerinin önerilerine katkı verir).
-- =====================================================================

create index if not exists library_work_liked on public.library_entries (work_id, user_id) where rating >= 7 or is_favorite;
create index if not exists library_user_liked on public.library_entries (user_id, work_id) where rating >= 7 or is_favorite;

create or replace function public.recommend_for_me(kind public.work_type default null, lim int default 24)
returns setof jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  n int := least(greatest(lim, 1), 60);
begin
  if me is null then raise exception 'not authenticated'; end if;
  return query
  with mine as (
    select e.work_id from public.library_entries e
    where e.user_id = me and (e.rating >= 8 or e.is_favorite)
  ),
  neighbors as (
    -- Benimle en çok ortak sevdiği olan kişiler
    select e.user_id, count(*) as overlap
    from mine m
    join public.library_entries e on e.work_id = m.work_id and e.user_id <> me and (e.rating >= 8 or e.is_favorite)
    where public.can_view_user(e.user_id)
    group by e.user_id
    order by overlap desc
    limit 300
  ),
  sim as (
    select e.work_id, sum(nb.overlap)::numeric as score, count(*) as fans, 1 as tier
    from neighbors nb
    join public.library_entries e on e.user_id = nb.user_id and (e.rating >= 8 or e.is_favorite)
    group by e.work_id
  ),
  popular as (
    -- Yedek: son 180 günde en çok sevilenler (yeni kullanıcı ya da az veri)
    select e.work_id, count(*)::numeric as score, count(*) as fans, 2 as tier
    from public.library_entries e
    where (e.rating >= 8 or e.is_favorite) and e.user_id <> me
      and e.updated_at > now() - interval '180 days'
      and public.can_view_user(e.user_id)
    group by e.work_id
  ),
  ranked as (
    select distinct on (c.work_id) c.*
    from (select * from sim union all select * from popular) c
    where not exists (select 1 from public.library_entries x where x.user_id = me and x.work_id = c.work_id)
    order by c.work_id, c.tier
  )
  select to_jsonb(w) || jsonb_build_object('score', r.score, 'fans', r.fans,
                                           'reason', case when r.tier = 1 then 'similar' else 'popular' end)
  from ranked r join public.works w on w.id = r.work_id
  where kind is null or w.type = kind
  order by r.tier, r.score desc, r.fans desc, w.id
  limit n;
end $$;

create or replace function public.similar_works(target uuid, lim int default 12)
returns setof jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  n int := least(greatest(lim, 1), 30);
begin
  if me is null then raise exception 'not authenticated'; end if;
  return query
  with fans as (
    select e.user_id from public.library_entries e
    where e.work_id = target and (e.rating >= 7 or e.is_favorite) and public.can_view_user(e.user_id)
    limit 1000
  ),
  c as (
    select e.work_id, count(*) as fans, avg(e.rating) as avg_rating
    from fans f
    join public.library_entries e on e.user_id = f.user_id and (e.rating >= 7 or e.is_favorite)
    where e.work_id <> target
    group by e.work_id
  )
  select to_jsonb(w) || jsonb_build_object('fans', c.fans, 'in_library',
                                           exists (select 1 from public.library_entries x where x.user_id = me and x.work_id = w.id))
  from c join public.works w on w.id = c.work_id
  order by c.fans desc, c.avg_rating desc nulls last, w.id
  limit n;
end $$;

create or replace function public.friends_now(lim int default 20)
returns setof jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  n int := least(greatest(lim, 1), 50);
begin
  if me is null then raise exception 'not authenticated'; end if;
  return query
  select jsonb_build_object(
           'user', jsonb_build_object('id', p.id, 'username', p.username, 'display_name', p.display_name, 'avatar_url', p.avatar_url),
           'work', to_jsonb(w),
           'progress', e.progress,
           'updated_at', e.updated_at)
  from public.follows f
  join public.library_entries e on e.user_id = f.following_id and e.status = 'in_progress'
  join public.profiles p on p.id = e.user_id
  join public.works w on w.id = e.work_id
  where f.follower_id = me and f.status = 'accepted'
  order by e.updated_at desc
  limit n;
end $$;

revoke execute on function public.recommend_for_me(public.work_type, int) from public, anon;
revoke execute on function public.similar_works(uuid, int) from public, anon;
revoke execute on function public.friends_now(int) from public, anon;
grant execute on function public.recommend_for_me(public.work_type, int) to authenticated;
grant execute on function public.similar_works(uuid, int) to authenticated;
grant execute on function public.friends_now(int) to authenticated;
