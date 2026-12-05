-- =====================================================================
-- Güvenlik: kullanıcı engelleme, sessize alma ve şikayet
--   Engelleme iki yönlüdür: iki taraf da birbirinin profilini, paylaşımlarını,
--   yorumlarını ve yazılarını göremez; takip, mesaj, sohbete ekleme ve bildirim olmaz.
--   Engellenen kişiye bir şey bildirilmez. Takipler (iki yönde de) düşer.
--   Sessize alma: sadece o kişinin paylaşımları akışımdan çıkar, karşı taraf bilmez.
--   Şikayet: yöneticiler (app_admins) listeler, kapatır veya içeriği kaldırır.
-- =====================================================================

create table public.user_blocks (
  blocker_id uuid not null references public.profiles (id) on delete cascade,
  blocked_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
create index user_blocks_blocked on public.user_blocks (blocked_id);
create index user_blocks_blocker_created on public.user_blocks (blocker_id, created_at desc);

create table public.user_mutes (
  muter_id   uuid not null references public.profiles (id) on delete cascade,
  muted_id   uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (muter_id, muted_id),
  check (muter_id <> muted_id)
);
create index user_mutes_muter_created on public.user_mutes (muter_id, created_at desc);

alter table public.user_blocks enable row level security;
alter table public.user_mutes enable row level security;
-- Kimin seni engellediğini göremezsin; sadece kendi listen
create policy user_blocks_select on public.user_blocks for select to authenticated using (blocker_id = auth.uid());
create policy user_blocks_insert on public.user_blocks for insert to authenticated with check (blocker_id = auth.uid());
create policy user_blocks_delete on public.user_blocks for delete to authenticated using (blocker_id = auth.uid());
create policy user_mutes_select on public.user_mutes for select to authenticated using (muter_id = auth.uid());
create policy user_mutes_insert on public.user_mutes for insert to authenticated with check (muter_id = auth.uid());
create policy user_mutes_delete on public.user_mutes for delete to authenticated using (muter_id = auth.uid());
revoke all on public.user_blocks, public.user_mutes from anon, authenticated;
grant select, delete on public.user_blocks, public.user_mutes to authenticated;
grant insert (blocker_id, blocked_id) on public.user_blocks to authenticated;
grant insert (muter_id, muted_id) on public.user_mutes to authenticated;

create trigger user_blocks_server_timestamps before insert or update on public.user_blocks
  for each row execute function public.force_server_timestamps();
create trigger user_mutes_server_timestamps before insert or update on public.user_mutes
  for each row execute function public.force_server_timestamps();
create trigger user_blocks_rate_limit before insert on public.user_blocks
  for each row execute function public.rate_limit('blocker_id', '60', '1 hour');
create trigger user_mutes_rate_limit before insert on public.user_mutes
  for each row execute function public.rate_limit('muter_id', '60', '1 hour');

-- İki kişi arasında (herhangi bir yönde) engel var mı? Sadece sunucu içinde kullanılır:
-- başkalarının birbirini engelleyip engellemediği sorgulanamasın.
create or replace function public.is_blocked(a uuid, b uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select a is not null and b is not null and a <> b and exists (
    select 1 from public.user_blocks x
    where (x.blocker_id = a and x.blocked_id = b) or (x.blocker_id = b and x.blocked_id = a));
$$;

-- Benimle bu kişi arasında engel var mı? (politikalar ve istemci için)
create or replace function public.blocked_with(other uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_blocked(auth.uid(), other);
$$;

-- Engellenince: takipler, takip istekleri ve birbirinin yazılarını takip etme düşer
create or replace function public.user_blocks_after_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.follows
  where (follower_id = new.blocker_id and following_id = new.blocked_id)
     or (follower_id = new.blocked_id and following_id = new.blocker_id);
  delete from public.writing_follows f using public.writings w
  where w.id = f.writing_id
    and ((f.user_id = new.blocked_id and w.author_id = new.blocker_id)
      or (f.user_id = new.blocker_id and w.author_id = new.blocked_id));
  -- Engelleyen kişi artık bu kişiyi ayrıca sessize almış olmasın (liste sade kalsın)
  delete from public.user_mutes where muter_id = new.blocker_id and muted_id = new.blocked_id;
  return null;
end $$;
create trigger user_blocks_after_insert after insert on public.user_blocks
  for each row execute function public.user_blocks_after_insert();

-- ---------------------------------------------------------------------
-- Görünürlük: engel varsa içerik görünmez (paylaşım, yorum, kütüphane, yazı...)
-- ---------------------------------------------------------------------
create or replace function public.can_view_user_as(viewer uuid, target uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select viewer = target
      or (not public.is_blocked(viewer, target)
          and (exists (select 1 from public.profiles p where p.id = target and not p.is_private)
               or exists (select 1 from public.follows f
                          where f.follower_id = viewer and f.following_id = target and f.status = 'accepted')));
$$;

-- Başkasının paylaşımı altındaki yorumlar: engellediğim/beni engelleyen kişinin yorumları görünmez
create policy comments_not_blocked on public.post_comments as restrictive for select to authenticated
  using (not public.blocked_with(author_id));
create policy writing_comments_not_blocked on public.writing_comments as restrictive for select to authenticated
  using (not public.blocked_with(author_id));

-- Takip edilemez (istek de gönderilemez)
create policy follows_not_blocked on public.follows as restrictive for insert to authenticated
  with check (not public.blocked_with(following_id));

-- Sohbet: engelli biriyle sohbet başlatılamaz, gruba eklenemez
create or replace function public.conversation_members_block_check()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and new.user_id <> auth.uid() and public.is_blocked(auth.uid(), new.user_id) then
    raise exception 'blocked user';
  end if;
  return new;
end $$;
create trigger conversation_members_block_check before insert on public.conversation_members
  for each row execute function public.conversation_members_block_check();

-- Birebir sohbette karşı taraf engelliyse mesaj gönderilemez
create or replace function public.dm_blocked(conv uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.conversations c
    join public.conversation_members m on m.conversation_id = c.id and m.user_id <> auth.uid()
    where c.id = conv and c.kind = 'direct' and public.is_blocked(auth.uid(), m.user_id));
$$;
create policy messages_not_blocked on public.messages as restrictive for insert to authenticated
  with check (not public.dm_blocked(conversation_id));

-- Engelli kişiden bildirim gelmez (bahsetme, tepki, yorum, beğeni, takip...)
create or replace function public.notifications_block_filter()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.actor_id is not null and public.is_blocked(new.user_id, new.actor_id) then return null; end if;
  return new;
end $$;
create trigger notifications_block_filter before insert on public.notifications
  for each row execute function public.notifications_block_filter();

-- ---------------------------------------------------------------------
-- Akış: sessize aldıklarımın paylaşımları gelmez (Keşfet'te de)
-- ---------------------------------------------------------------------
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
        and not exists (select 1 from public.user_mutes m where m.muter_id = auth.uid() and m.muted_id = p.author_id)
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
        and not exists (select 1 from public.user_mutes m where m.muter_id = auth.uid() and m.muted_id = p.author_id)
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

-- Kimi takip etmeli: engelli kişiler önerilmez
create or replace function public.suggest_users(lim int default 5)
returns setof jsonb language sql stable security definer set search_path = '' as $$
  with mine as (
    select work_id from public.library_entries
    where user_id = auth.uid() and (status = 'completed' or rating >= 7) and coalesce(rating, 7) >= 7
  ),
  candidates as (
    select a.id,
           count(distinct m.work_id) as shared,
           (select count(*) from public.follows f where f.following_id = a.id and f.status = 'accepted') as followers
    from public.profiles a
    left join public.library_entries e on e.user_id = a.id
      and (e.status = 'completed' or e.rating >= 7) and coalesce(e.rating, 7) >= 7
    left join mine m on m.work_id = e.work_id
    where a.id <> auth.uid() and not a.is_private and a.onboarded
      and not exists (select 1 from public.follows f where f.follower_id = auth.uid() and f.following_id = a.id)
      and not public.is_blocked(auth.uid(), a.id)
    group by a.id
  )
  select jsonb_build_object(
    'profile', (select jsonb_build_object('id', p.id, 'username', p.username, 'display_name', p.display_name,
                                          'avatar_url', p.avatar_url, 'bio', p.bio) from public.profiles p where p.id = c.id),
    'shared', c.shared,
    'shared_titles', (select coalesce(jsonb_agg(w.title), '[]'::jsonb) from (
                        select w.title from public.library_entries e join public.works w on w.id = e.work_id
                        where e.user_id = c.id and e.work_id in (select work_id from mine)
                        order by e.rating desc nulls last limit 3) w),
    'followers', c.followers)
  from candidates c
  order by c.shared desc, c.followers desc
  limit least(greatest(lim, 1), 20);
$$;

-- Profil özeti: engel/sessize alma durumu da gelsin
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
-- Şikayetler
-- ---------------------------------------------------------------------
create table public.reports (
  id          uuid primary key default gen_random_uuid(),
  reporter_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  target_kind text not null check (target_kind in ('user', 'post', 'comment', 'writing', 'writing_comment', 'message')),
  target_id   uuid not null,
  target_user uuid references public.profiles (id) on delete set null,   -- içeriğin sahibi (sunucu doldurur)
  reason      text not null check (reason in ('spam', 'harassment', 'hate', 'sexual', 'violence', 'self_harm',
                                              'impersonation', 'copyright', 'other')),
  details     text check (char_length(details) <= 1000),
  snapshot    text,                                                      -- şikayet anındaki içerik (sunucu doldurur)
  status      text not null default 'open' check (status in ('open', 'resolved', 'dismissed')),
  created_at  timestamptz not null default now(),
  handled_by  uuid references public.profiles (id) on delete set null,
  handled_at  timestamptz
);
create unique index reports_once on public.reports (reporter_id, target_kind, target_id) where status = 'open';
create index reports_status on public.reports (status, created_at desc);
create index reports_reporter_created on public.reports (reporter_id, created_at desc);

alter table public.reports enable row level security;
create policy reports_select on public.reports for select to authenticated using (reporter_id = auth.uid());
create policy reports_insert on public.reports for insert to authenticated with check (reporter_id = auth.uid());
revoke all on public.reports from anon, authenticated;
grant select on public.reports to authenticated;
grant insert (target_kind, target_id, reason, details) on public.reports to authenticated;

create trigger reports_rate_limit before insert on public.reports
  for each row execute function public.rate_limit('reporter_id', '20', '1 day');

-- Şikayet edilen içeriği bul: şikayet eden görebiliyor olmalı; sahibi ve kısa içeriği kaydedilir
create or replace function public.reports_before_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  owner uuid;
  snap text;
begin
  new.reporter_id := auth.uid();
  new.status := 'open';
  new.handled_by := null;
  new.handled_at := null;
  new.created_at := now();
  new.details := nullif(btrim(new.details), '');

  case new.target_kind
    when 'user' then
      select p.id, p.username || coalesce(' — ' || p.display_name, '') || coalesce(E'\n' || p.bio, '')
        into owner, snap from public.profiles p where p.id = new.target_id;
    when 'post' then
      select p.author_id, coalesce(p.body, p.quote_text, '') into owner, snap
        from public.posts p where p.id = new.target_id and public.can_view_user(p.author_id);
    when 'comment' then
      select c.author_id, c.body into owner, snap
        from public.post_comments c where c.id = new.target_id and public.can_view_post(c.post_id);
    when 'writing' then
      select w.author_id, w.title || coalesce(E'\n' || w.summary, '') into owner, snap
        from public.writings w where w.id = new.target_id and public.can_read_writing(w.id);
    when 'writing_comment' then
      select c.author_id, c.body into owner, snap
        from public.writing_comments c where c.id = new.target_id and public.can_view_writing(c.writing_id);
    when 'message' then
      select m.sender_id, m.body into owner, snap
        from public.messages m where m.id = new.target_id and m.deleted_at is null
        and exists (select 1 from public.conversation_members cm
                    where cm.conversation_id = m.conversation_id and cm.user_id = auth.uid());
  end case;

  if owner is null then raise exception 'report target not found'; end if;
  if owner = auth.uid() then raise exception 'cannot report yourself'; end if;
  new.target_user := owner;
  new.snapshot := left(snap, 1000);
  return new;
end $$;
create trigger reports_before_insert before insert on public.reports
  for each row execute function public.reports_before_insert();

-- Yönetici: şikayet listesi (aynı içerik için kaç şikayet olduğu da gelir)
create or replace function public.admin_reports(status_filter text default 'open', lim int default 50, off int default 0)
returns setof jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_app_admin() then raise exception 'not allowed'; end if;
  return query
  select jsonb_build_object(
    'id', r.id, 'target_kind', r.target_kind, 'target_id', r.target_id, 'reason', r.reason,
    'details', r.details, 'snapshot', r.snapshot, 'status', r.status, 'created_at', r.created_at,
    'handled_at', r.handled_at,
    'same_target', (select count(*) from public.reports o where o.target_kind = r.target_kind and o.target_id = r.target_id),
    'reporter', (select jsonb_build_object('id', p.id, 'username', p.username, 'display_name', p.display_name, 'avatar_url', p.avatar_url)
                 from public.profiles p where p.id = r.reporter_id),
    'target_user', (select jsonb_build_object('id', p.id, 'username', p.username, 'display_name', p.display_name, 'avatar_url', p.avatar_url)
                    from public.profiles p where p.id = r.target_user),
    'post_id', case r.target_kind when 'post' then r.target_id
                                  when 'comment' then (select c.post_id from public.post_comments c where c.id = r.target_id) end,
    'writing_id', case r.target_kind when 'writing' then r.target_id
                                     when 'writing_comment' then (select c.writing_id from public.writing_comments c where c.id = r.target_id) end,
    'chapter_id', case r.target_kind when 'writing_comment' then (select c.chapter_id from public.writing_comments c where c.id = r.target_id) end,
    'exists', case r.target_kind
      when 'user' then exists (select 1 from public.profiles x where x.id = r.target_id)
      when 'post' then exists (select 1 from public.posts x where x.id = r.target_id)
      when 'comment' then exists (select 1 from public.post_comments x where x.id = r.target_id)
      when 'writing' then exists (select 1 from public.writings x where x.id = r.target_id)
      when 'writing_comment' then exists (select 1 from public.writing_comments x where x.id = r.target_id)
      when 'message' then exists (select 1 from public.messages x where x.id = r.target_id and x.deleted_at is null) end)
  from public.reports r
  where status_filter = 'all' or r.status = status_filter
  order by r.created_at desc
  offset greatest(off, 0) limit least(greatest(lim, 1), 100);
end $$;

-- Yönetici: şikayeti kapat ('dismiss' = asılsız, 'resolve' = ilgilenildi, 'remove' = içeriği kaldır)
-- Aynı içerik için açık olan tüm şikayetler birlikte kapanır.
create or replace function public.admin_handle_report(report uuid, action text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  r public.reports;
begin
  if not public.is_app_admin() then raise exception 'not allowed'; end if;
  if action not in ('dismiss', 'resolve', 'remove') then raise exception 'unknown action'; end if;
  select * into r from public.reports where id = report;
  if r.id is null then raise exception 'report not found'; end if;

  if action = 'remove' then
    case r.target_kind
      when 'post' then delete from public.posts where id = r.target_id;
      when 'comment' then delete from public.post_comments where id = r.target_id;
      when 'writing' then delete from public.writings where id = r.target_id;
      when 'writing_comment' then delete from public.writing_comments where id = r.target_id;
      when 'message' then update public.messages set deleted_at = now() where id = r.target_id and deleted_at is null;
      else raise exception 'cannot remove a user';
    end case;
  end if;

  update public.reports
  set status = case action when 'dismiss' then 'dismissed' else 'resolved' end,
      handled_by = auth.uid(), handled_at = now()
  where target_kind = r.target_kind and target_id = r.target_id and status = 'open';
end $$;

revoke execute on function
  public.is_blocked(uuid, uuid), public.user_blocks_after_insert(), public.conversation_members_block_check(),
  public.notifications_block_filter(), public.reports_before_insert()
  from public, anon, authenticated;
revoke execute on function
  public.blocked_with(uuid), public.dm_blocked(uuid), public.admin_reports(text, int, int), public.admin_handle_report(uuid, text),
  public.get_posts(text, uuid, timestamptz, int, int), public.suggest_users(int), public.profile_stats(uuid, int),
  public.can_view_user_as(uuid, uuid)
  from public, anon;
grant execute on function
  public.blocked_with(uuid), public.dm_blocked(uuid), public.admin_reports(text, int, int), public.admin_handle_report(uuid, text),
  public.get_posts(text, uuid, timestamptz, int, int), public.suggest_users(int), public.profile_stats(uuid, int)
  to authenticated;
