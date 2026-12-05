-- =====================================================================
-- Ortak okuma / izleme kulüpleri
--   Bir kulüp bir eseri birlikte okur/izler. Herkes ilerlemesini girer,
--   sohbette her mesaj yazıldığı yeri (sayfa/bölüm) taşır: o noktaya
--   gelmemiş üyeler mesajı bulanık görür (spoiler koruması).
-- Herkese açık kulübe herkes katılır; gizli kulübe davet koduyla.
-- Yazma işlemleri yalnızca aşağıdaki fonksiyonlarla yapılır.
-- =====================================================================

create table public.clubs (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null references public.profiles (id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 2 and 80),
  description text check (char_length(description) <= 1000),
  work_id     uuid not null references public.works (id) on delete restrict,
  is_public   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index clubs_public_created on public.clubs (created_at desc) where is_public;
create index clubs_work on public.clubs (work_id);

create table public.club_members (
  club_id    uuid not null references public.clubs (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  role       text not null default 'member' check (role in ('owner', 'member')),
  progress   int not null default 0 check (progress between 0 and 100000),
  finished   boolean not null default false,
  joined_at  timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (club_id, user_id)
);
create index club_members_user on public.club_members (user_id);

-- Davet kodu ayrı tabloda: sadece üyeler görür
create table public.club_invites (
  club_id uuid primary key references public.clubs (id) on delete cascade,
  code    text not null unique default substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)
);

create table public.club_posts (
  id          uuid primary key default gen_random_uuid(),
  club_id     uuid not null references public.clubs (id) on delete cascade,
  author_id   uuid not null references public.profiles (id) on delete cascade,
  body        text not null check (char_length(btrim(body)) between 1 and 4000),
  at_progress int not null default 0 check (at_progress between 0 and 100000),
  created_at  timestamptz not null default now()
);
create index club_posts_club_created on public.club_posts (club_id, created_at desc);
create index club_posts_author_created on public.club_posts (author_id, created_at desc);

create trigger club_posts_rate_limit before insert on public.club_posts
  for each row execute function public.rate_limit('author_id', '20', '1 minute');
create trigger club_posts_server_timestamps before insert or update on public.club_posts
  for each row execute function public.force_server_timestamps();

create or replace function public.is_club_member(club uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.club_members m where m.club_id = club and m.user_id = auth.uid());
$$;

alter table public.clubs enable row level security;
alter table public.club_members enable row level security;
alter table public.club_invites enable row level security;
alter table public.club_posts enable row level security;

create policy clubs_select on public.clubs for select to authenticated
  using (is_public or public.is_club_member(id));
create policy clubs_delete on public.clubs for delete to authenticated
  using (owner_id = auth.uid());
create policy club_members_select on public.club_members for select to authenticated
  using (exists (select 1 from public.clubs c where c.id = club_id and (c.is_public or public.is_club_member(c.id))));
-- Ayrılmak (sahip ayrılamaz, kulübü siler) ya da sahibin üye çıkarması
create policy club_members_delete on public.club_members for delete to authenticated
  using (role <> 'owner' and (user_id = auth.uid()
         or exists (select 1 from public.clubs c where c.id = club_id and c.owner_id = auth.uid())));
create policy club_invites_select on public.club_invites for select to authenticated
  using (public.is_club_member(club_id));
create policy club_posts_select on public.club_posts for select to authenticated
  using (public.is_club_member(club_id));
create policy club_posts_delete on public.club_posts for delete to authenticated
  using (author_id = auth.uid() or exists (select 1 from public.clubs c where c.id = club_id and c.owner_id = auth.uid()));

grant select, delete on public.clubs, public.club_members, public.club_posts to authenticated;
grant select on public.club_invites to authenticated;

-- ---------------------------------------------------------------------
-- Fonksiyonlar
-- ---------------------------------------------------------------------
create or replace function public.club_json(c public.clubs)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', c.id, 'name', c.name, 'description', c.description, 'is_public', c.is_public,
    'owner_id', c.owner_id, 'created_at', c.created_at,
    'work', (select to_jsonb(w) from public.works w where w.id = c.work_id),
    'member_count', (select count(*) from public.club_members m where m.club_id = c.id),
    'me', (select jsonb_build_object('role', m.role, 'progress', m.progress, 'finished', m.finished)
           from public.club_members m where m.club_id = c.id and m.user_id = auth.uid()),
    'last_post_at', (select max(p.created_at) from public.club_posts p where p.club_id = c.id));
$$;

create or replace function public.create_club(name text, description text, work uuid, is_public boolean default true)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  cid uuid;
begin
  if me is null then raise exception 'not authenticated'; end if;
  if (select count(*) from public.clubs c where c.owner_id = me and c.created_at > now() - interval '1 day') >= 10 then
    raise exception 'rate limit exceeded' using errcode = 'P0429';
  end if;
  insert into public.clubs (owner_id, name, description, work_id, is_public)
  values (me, btrim(name), nullif(btrim(coalesce(description, '')), ''), work, coalesce(is_public, true))
  returning id into cid;
  insert into public.club_members (club_id, user_id, role) values (cid, me, 'owner');
  insert into public.club_invites (club_id) values (cid);
  return cid;
end $$;

create or replace function public.update_club(club uuid, name text, description text, work uuid, is_public boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  old_work uuid;
begin
  select c.work_id into old_work from public.clubs c where c.id = club and c.owner_id = auth.uid();
  if not found then raise exception 'not allowed'; end if;
  update public.clubs c set name = btrim(update_club.name),
                            description = nullif(btrim(coalesce(update_club.description, '')), ''),
                            work_id = update_club.work, is_public = coalesce(update_club.is_public, c.is_public),
                            updated_at = now()
  where c.id = club;
  -- Yeni esere geçilince herkes baştan başlar
  if old_work <> work then
    update public.club_members m set progress = 0, finished = false, updated_at = now() where m.club_id = club;
  end if;
end $$;

create or replace function public.join_club(club uuid, code text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then raise exception 'not authenticated'; end if;
  if not exists (select 1 from public.clubs c where c.id = club
                   and (c.is_public or exists (select 1 from public.club_invites i where i.club_id = c.id and i.code = btrim(join_club.code)))) then
    raise exception 'not allowed';
  end if;
  if (select count(*) from public.club_members m where m.user_id = me) >= 50 then
    raise exception 'too many clubs';
  end if;
  insert into public.club_members (club_id, user_id) values (club, me) on conflict do nothing;
end $$;

-- Davet koduyla kulübü bul (gizli kulübe katılmadan önce önizleme)
create or replace function public.club_by_code(code text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select public.club_json(c) from public.club_invites i join public.clubs c on c.id = i.club_id
  where auth.uid() is not null and i.code = btrim(club_by_code.code);
$$;

create or replace function public.reset_club_invite(club uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  new_code text := substr(replace(gen_random_uuid()::text, '-', ''), 1, 12);
begin
  if not exists (select 1 from public.clubs c where c.id = club and c.owner_id = auth.uid()) then raise exception 'not allowed'; end if;
  update public.club_invites i set code = new_code where i.club_id = club;
  return new_code;
end $$;

create or replace function public.set_club_progress(club uuid, progress int, finished boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.club_members m
  set progress = greatest(0, least(set_club_progress.progress, 100000)), finished = coalesce(set_club_progress.finished, false), updated_at = now()
  where m.club_id = club and m.user_id = auth.uid();
  if not found then raise exception 'not a member'; end if;
end $$;

create or replace function public.post_club_message(club uuid, body text, at_progress int default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  mine int;
  pid uuid;
begin
  select m.progress into mine from public.club_members m where m.club_id = club and m.user_id = me;
  if not found then raise exception 'not a member'; end if;
  insert into public.club_posts (club_id, author_id, body, at_progress)
  values (club, me, btrim(body), greatest(0, least(coalesce(post_club_message.at_progress, mine), 100000)))
  returning id into pid;
  return pid;
end $$;

-- mode: 'mine' (üye olduklarım) | 'discover' (katılmadığım herkese açık kulüpler) | 'work' (bir eserin herkese açık kulüpleri)
create or replace function public.list_clubs(mode text default 'mine', target uuid default null, lim int default 30)
returns setof jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  n int := least(greatest(lim, 1), 60);
begin
  if me is null then raise exception 'not authenticated'; end if;
  if mode = 'mine' then
    return query select public.club_json(c) from public.clubs c join public.club_members m on m.club_id = c.id and m.user_id = me
                 order by coalesce((select max(p.created_at) from public.club_posts p where p.club_id = c.id), c.created_at) desc limit n;
  elsif mode = 'discover' then
    return query select public.club_json(c) from public.clubs c
                 where c.is_public and not exists (select 1 from public.club_members m where m.club_id = c.id and m.user_id = me)
                 order by (select count(*) from public.club_members m where m.club_id = c.id) desc, c.created_at desc limit n;
  elsif mode = 'work' then
    return query select public.club_json(c) from public.clubs c
                 where c.work_id = target and (c.is_public or public.is_club_member(c.id))
                 order by c.created_at desc limit n;
  else
    raise exception 'unknown mode %', mode;
  end if;
end $$;

create or replace function public.get_club(club uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select public.club_json(c) || jsonb_build_object(
    'invite_code', (select i.code from public.club_invites i where i.club_id = c.id and public.is_club_member(c.id)),
    'members', coalesce((select jsonb_agg(jsonb_build_object(
                  'user', jsonb_build_object('id', p.id, 'username', p.username, 'display_name', p.display_name, 'avatar_url', p.avatar_url),
                  'role', m.role, 'progress', m.progress, 'finished', m.finished, 'updated_at', m.updated_at)
                  order by m.finished desc, m.progress desc, m.joined_at)
                from public.club_members m join public.profiles p on p.id = m.user_id where m.club_id = c.id), '[]'::jsonb))
  from public.clubs c
  where c.id = club and auth.uid() is not null and (c.is_public or public.is_club_member(c.id));
$$;

create or replace function public.get_club_posts(club uuid, before timestamptz default null, lim int default 50)
returns setof jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', p.id, 'body', p.body, 'at_progress', p.at_progress, 'created_at', p.created_at,
           'author', jsonb_build_object('id', a.id, 'username', a.username, 'display_name', a.display_name, 'avatar_url', a.avatar_url))
  from public.club_posts p join public.profiles a on a.id = p.author_id
  where p.club_id = club and public.is_club_member(club) and p.created_at < coalesce(before, 'infinity')
  order by p.created_at desc
  limit least(greatest(lim, 1), 100);
$$;

revoke execute on function public.is_club_member(uuid), public.club_json(public.clubs),
  public.create_club(text, text, uuid, boolean), public.update_club(uuid, text, text, uuid, boolean),
  public.join_club(uuid, text), public.club_by_code(text), public.reset_club_invite(uuid),
  public.set_club_progress(uuid, int, boolean), public.post_club_message(uuid, text, int),
  public.list_clubs(text, uuid, int), public.get_club(uuid), public.get_club_posts(uuid, timestamptz, int)
  from public, anon;
grant execute on function public.is_club_member(uuid),
  public.create_club(text, text, uuid, boolean), public.update_club(uuid, text, text, uuid, boolean),
  public.join_club(uuid, text), public.club_by_code(text), public.reset_club_invite(uuid),
  public.set_club_progress(uuid, int, boolean), public.post_club_message(uuid, text, int),
  public.list_clubs(text, uuid, int), public.get_club(uuid), public.get_club_posts(uuid, timestamptz, int)
  to authenticated;
