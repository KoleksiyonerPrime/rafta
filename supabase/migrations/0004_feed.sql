-- =====================================================================
-- Adım 5: Zaman akışı - emoji tepkileri, yanıtlar, @bahsetme,
-- yeniden paylaşım/alıntılama, kitaptan alıntı, anket, bildirimler,
-- Keşfet sıralaması ve "kimi takip etmeli" önerileri
-- =====================================================================

-- "X kullanıcısı Y'nin içeriğini görebilir mi?" (bildirimlerde alıcının gözünden bakmak için)
create or replace function public.can_view_user_as(viewer uuid, target uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select viewer = target
      or exists (select 1 from public.profiles p where p.id = target and not p.is_private)
      or exists (select 1 from public.follows f
                 where f.follower_id = viewer and f.following_id = target and f.status = 'accepted');
$$;

create or replace function public.can_view_user(target uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.can_view_user_as(auth.uid(), target);
$$;

-- ---------------------------------------------------------------------
-- Paylaşım türleri
-- ---------------------------------------------------------------------
alter table public.posts
  add column quote_text   text check (char_length(quote_text) <= 2000),   -- kitaptan alıntı
  add column quote_page   int check (quote_page > 0),
  add column repost_of    uuid references public.posts (id) on delete set null,
  add column poll_ends_at timestamptz;

alter table public.posts drop constraint posts_check;
alter table public.posts add constraint posts_has_content
  check (body is not null or work_id is not null or repost_of is not null or quote_text is not null);
alter table public.posts add constraint posts_quote_needs_work
  check (quote_text is null or work_id is not null);
create index posts_repost_of on public.posts (repost_of) where repost_of is not null;

-- Gizli hesapların paylaşımları başkaları tarafından yeniden paylaşılamaz
create or replace function public.can_repost(p_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.posts o join public.profiles a on a.id = o.author_id
                 where o.id = p_id and public.can_view_user(o.author_id)
                   and (not a.is_private or a.id = auth.uid()));
$$;

drop policy posts_insert on public.posts;
create policy posts_insert on public.posts for insert to authenticated
  with check (author_id = auth.uid() and (repost_of is null or public.can_repost(repost_of)));

-- ---------------------------------------------------------------------
-- Emoji tepkileri (kişi başı bir tepki, değiştirilebilir) - beğeninin yerini alır
-- ---------------------------------------------------------------------
drop table public.post_likes;

create table public.post_reactions (
  post_id    uuid not null references public.posts (id) on delete cascade,
  user_id    uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  emoji      text not null check (emoji in ('❤️', '😂', '😮', '😢', '🔥', '👏')),
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
alter table public.post_reactions enable row level security;
create policy reactions_select on public.post_reactions for select to authenticated
  using (public.can_view_post(post_id));
create policy reactions_insert on public.post_reactions for insert to authenticated
  with check (user_id = auth.uid() and public.can_view_post(post_id));
create policy reactions_update on public.post_reactions for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy reactions_delete on public.post_reactions for delete to authenticated
  using (user_id = auth.uid());

-- ---------------------------------------------------------------------
-- Yorum yanıtları (Facebook gibi tek seviye: yanıta yanıt, ana yorumun altına düşer)
-- ---------------------------------------------------------------------
alter table public.post_comments
  add column parent_id uuid references public.post_comments (id) on delete cascade;
create index post_comments_parent on public.post_comments (parent_id) where parent_id is not null;

create or replace function public.comments_flatten_parent()
returns trigger language plpgsql set search_path = '' as $$
declare
  root uuid;
  root_post uuid;
begin
  if new.parent_id is null then return new; end if;
  select coalesce(c.parent_id, c.id), c.post_id into root, root_post from public.post_comments c where c.id = new.parent_id;
  if root_post is distinct from new.post_id then raise exception 'reply must belong to the same post'; end if;
  new.parent_id := root;
  return new;
end $$;
create trigger comments_flatten_parent before insert on public.post_comments
  for each row execute function public.comments_flatten_parent();

-- ---------------------------------------------------------------------
-- Anketler: 2-4 seçenek, kişi başı bir oy (değiştirilebilir)
-- ---------------------------------------------------------------------
create table public.poll_options (
  id       uuid primary key default gen_random_uuid(),
  post_id  uuid not null references public.posts (id) on delete cascade,
  position smallint not null check (position between 1 and 4),
  label    text not null check (char_length(btrim(label)) between 1 and 100),
  unique (post_id, position)
);

create table public.poll_votes (
  post_id    uuid not null references public.posts (id) on delete cascade,
  option_id  uuid not null references public.poll_options (id) on delete cascade,
  user_id    uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
create index poll_votes_option on public.poll_votes (option_id);

create or replace function public.poll_is_open(p_id uuid, opt uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.posts p join public.poll_options o on o.post_id = p.id
                 where p.id = p_id and o.id = opt and (p.poll_ends_at is null or p.poll_ends_at > now()));
$$;

alter table public.poll_options enable row level security;
alter table public.poll_votes   enable row level security;
create policy poll_options_select on public.poll_options for select to authenticated
  using (public.can_view_post(post_id));
create policy poll_options_insert on public.poll_options for insert to authenticated
  with check (exists (select 1 from public.posts p where p.id = post_id and p.author_id = auth.uid()));
create policy poll_votes_select on public.poll_votes for select to authenticated
  using (public.can_view_post(post_id));
create policy poll_votes_insert on public.poll_votes for insert to authenticated
  with check (user_id = auth.uid() and public.can_view_post(post_id) and public.poll_is_open(post_id, option_id));
create policy poll_votes_update on public.poll_votes for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid() and public.poll_is_open(post_id, option_id));
create policy poll_votes_delete on public.poll_votes for delete to authenticated
  using (user_id = auth.uid() and public.poll_is_open(post_id, option_id));

-- Paylaşımı (ve varsa anket seçeneklerini) tek seferde oluştur
create or replace function public.create_post(
  body text default null,
  work_id uuid default null,
  quote_text text default null,
  quote_page int default null,
  repost_of uuid default null,
  poll_options text[] default null,
  poll_hours int default null
) returns uuid language plpgsql set search_path = '' as $$
declare
  pid uuid;
  i int;
  opts text[] := array(select btrim(o) from unnest(coalesce(poll_options, '{}')) o where btrim(o) <> '');
begin
  if cardinality(opts) = 1 or cardinality(opts) > 4 then raise exception 'a poll needs 2-4 options'; end if;
  insert into public.posts (body, work_id, quote_text, quote_page, repost_of, poll_ends_at)
  values (nullif(btrim(body), ''), work_id, nullif(btrim(quote_text), ''), quote_page, repost_of,
          case when cardinality(opts) >= 2 then now() + make_interval(hours => least(greatest(coalesce(poll_hours, 24), 1), 24 * 14)) end)
  returning id into pid;
  for i in 1 .. cardinality(opts) loop
    insert into public.poll_options (post_id, position, label) values (pid, i, left(opts[i], 100));
  end loop;
  return pid;
end $$;

-- ---------------------------------------------------------------------
-- Bildirimler
-- ---------------------------------------------------------------------
create type public.notification_kind as enum
  ('reaction', 'comment', 'reply', 'mention', 'repost', 'follow', 'follow_request', 'follow_accepted');

create table public.notifications (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles (id) on delete cascade,   -- alıcı
  actor_id   uuid not null references public.profiles (id) on delete cascade,
  kind       public.notification_kind not null,
  post_id    uuid references public.posts (id) on delete cascade,
  comment_id uuid references public.post_comments (id) on delete cascade,
  emoji      text,
  read_at    timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user on public.notifications (user_id, created_at desc);
create index notifications_unread on public.notifications (user_id) where read_at is null;

alter table public.notifications enable row level security;
create policy notifications_select on public.notifications for select to authenticated using (user_id = auth.uid());
create policy notifications_update on public.notifications for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy notifications_delete on public.notifications for delete to authenticated using (user_id = auth.uid());
revoke insert, update on public.notifications from authenticated, anon;
grant update (read_at) on public.notifications to authenticated;

create or replace function public.notify(
  recipient uuid, actor uuid, k public.notification_kind,
  p_id uuid default null, c_id uuid default null, emo text default null
) returns void language plpgsql security definer set search_path = '' as $$
begin
  if recipient is null or recipient = actor then return; end if;
  -- alıcı paylaşımı göremiyorsa (ör. gizli hesapta bahsedildi) bildirim gitmez
  if p_id is not null and not exists (select 1 from public.posts p where p.id = p_id and public.can_view_user_as(recipient, p.author_id)) then
    return;
  end if;
  insert into public.notifications (user_id, actor_id, kind, post_id, comment_id, emoji) values (recipient, actor, k, p_id, c_id, emo);
end $$;

-- Metindeki @kullaniciadi'ları bul
create or replace function public.mentioned_users(txt text)
returns setof uuid language sql stable security definer set search_path = '' as $$
  select distinct p.id
  from regexp_matches(coalesce(txt, ''), '@([A-Za-z0-9_.]{3,30})', 'g') m
  join public.profiles p on lower(p.username) = lower(rtrim(m[1], '.'));
$$;

create or replace function public.posts_after_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
declare u uuid;
begin
  if new.repost_of is not null then
    perform public.notify((select author_id from public.posts where id = new.repost_of), new.author_id, 'repost', new.id);
  end if;
  for u in select public.mentioned_users(new.body) loop
    perform public.notify(u, new.author_id, 'mention', new.id);
  end loop;
  return new;
end $$;
create trigger posts_after_insert after insert on public.posts
  for each row execute function public.posts_after_insert();

create or replace function public.reactions_after_write()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- aynı kişinin aynı paylaşıma eski tepki bildirimi tekrar etmesin
  delete from public.notifications where kind = 'reaction' and actor_id = new.user_id and post_id = new.post_id;
  perform public.notify((select author_id from public.posts where id = new.post_id), new.user_id, 'reaction', new.post_id, null, new.emoji);
  return new;
end $$;
create trigger reactions_after_write after insert or update of emoji on public.post_reactions
  for each row execute function public.reactions_after_write();

create or replace function public.comments_after_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  post_author uuid := (select author_id from public.posts where id = new.post_id);
  parent_author uuid := (select author_id from public.post_comments where id = new.parent_id);
  u uuid;
begin
  if parent_author is not null then
    perform public.notify(parent_author, new.author_id, 'reply', new.post_id, new.id);
  end if;
  if parent_author is distinct from post_author then
    perform public.notify(post_author, new.author_id, 'comment', new.post_id, new.id);
  end if;
  for u in select public.mentioned_users(new.body) loop
    if u is distinct from post_author and u is distinct from parent_author then
      perform public.notify(u, new.author_id, 'mention', new.post_id, new.id);
    end if;
  end loop;
  return new;
end $$;
create trigger comments_after_insert after insert on public.post_comments
  for each row execute function public.comments_after_insert();

create or replace function public.follows_after_change()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform public.notify(new.following_id, new.follower_id,
      case when new.status = 'pending' then 'follow_request' else 'follow' end::public.notification_kind);
  elsif tg_op = 'UPDATE' and old.status = 'pending' and new.status = 'accepted' then
    delete from public.notifications where kind = 'follow_request' and user_id = new.following_id and actor_id = new.follower_id;
    perform public.notify(new.follower_id, new.following_id, 'follow_accepted');
  elsif tg_op = 'DELETE' and old.status = 'pending' then
    delete from public.notifications where kind = 'follow_request' and user_id = old.following_id and actor_id = old.follower_id;
  end if;
  return coalesce(new, old);
end $$;
create trigger follows_after_change after insert or update or delete on public.follows
  for each row execute function public.follows_after_change();

-- ---------------------------------------------------------------------
-- Akış: paylaşımı tüm ayrıntılarıyla tek JSON olarak döndür (tek istekte akış)
-- ---------------------------------------------------------------------
create or replace function public.post_json(p public.posts)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', p.id,
    'body', p.body,
    'created_at', p.created_at,
    'quote_text', p.quote_text,
    'quote_page', p.quote_page,
    'repost_of', p.repost_of,
    'author', (select jsonb_build_object('id', a.id, 'username', a.username, 'display_name', a.display_name,
                                         'avatar_url', a.avatar_url, 'is_private', a.is_private)
               from public.profiles a where a.id = p.author_id),
    'work', (select to_jsonb(w) - 'search_text' from public.works w where w.id = p.work_id),
    'entry', (select jsonb_build_object('status', e.status, 'rating', e.rating)
              from public.library_entries e where e.id = p.entry_id),
    'reactions', coalesce((select jsonb_object_agg(x.emoji, x.c)
                           from (select r.emoji, count(*) as c from public.post_reactions r
                                 where r.post_id = p.id group by r.emoji) x), '{}'::jsonb),
    'my_reaction', (select r.emoji from public.post_reactions r where r.post_id = p.id and r.user_id = auth.uid()),
    'comment_count', (select count(*) from public.post_comments c where c.post_id = p.id),
    'repost_count', (select count(*) from public.posts r where r.repost_of = p.id),
    'reposted_by_me', exists (select 1 from public.posts r where r.repost_of = p.id and r.author_id = auth.uid() and r.body is null),
    'poll', case when exists (select 1 from public.poll_options o where o.post_id = p.id) then jsonb_build_object(
      'ends_at', p.poll_ends_at,
      'my_vote', (select v.option_id from public.poll_votes v where v.post_id = p.id and v.user_id = auth.uid()),
      'options', (select jsonb_agg(jsonb_build_object('id', o.id, 'label', o.label,
                                   'votes', (select count(*) from public.poll_votes v where v.option_id = o.id))
                                   order by o.position)
                  from public.poll_options o where o.post_id = p.id)) end
  );
$$;

-- mode: 'following' (takip edilenler), 'explore' (popüler herkese açık), 'user' (bir profil), 'post' (tek paylaşım)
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

drop function public.get_feed(timestamptz, int);

-- ---------------------------------------------------------------------
-- Kimi takip etmeli: benzer kitap/film/dizileri yüksek puanlayan (veya bitiren)
-- herkese açık hesaplar; ortak eser yoksa en çok takip edilenler
-- ---------------------------------------------------------------------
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

-- Bildirimler anlık gelsin
alter publication supabase_realtime add table public.notifications;
