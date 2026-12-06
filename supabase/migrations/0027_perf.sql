-- =====================================================================
-- Ölçek: güvenlik kuralları, dizinler, akış sorguları
--   1) RLS kurallarındaki auth.uid() her satırda yeniden hesaplanmasın:
--      (select auth.uid()) bir kez hesaplanır (Supabase önerisi, auth_rls_initplan)
--   2) Dizinsiz yabancı anahtarlara dizin (silme/birleştirme hızı)
--   3) Takip akışı: tüm paylaşımları taramak yerine takip edilen her kişinin
--      en yeni paylaşımlarından seç; Keşfet: puanı yalnızca son adaylar için hesapla
-- =====================================================================

-- 1) Kuralları yeniden yaz (anlamı aynı kalır)
do $$
declare
  r record;
  q text;
  c text;
  stmt text;
begin
  for r in
    select schemaname, tablename, policyname, qual, with_check from pg_policies
    where schemaname in ('public', 'storage')
      and (coalesce(qual, '') ~ 'auth\.uid\(\)' or coalesce(with_check, '') ~ 'auth\.uid\(\)')
  loop
    q := replace(replace(replace(r.qual, 'SELECT auth.uid()', '§uid§'), 'auth.uid()', '(select auth.uid())'), '§uid§', 'SELECT auth.uid()');
    c := replace(replace(replace(r.with_check, 'SELECT auth.uid()', '§uid§'), 'auth.uid()', '(select auth.uid())'), '§uid§', 'SELECT auth.uid()');
    stmt := format('alter policy %I on %I.%I', r.policyname, r.schemaname, r.tablename)
            || coalesce(' using (' || q || ')', '') || coalesce(' with check (' || c || ')', '');
    begin
      execute stmt;
    exception when insufficient_privilege then
      raise notice 'atlandı (yetki yok): %.%', r.tablename, r.policyname;
    end;
  end loop;
end $$;

-- 2) Dizinsiz yabancı anahtarlar (ilk sütunu anahtarla başlayan bir dizin yoksa)
do $$
declare
  r record;
begin
  for r in
    select c.conrelid::regclass as tbl, cl.relname as tname, c.conname,
           array_agg(a.attname order by k.ord) as cols
    from pg_constraint c
    join pg_class cl on cl.oid = c.conrelid
    join pg_namespace n on n.oid = cl.relnamespace and n.nspname = 'public'
    cross join lateral unnest(c.conkey) with ordinality as k(attnum, ord)
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.attnum
    where c.contype = 'f'
      and not exists (
        select 1 from pg_index i
        where i.indrelid = c.conrelid
          and (i.indkey::int2[])[0:array_length(c.conkey, 1) - 1] = c.conkey)
    group by c.conrelid, cl.relname, c.conname
  loop
    execute format('create index if not exists %I on %s (%s)',
                   left(r.tname || '_' || array_to_string(r.cols, '_') || '_fk', 63), r.tbl,
                   (select string_agg(quote_ident(x), ', ') from unnest(r.cols) x));
  end loop;
end $$;

-- 3) Akış
create or replace function public.get_posts(
  mode text default 'following',
  target uuid default null,
  before timestamptz default null,
  off int default 0,
  lim int default 20
) returns setof jsonb language plpgsql stable set search_path = '' as $$
declare
  n int := least(greatest(lim, 1), 50);
  me uuid := auth.uid();
  ids uuid[];
begin
  if mode = 'following' then
    -- Takip ettiğim her kişinin (ve benim) en yeni n paylaşımı, sonra hepsinden en yeni n tanesi
    select array(
      select x.id from (
        select me as author_id
        union
        select f.following_id from public.follows f where f.follower_id = me and f.status = 'accepted'
      ) au
      cross join lateral (
        select p.id, p.created_at from public.posts p
        where p.author_id = au.author_id and p.created_at < coalesce(before, 'infinity')
        order by p.created_at desc limit n
      ) x
      where not exists (select 1 from public.user_mutes m where m.muter_id = me and m.muted_id = au.author_id)
      order by x.created_at desc limit n) into ids;
  elsif mode = 'user' then
    select array(
      select p.id from public.posts p
      where p.author_id = target and p.created_at < coalesce(before, 'infinity')
      order by p.created_at desc limit n) into ids;
  elsif mode = 'post' then
    ids := array[target];
  elsif mode = 'quotes' then
    select array(
      select p.id from public.posts p
      where p.author_id = target and p.quote_text is not null and p.created_at < coalesce(before, 'infinity')
      order by p.created_at desc limit n) into ids;
  elsif mode = 'work_quotes' then
    select array(
      select p.id from public.posts p
      where p.work_id = target and p.quote_text is not null and p.created_at < coalesce(before, 'infinity')
        and public.can_view_user(p.author_id)
      order by p.created_at desc limit n) into ids;
  elsif mode = 'explore' then
    -- Keşfet: son 14 günün en yeni 1500 adayı içinden en çok etkileşim alanlar
    select array(
      select c.id from (
        select p.id, p.created_at from public.posts p join public.profiles a on a.id = p.author_id
        where not a.is_private and p.author_id <> me
          and p.repost_of is null
          and p.created_at > now() - interval '14 days'
          and not exists (select 1 from public.follows f where f.follower_id = me and f.following_id = p.author_id)
          and not exists (select 1 from public.user_mutes m where m.muter_id = me and m.muted_id = p.author_id)
        order by p.created_at desc limit 1500
      ) c
      order by ((select count(*) from public.post_reactions r where r.post_id = c.id)
                + 2 * (select count(*) from public.post_comments pc where pc.post_id = c.id)
                + 3 * (select count(*) from public.posts rp where rp.repost_of = c.id) + 1)
               / power(extract(epoch from now() - c.created_at) / 3600 + 2, 1.5) desc,
               c.created_at desc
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
