-- =====================================================================
-- Birlikte okuma / izleme (birebir sohbet, grup sohbeti, kulüp)
--   * Başlatan eseri duraklara böler (sayfa aralığı, bölüm, dizi bölümü ya da dakika).
--   * Katılan herkes o anki durağı bitirince sonraki durak açılır. Geride kalan "dürtülebilir";
--     durak 3+ gündür açıksa başlatan ya da yönetici beklemeden sonraki durağı açabilir.
--   * Her durağın tartışması spoiler kilitlidir: o durağı bitirmeyen mesajları göremez.
--   * Canlı seans: "şimdi birlikte okuyalım" ortak sayaç.
--   * Tempo: duraklara bitiş tarihi, yaklaşınca hatırlatma.
--   * Rafta yazılarında bölüm okununca durak kendiliğinden işaretlenir.
-- Eski sürümler bu tablolara dokunmaz; yeni bildirim türleri eski sürümde düz metin görünür,
-- sohbetteki spoiler etiketi (messages.ra_stop) eski sürümde yok sayılır.
-- =====================================================================

alter type public.notification_kind add value if not exists 'readalong_started';
alter type public.notification_kind add value if not exists 'readalong_stop_open';
alter type public.notification_kind add value if not exists 'readalong_nudge';
alter type public.notification_kind add value if not exists 'readalong_live';
alter type public.notification_kind add value if not exists 'readalong_due';
alter type public.notification_kind add value if not exists 'readalong_finished';

create table if not exists public.readalongs (
  id              uuid primary key default gen_random_uuid(),
  creator_id      uuid not null references public.profiles (id) on delete cascade,
  conversation_id uuid references public.conversations (id) on delete cascade,
  club_id         uuid references public.clubs (id) on delete cascade,
  work_id         uuid not null references public.works (id) on delete cascade,
  unit            text not null check (unit in ('page', 'chapter', 'episode', 'minute')),
  current_stop    int not null default 1 check (current_stop between 1 and 200),
  stop_opened_at  timestamptz not null default now(),
  status          text not null default 'active' check (status in ('active', 'finished', 'cancelled')),
  live_started_at timestamptz,
  live_by         uuid references public.profiles (id) on delete set null,
  live_minutes    int check (live_minutes between 5 and 240),
  created_at      timestamptz not null default now(),
  finished_at     timestamptz,
  check ((conversation_id is null) <> (club_id is null))
);
create unique index if not exists readalongs_one_active_conv on public.readalongs (conversation_id) where status = 'active' and conversation_id is not null;
create unique index if not exists readalongs_one_active_club on public.readalongs (club_id) where status = 'active' and club_id is not null;
create index if not exists readalongs_conv on public.readalongs (conversation_id, created_at desc) where conversation_id is not null;
create index if not exists readalongs_club on public.readalongs (club_id, created_at desc) where club_id is not null;
create index if not exists readalongs_work_active on public.readalongs (work_id) where status = 'active';
create index if not exists readalongs_creator on public.readalongs (creator_id, created_at desc);
create index if not exists readalongs_live_by on public.readalongs (live_by) where live_by is not null;

create table if not exists public.readalong_stops (
  readalong_id uuid not null references public.readalongs (id) on delete cascade,
  idx          int not null check (idx between 1 and 200),
  label        text not null check (char_length(btrim(label)) between 1 and 80),
  end_at       int not null check (end_at between 0 and 100000),
  due_on       date,
  opened_at    timestamptz,
  primary key (readalong_id, idx)
);

create table if not exists public.readalong_members (
  readalong_id      uuid not null references public.readalongs (id) on delete cascade,
  user_id           uuid not null references public.profiles (id) on delete cascade,
  status            text not null check (status in ('invited', 'joined', 'left')),
  done_upto         int not null default 0 check (done_upto between 0 and 200),
  last_nudged_at    timestamptz,
  due_reminded_stop int not null default 0,
  live_joined_at    timestamptz,
  joined_at         timestamptz,
  updated_at        timestamptz not null default now(),
  primary key (readalong_id, user_id)
);
create index if not exists readalong_members_user on public.readalong_members (user_id, status);

create table if not exists public.readalong_posts (
  id           uuid primary key default gen_random_uuid(),
  readalong_id uuid not null references public.readalongs (id) on delete cascade,
  stop         int not null check (stop between 0 and 200),  -- 0: genel (spoiler yok)
  author_id    uuid not null references public.profiles (id) on delete cascade,
  body         text not null check (char_length(btrim(body)) between 1 and 2000),
  created_at   timestamptz not null default now()
);
create index if not exists readalong_posts_ra on public.readalong_posts (readalong_id, stop, created_at);
create index if not exists readalong_posts_author on public.readalong_posts (author_id, created_at desc);
create trigger readalong_posts_rate_limit before insert on public.readalong_posts
  for each row execute function public.rate_limit('author_id', '20', '1 minute');
create trigger readalong_posts_server_timestamps before insert or update on public.readalong_posts
  for each row execute function public.force_server_timestamps();

alter table public.notifications add column if not exists readalong_id uuid references public.readalongs (id) on delete cascade;
create index if not exists notifications_readalong on public.notifications (readalong_id) where readalong_id is not null;

-- Sohbet mesajına "Durak N spoiler'ı" etiketi (o durağı bitirmeyen bulanık görür)
alter table public.messages add column if not exists ra_stop int check (ra_stop between 1 and 200);
grant insert (ra_stop) on public.messages to authenticated;

alter table public.readalongs enable row level security;
alter table public.readalong_stops enable row level security;
alter table public.readalong_members enable row level security;
alter table public.readalong_posts enable row level security;

-- ---------------------------------------------------------------------
-- Erişim: sohbetin aktif üyesi ya da kulübün üyesi
-- ---------------------------------------------------------------------
create or replace function public.readalong_context_ok(p_conv uuid, p_club uuid, uid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select case
    when p_conv is not null then exists (
      select 1 from public.conversation_members m join public.conversations c on c.id = m.conversation_id
      where m.conversation_id = p_conv and m.user_id = uid and m.status = 'active' and c.kind in ('direct', 'group'))
    when p_club is not null then exists (select 1 from public.club_members m where m.club_id = p_club and m.user_id = uid)
    else false end
$$;
revoke all on function public.readalong_context_ok(uuid, uuid, uuid) from public, anon, authenticated;

create or replace function public.readalong_visible(ra uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.readalongs r where r.id = ra
                 and public.readalong_context_ok(r.conversation_id, r.club_id, (select auth.uid())))
$$;
revoke all on function public.readalong_visible(uuid) from public, anon;
grant execute on function public.readalong_visible(uuid) to authenticated;

-- Bildirimdeki başlık/yönlendirme için okuma izni (yazma yalnızca fonksiyonlarla)
create policy readalongs_select on public.readalongs for select to authenticated using (public.readalong_visible(id));
grant select on public.readalongs to authenticated;
create policy readalong_stops_select on public.readalong_stops for select to authenticated using (public.readalong_visible(readalong_id));
create policy readalong_members_select on public.readalong_members for select to authenticated using (public.readalong_visible(readalong_id));
grant select on public.readalong_stops, public.readalong_members to authenticated;

-- Tartışma: yalnızca bitirdiği durağa kadar (biten okumada hepsi)
create or replace function public.readalong_post_visible(ra uuid, p_stop int)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.readalong_visible(ra) and (p_stop = 0
    or exists (select 1 from public.readalongs r where r.id = ra and r.status <> 'active')
    or exists (select 1 from public.readalong_members m where m.readalong_id = ra and m.user_id = (select auth.uid()) and m.done_upto >= p_stop))
$$;
revoke all on function public.readalong_post_visible(uuid, int) from public, anon;
grant execute on function public.readalong_post_visible(uuid, int) to authenticated;
create policy readalong_posts_select on public.readalong_posts for select to authenticated using (public.readalong_post_visible(readalong_id, stop));
grant select on public.readalong_posts to authenticated;

-- Yönetebilir mi: başlatan, grup sahibi/yöneticisi ya da kulüp sahibi
create or replace function public.readalong_can_manage(r public.readalongs, uid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select r.creator_id = uid
    or (r.conversation_id is not null and exists (
          select 1 from public.conversation_members m where m.conversation_id = r.conversation_id and m.user_id = uid
          and m.status = 'active' and m.role in ('owner', 'admin')))
    or (r.club_id is not null and exists (
          select 1 from public.club_members m where m.club_id = r.club_id and m.user_id = uid and m.role = 'owner'))
$$;
revoke all on function public.readalong_can_manage(public.readalongs, uuid) from public, anon, authenticated;

-- Bildirim: katılan (ya da davetli) üyelere, engellenenler hariç
create or replace function public.readalong_notify(ra uuid, actor uuid, k public.notification_kind, only_joined boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.notifications (user_id, actor_id, kind, readalong_id)
  select m.user_id, actor, k, ra from public.readalong_members m
  where m.readalong_id = ra and m.user_id <> actor
    and (m.status = 'joined' or (not only_joined and m.status = 'invited'))
    and not public.is_blocked(actor, m.user_id)
  limit 500;
end $$;
revoke all on function public.readalong_notify(uuid, uuid, public.notification_kind, boolean) from public, anon, authenticated;

-- Herkes bitirdiyse sonraki durağı aç (ya da bitir)
create or replace function public.readalong_try_advance(ra uuid, actor uuid, forced boolean default false)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  r public.readalongs;
  last_idx int;
begin
  select * into r from public.readalongs where id = ra for update;
  if r.id is null or r.status <> 'active' then return false; end if;
  if not forced and exists (select 1 from public.readalong_members m
                            where m.readalong_id = ra and m.status = 'joined' and m.done_upto < r.current_stop) then
    return false;
  end if;
  select max(idx) into last_idx from public.readalong_stops where readalong_id = ra;
  if r.current_stop >= coalesce(last_idx, 1) then
    update public.readalongs set status = 'finished', finished_at = now(), live_started_at = null where id = ra;
    perform public.readalong_notify(ra, actor, 'readalong_finished', true);
  else
    update public.readalongs set current_stop = current_stop + 1, stop_opened_at = now() where id = ra;
    update public.readalong_stops set opened_at = now() where readalong_id = ra and idx = r.current_stop + 1;
    perform public.readalong_notify(ra, actor, 'readalong_stop_open', true);
  end if;
  return true;
end $$;
revoke all on function public.readalong_try_advance(uuid, uuid, boolean) from public, anon, authenticated;

-- Durak listesini doğrula ve yaz (from_idx ve sonrasını değiştirir)
create or replace function public.readalong_write_stops(ra uuid, p_stops jsonb, from_idx int)
returns int language plpgsql security definer set search_path = '' as $$
declare
  s jsonb;
  n int := from_idx - 1;
  prev_end int := -1;
begin
  if jsonb_typeof(p_stops) <> 'array' then raise exception 'invalid stops'; end if;
  select coalesce(max(end_at), -1) into prev_end from public.readalong_stops where readalong_id = ra and idx < from_idx;
  delete from public.readalong_stops where readalong_id = ra and idx >= from_idx;
  for s in select * from jsonb_array_elements(p_stops) loop
    n := n + 1;
    if n > 200 then raise exception 'too many stops'; end if;
    if (s ->> 'end_at')::int < prev_end then raise exception 'stops out of order'; end if;
    prev_end := (s ->> 'end_at')::int;
    insert into public.readalong_stops (readalong_id, idx, label, end_at, due_on)
    values (ra, n, btrim(s ->> 'label'), (s ->> 'end_at')::int, nullif(s ->> 'due_on', '')::date);
  end loop;
  if n < from_idx then raise exception 'no stops'; end if;
  return n;
end $$;
revoke all on function public.readalong_write_stops(uuid, jsonb, int) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Başlat
-- ---------------------------------------------------------------------
create or replace function public.create_readalong(p_conv uuid, p_club uuid, p_work uuid, p_unit text, p_stops jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  rid uuid;
begin
  if uid is null then raise exception 'not authenticated'; end if;
  if (p_conv is null) = (p_club is null) then raise exception 'invalid context'; end if;
  if not public.readalong_context_ok(p_conv, p_club, uid) then raise exception 'not a member'; end if;
  if p_conv is not null and public.dm_blocked(p_conv) then raise exception 'blocked'; end if;
  if not exists (select 1 from public.works where id = p_work) then raise exception 'work not found'; end if;
  if (select count(*) from public.readalongs where creator_id = uid and created_at > now() - interval '1 day') >= 20 then
    raise exception 'rate limit exceeded';
  end if;
  if exists (select 1 from public.readalongs where status = 'active'
             and (conversation_id = p_conv or club_id = p_club)) then
    raise exception 'already active';
  end if;
  insert into public.readalongs (creator_id, conversation_id, club_id, work_id, unit)
  values (uid, p_conv, p_club, p_work, p_unit) returning id into rid;
  perform public.readalong_write_stops(rid, p_stops, 1);
  update public.readalong_stops set opened_at = now() where readalong_id = rid and idx = 1;
  insert into public.readalong_members (readalong_id, user_id, status, joined_at) values (rid, uid, 'joined', now());
  -- Sohbetin/kulübün diğer üyeleri davetli olur
  insert into public.readalong_members (readalong_id, user_id, status)
  select rid, x.user_id, 'invited' from (
    select m.user_id from public.conversation_members m where p_conv is not null and m.conversation_id = p_conv and m.status = 'active'
    union
    select m.user_id from public.club_members m where p_club is not null and m.club_id = p_club
  ) x where x.user_id <> uid and not public.is_blocked(uid, x.user_id)
  limit 500
  on conflict do nothing;
  perform public.readalong_notify(rid, uid, 'readalong_started', false);
  return rid;
end $$;

-- ---------------------------------------------------------------------
-- Katıl / ayrıl / bitirdim
-- ---------------------------------------------------------------------
create or replace function public.readalong_join(ra uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  r public.readalongs;
begin
  select * into r from public.readalongs where id = ra;
  if r.id is null or r.status <> 'active' then raise exception 'readalong closed'; end if;
  if not public.readalong_context_ok(r.conversation_id, r.club_id, uid) then raise exception 'not a member'; end if;
  insert into public.readalong_members (readalong_id, user_id, status, joined_at) values (ra, uid, 'joined', now())
  on conflict (readalong_id, user_id) do update set status = 'joined', joined_at = coalesce(public.readalong_members.joined_at, now()), updated_at = now();
end $$;

create or replace function public.readalong_leave(ra uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid());
begin
  update public.readalong_members set status = 'left', live_joined_at = null, updated_at = now()
  where readalong_id = ra and user_id = uid;
  -- Bekleyen tek kişi oysa grup devam eder
  perform public.readalong_try_advance(ra, uid);
end $$;

-- Kendi ilerleme kaydını getirir; kitap/dizi kütüphanede varsa sayfayı/bölümü de ilerletir
create or replace function public.readalong_mark(ra uuid, p_upto int)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  r public.readalongs;
  st public.readalong_stops;
  advanced boolean;
begin
  select * into r from public.readalongs where id = ra;
  if r.id is null or r.status <> 'active' then raise exception 'readalong closed'; end if;
  if not exists (select 1 from public.readalong_members where readalong_id = ra and user_id = uid and status = 'joined') then
    raise exception 'not joined';
  end if;
  if p_upto < 0 or p_upto > r.current_stop then raise exception 'stop not open'; end if;
  update public.readalong_members set done_upto = p_upto, updated_at = now() where readalong_id = ra and user_id = uid;
  if p_upto > 0 and r.unit in ('page', 'episode') then
    select * into st from public.readalong_stops where readalong_id = ra and idx = p_upto;
    update public.library_entries e
    set progress = greatest(coalesce(e.progress, 0), st.end_at),
        status = case when e.status = 'planned' then 'in_progress'::public.entry_status else e.status end
    where e.user_id = uid and e.work_id = r.work_id and e.status in ('planned', 'in_progress') and coalesce(e.progress, 0) < st.end_at;
  end if;
  advanced := public.readalong_try_advance(ra, uid);
  return jsonb_build_object('advanced', advanced);
end $$;

-- Durak 3+ gündür açıksa başlatan/yönetici beklemeden açar (kendisi bitirmiş olmalı)
create or replace function public.readalong_force_advance(ra uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  r public.readalongs;
begin
  select * into r from public.readalongs where id = ra;
  if r.id is null or r.status <> 'active' then raise exception 'readalong closed'; end if;
  if not public.readalong_can_manage(r, uid) or not public.readalong_context_ok(r.conversation_id, r.club_id, uid) then
    raise exception 'not allowed';
  end if;
  if r.stop_opened_at > now() - interval '3 days' then raise exception 'too early'; end if;
  if not exists (select 1 from public.readalong_members where readalong_id = ra and user_id = uid and status = 'joined' and done_upto >= r.current_stop) then
    raise exception 'finish first';
  end if;
  perform public.readalong_try_advance(ra, uid, true);
end $$;

-- Geride kalanı dürt (kişi başı 12 saatte bir)
create or replace function public.readalong_nudge(ra uuid, target uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  r public.readalongs;
  m public.readalong_members;
begin
  select * into r from public.readalongs where id = ra;
  if r.id is null or r.status <> 'active' then raise exception 'readalong closed'; end if;
  if not exists (select 1 from public.readalong_members where readalong_id = ra and user_id = uid and status = 'joined') then
    raise exception 'not joined';
  end if;
  select * into m from public.readalong_members where readalong_id = ra and user_id = target for update;
  if m.user_id is null or m.status <> 'joined' or m.done_upto >= r.current_stop or target = uid then raise exception 'nothing to nudge'; end if;
  if m.last_nudged_at > now() - interval '12 hours' then raise exception 'nudged recently'; end if;
  if public.is_blocked(uid, target) then raise exception 'blocked'; end if;
  update public.readalong_members set last_nudged_at = now() where readalong_id = ra and user_id = target;
  insert into public.notifications (user_id, actor_id, kind, readalong_id) values (target, uid, 'readalong_nudge', ra);
end $$;

-- Durakları düzenle (açık durak ve sonrası; geçmiş duraklar korunur)
create or replace function public.readalong_set_stops(ra uuid, p_stops jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  r public.readalongs;
  opened timestamptz;
begin
  select * into r from public.readalongs where id = ra for update;
  if r.id is null or r.status <> 'active' then raise exception 'readalong closed'; end if;
  if not public.readalong_can_manage(r, uid) then raise exception 'not allowed'; end if;
  select opened_at into opened from public.readalong_stops where readalong_id = ra and idx = r.current_stop;
  perform public.readalong_write_stops(ra, p_stops, r.current_stop);
  update public.readalong_stops set opened_at = coalesce(opened, r.stop_opened_at) where readalong_id = ra and idx = r.current_stop;
  update public.readalong_members set due_reminded_stop = least(due_reminded_stop, r.current_stop - 1) where readalong_id = ra;
end $$;

create or replace function public.readalong_cancel(ra uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  r public.readalongs;
begin
  select * into r from public.readalongs where id = ra;
  if r.id is null or r.status <> 'active' then return; end if;
  if not public.readalong_can_manage(r, uid) then raise exception 'not allowed'; end if;
  update public.readalongs set status = 'cancelled', finished_at = now(), live_started_at = null where id = ra;
end $$;

-- ---------------------------------------------------------------------
-- Canlı seans
-- ---------------------------------------------------------------------
create or replace function public.readalong_live_start(ra uuid, p_minutes int)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  r public.readalongs;
begin
  select * into r from public.readalongs where id = ra for update;
  if r.id is null or r.status <> 'active' then raise exception 'readalong closed'; end if;
  if not exists (select 1 from public.readalong_members where readalong_id = ra and user_id = uid and status = 'joined') then
    raise exception 'not joined';
  end if;
  if r.live_started_at is not null and r.live_started_at + make_interval(mins => r.live_minutes) > now() then
    raise exception 'live already';
  end if;
  update public.readalongs set live_started_at = now(), live_by = uid, live_minutes = greatest(5, least(coalesce(p_minutes, 30), 240)) where id = ra;
  update public.readalong_members set live_joined_at = case when user_id = uid then now() else null end where readalong_id = ra;
  perform public.readalong_notify(ra, uid, 'readalong_live', true);
end $$;

create or replace function public.readalong_live_join(ra uuid, p_join boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid());
begin
  update public.readalong_members set live_joined_at = case when p_join then now() else null end
  where readalong_id = ra and user_id = uid and status = 'joined'
    and exists (select 1 from public.readalongs r where r.id = ra and r.live_started_at is not null);
end $$;

create or replace function public.readalong_live_end(ra uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  r public.readalongs;
begin
  select * into r from public.readalongs where id = ra;
  if r.id is null then return; end if;
  if r.live_by is distinct from uid and not public.readalong_can_manage(r, uid) then raise exception 'not allowed'; end if;
  update public.readalongs set live_started_at = null where id = ra;
  update public.readalong_members set live_joined_at = null where readalong_id = ra;
end $$;

-- ---------------------------------------------------------------------
-- Durak tartışması (spoiler kilitli)
-- ---------------------------------------------------------------------
create or replace function public.readalong_post(ra uuid, p_stop int, p_body text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  m public.readalong_members;
  pid uuid;
begin
  if not public.readalong_visible(ra) then raise exception 'not a member'; end if;
  select * into m from public.readalong_members where readalong_id = ra and user_id = uid;
  if p_stop > 0 and (m.user_id is null or m.done_upto < p_stop) then raise exception 'finish stop first'; end if;
  insert into public.readalong_posts (readalong_id, stop, author_id, body) values (ra, greatest(p_stop, 0), uid, btrim(p_body)) returning id into pid;
  return pid;
end $$;

create or replace function public.readalong_delete_post(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  p public.readalong_posts;
  r public.readalongs;
begin
  select * into p from public.readalong_posts where id = p_id;
  if p.id is null then return; end if;
  select * into r from public.readalongs where id = p.readalong_id;
  if p.author_id <> uid and not public.readalong_can_manage(r, uid) then raise exception 'not allowed'; end if;
  delete from public.readalong_posts where id = p_id;
end $$;

-- ---------------------------------------------------------------------
-- Okuma
-- ---------------------------------------------------------------------
create or replace function public.readalong_json(r public.readalongs, uid uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', r.id, 'creator_id', r.creator_id, 'conversation_id', r.conversation_id, 'club_id', r.club_id,
    'unit', r.unit, 'current_stop', r.current_stop, 'stop_opened_at', r.stop_opened_at, 'status', r.status,
    'created_at', r.created_at, 'finished_at', r.finished_at,
    'live', case when r.live_started_at is not null and r.live_started_at + make_interval(mins => r.live_minutes) > now()
                 then jsonb_build_object('started_at', r.live_started_at, 'by', r.live_by, 'minutes', r.live_minutes) end,
    'can_manage', public.readalong_can_manage(r, uid),
    'work', (select jsonb_build_object('id', w.id, 'type', w.type, 'title', w.title, 'creators', w.creators, 'cover_url', w.cover_url,
                                       'page_count', w.page_count, 'episode_count', w.episode_count,
                                       'writing_id', (select x.id from public.writings x where x.work_id = w.id limit 1))
             from public.works w where w.id = r.work_id),
    'stops', coalesce((select jsonb_agg(jsonb_build_object('idx', s.idx, 'label', s.label, 'end_at', s.end_at, 'due_on', s.due_on, 'opened_at', s.opened_at) order by s.idx)
                       from public.readalong_stops s where s.readalong_id = r.id), '[]'::jsonb),
    'members', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'username', p.username, 'display_name', p.display_name, 'avatar_url', p.avatar_url,
                                       'status', m.status, 'done_upto', m.done_upto, 'live', m.live_joined_at is not null,
                                       'nudged_at', m.last_nudged_at, 'updated_at', m.updated_at)
                                       order by (m.status = 'joined') desc, m.done_upto desc, m.joined_at nulls last)
                         from public.readalong_members m join public.profiles p on p.id = m.user_id
                         where m.readalong_id = r.id and m.status <> 'left'
                           and not public.is_blocked(uid, m.user_id)), '[]'::jsonb)
  )
$$;
revoke all on function public.readalong_json(public.readalongs, uuid) from public, anon, authenticated;

-- Bağlamın etkin birlikte okuması (yoksa son 14 günde biteni)
create or replace function public.readalong_for(p_conv uuid, p_club uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  r public.readalongs;
begin
  if not public.readalong_context_ok(p_conv, p_club, uid) then return null; end if;
  select * into r from public.readalongs x
  where (x.conversation_id = p_conv or x.club_id = p_club)
    and (x.status = 'active' or (x.status = 'finished' and x.finished_at > now() - interval '14 days'))
  order by (x.status = 'active') desc, x.created_at desc limit 1;
  if r.id is null then return null; end if;
  return public.readalong_json(r, uid);
end $$;

create or replace function public.readalong_get(ra uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  r public.readalongs;
begin
  select * into r from public.readalongs where id = ra;
  if r.id is null or not public.readalong_context_ok(r.conversation_id, r.club_id, uid) then return null; end if;
  return public.readalong_json(r, uid);
end $$;

-- Görebildiği tartışma + kilitli durakların mesaj sayısı
create or replace function public.readalong_posts_for(ra uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  mine int;
  r public.readalongs;
begin
  select * into r from public.readalongs where id = ra;
  if r.id is null or not public.readalong_context_ok(r.conversation_id, r.club_id, uid) then return null; end if;
  -- Bitmiş okumada her şey açık
  select case when r.status <> 'active' then 200 else coalesce((select done_upto from public.readalong_members where readalong_id = ra and user_id = uid), 0) end into mine;
  return jsonb_build_object(
    'posts', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'stop', p.stop, 'body', p.body, 'created_at', p.created_at,
                         'author', jsonb_build_object('id', a.id, 'username', a.username, 'display_name', a.display_name, 'avatar_url', a.avatar_url))
                         order by p.created_at)
                       from (select * from public.readalong_posts x where x.readalong_id = ra and x.stop <= mine
                             order by x.created_at desc limit 500) p
                       join public.profiles a on a.id = p.author_id
                       where not public.is_blocked(uid, p.author_id)), '[]'::jsonb),
    'locked', coalesce((select jsonb_object_agg(stop, n) from (
                         select x.stop, count(*) n from public.readalong_posts x where x.readalong_id = ra and x.stop > mine group by x.stop) q), '{}'::jsonb)
  );
end $$;

-- Girişte: açık durağın bitiş tarihi bugün/yarın ve bitirmediysem bir kez hatırlat
create or replace function public.readalong_due_check()
returns int language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  x record;
  n int := 0;
begin
  for x in select r.id, r.creator_id, r.current_stop from public.readalong_members m
           join public.readalongs r on r.id = m.readalong_id
           join public.readalong_stops s on s.readalong_id = r.id and s.idx = r.current_stop
           where m.user_id = uid and m.status = 'joined' and r.status = 'active'
             and m.done_upto < r.current_stop and m.due_reminded_stop < r.current_stop
             and s.due_on is not null and s.due_on <= current_date + 1
  loop
    update public.readalong_members set due_reminded_stop = x.current_stop where readalong_id = x.id and user_id = uid;
    insert into public.notifications (user_id, actor_id, kind, readalong_id) values (uid, x.creator_id, 'readalong_due', x.id);
    n := n + 1;
  end loop;
  return n;
end $$;

-- ---------------------------------------------------------------------
-- Rafta yazısı: bölüm okununca birlikte okuma durağı kendiliğinden işaretlenir
-- ---------------------------------------------------------------------
create or replace function public.readalong_writing_progress()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  wk uuid;
  n int;
  x record;
  upto int;
begin
  if new.chapter_id is null then return new; end if;
  select work_id into wk from public.writings where id = new.writing_id;
  if wk is null then return new; end if;
  select count(*) into n from public.writing_chapters o, public.writing_chapters c
  where c.id = new.chapter_id and o.writing_id = new.writing_id and o.published_at is not null
    and (o.position, o.created_at) <= (c.position, c.created_at);
  for x in select r.id, r.current_stop, m.done_upto from public.readalongs r
           join public.readalong_members m on m.readalong_id = r.id and m.user_id = new.user_id and m.status = 'joined'
           where r.work_id = wk and r.status = 'active' and r.unit = 'chapter'
  loop
    select coalesce(max(s.idx), 0) into upto from public.readalong_stops s
    where s.readalong_id = x.id and s.end_at <= n and s.idx <= x.current_stop;
    if upto > x.done_upto then
      update public.readalong_members set done_upto = upto, updated_at = now() where readalong_id = x.id and user_id = new.user_id;
      perform public.readalong_try_advance(x.id, new.user_id);
    end if;
  end loop;
  return new;
end $$;
revoke all on function public.readalong_writing_progress() from public, anon, authenticated;
drop trigger if exists writing_progress_readalong on public.writing_progress;
create trigger writing_progress_readalong after insert or update of chapter_id on public.writing_progress
  for each row execute function public.readalong_writing_progress();

-- ---------------------------------------------------------------------
revoke all on function
  public.create_readalong(uuid, uuid, uuid, text, jsonb), public.readalong_join(uuid), public.readalong_leave(uuid),
  public.readalong_mark(uuid, int), public.readalong_force_advance(uuid), public.readalong_nudge(uuid, uuid),
  public.readalong_set_stops(uuid, jsonb), public.readalong_cancel(uuid), public.readalong_live_start(uuid, int),
  public.readalong_live_join(uuid, boolean), public.readalong_live_end(uuid), public.readalong_post(uuid, int, text),
  public.readalong_delete_post(uuid), public.readalong_for(uuid, uuid), public.readalong_get(uuid),
  public.readalong_posts_for(uuid), public.readalong_due_check()
  from public, anon;
grant execute on function
  public.create_readalong(uuid, uuid, uuid, text, jsonb), public.readalong_join(uuid), public.readalong_leave(uuid),
  public.readalong_mark(uuid, int), public.readalong_force_advance(uuid), public.readalong_nudge(uuid, uuid),
  public.readalong_set_stops(uuid, jsonb), public.readalong_cancel(uuid), public.readalong_live_start(uuid, int),
  public.readalong_live_join(uuid, boolean), public.readalong_live_end(uuid), public.readalong_post(uuid, int, text),
  public.readalong_delete_post(uuid), public.readalong_for(uuid, uuid), public.readalong_get(uuid),
  public.readalong_posts_for(uuid), public.readalong_due_check()
  to authenticated;
