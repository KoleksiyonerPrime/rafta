-- =====================================================================
-- Alıntılar: bir profilin ve bir eserin alıntı paylaşımları
-- (alıntılar posts.quote_text olarak 0004'ten beri var)
-- =====================================================================

create index if not exists posts_work_quotes on public.posts (work_id, created_at desc) where quote_text is not null;
create index if not exists posts_author_quotes on public.posts (author_id, created_at desc) where quote_text is not null;

-- mode: 'following', 'explore', 'user', 'post', 'quotes' (bir profilin alıntıları), 'work_quotes' (bir eserin alıntıları)
create or replace function public.get_posts(
  mode text default 'following',
  target uuid default null,
  before timestamptz default null,
  off int default 0,
  lim int default 20
) returns setof jsonb language plpgsql stable set search_path = '' as $$
declare
  n int := least(greatest(lim, 1), 50);
  ids uuid[];
begin
  if mode = 'following' then
    select array(
      select p.id from public.posts p
      where p.created_at < coalesce(before, 'infinity')
        and (p.author_id = auth.uid()
             or exists (select 1 from public.follows f where f.follower_id = auth.uid()
                        and f.following_id = p.author_id and f.status = 'accepted'))
      order by p.created_at desc limit n) into ids;
  elsif mode = 'user' then
    select array(
      select p.id from public.posts p
      where p.author_id = target and p.created_at < coalesce(before, 'infinity')
      order by p.created_at desc limit n) into ids;
  elsif mode = 'post' then
    ids := array[target];
  elsif mode = 'quotes' then
    -- Bir profilin alıntıları
    select array(
      select p.id from public.posts p
      where p.author_id = target and p.quote_text is not null and p.created_at < coalesce(before, 'infinity')
      order by p.created_at desc limit n) into ids;
  elsif mode = 'work_quotes' then
    -- Bir eserden herkesin alıntıları (görebildiğin hesaplardan; RLS aşağıda uygulanır)
    select array(
      select p.id from public.posts p
      where p.work_id = target and p.quote_text is not null and p.created_at < coalesce(before, 'infinity')
        and public.can_view_user(p.author_id)
      order by p.created_at desc limit n) into ids;
  elsif mode = 'explore' then
    -- Keşfet: takip etmediğin herkese açık hesapların son 14 gündeki en çok etkileşim alan paylaşımları
    select array(
      select p.id from public.posts p join public.profiles a on a.id = p.author_id
      where not a.is_private and p.author_id <> auth.uid()
        and p.repost_of is null
        and p.created_at > now() - interval '14 days'
        and not exists (select 1 from public.follows f where f.follower_id = auth.uid() and f.following_id = p.author_id)
      order by ((select count(*) from public.post_reactions r where r.post_id = p.id)
                + 2 * (select count(*) from public.post_comments c where c.post_id = p.id)
                + 3 * (select count(*) from public.posts rp where rp.repost_of = p.id) + 1)
               / power(extract(epoch from now() - p.created_at) / 3600 + 2, 1.5) desc,
               p.created_at desc
      offset greatest(off, 0) limit n) into ids;
  else
    raise exception 'unknown mode %', mode;
  end if;

  -- RLS burada da geçerli: görünmeyen paylaşımlar (ve yeniden paylaşılan orijinaller) düşer
  return query
  select public.post_json(p)
         || jsonb_build_object('repost', (select public.post_json(o) from public.posts o where o.id = p.repost_of))
  from unnest(ids) with ordinality as x(id, ord)
  join public.posts p on p.id = x.id
  order by x.ord;
end $$;
