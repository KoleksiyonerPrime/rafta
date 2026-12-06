-- =====================================================================
-- Çevrimiçi durumu: herkese açık ortak kanal yerine kalp atışı
--   - İstemci 45 saniyede bir presence_ping() çağırır; yanıt olarak yalnızca
--     görmeye izni olduğu çevrimiçi kişileri alır
--   - Görünürlük: karşılıklı takipleştiğin ya da aktif bir birebir/grup
--     sohbetini paylaştığın kişiler; engellemeler her iki yönde gizler
--   - "Çevrimiçi durumumu gizle" karşılıklıdır: gizleyen kimseyi görmez
-- =====================================================================
create table public.user_presence (
  user_id      uuid primary key references public.profiles (id) on delete cascade,
  last_seen_at timestamptz,
  hidden       boolean not null default false
);
create index user_presence_seen on public.user_presence (last_seen_at) where not hidden;
alter table public.user_presence enable row level security;
grant select on public.user_presence to authenticated;
create policy presence_select_own on public.user_presence for select to authenticated
  using (user_id = (select auth.uid()));

create or replace function public.presence_ping(active boolean default true)
returns uuid[] language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  hid boolean;
begin
  if me is null then return '{}'; end if;
  insert into public.user_presence as p (user_id, last_seen_at) values (me, case when active then now() end)
  on conflict (user_id) do update set last_seen_at = excluded.last_seen_at
  returning p.hidden into hid;
  if hid or not active then return '{}'; end if;
  return array(
    select x.uid from (
      select f.following_id as uid from public.follows f
      where f.follower_id = me and f.status = 'accepted'
        and exists (select 1 from public.follows g where g.follower_id = f.following_id and g.following_id = me and g.status = 'accepted')
      union
      select m2.user_id from public.conversation_members m1
      join public.conversations c on c.id = m1.conversation_id and c.kind in ('direct', 'group')
      join public.conversation_members m2 on m2.conversation_id = m1.conversation_id and m2.user_id <> me and m2.status = 'active'
      where m1.user_id = me and m1.status = 'active'
    ) x
    join public.user_presence p on p.user_id = x.uid
    where p.last_seen_at > now() - interval '90 seconds' and not p.hidden
      and not public.is_blocked(me, x.uid) and not public.is_blocked(x.uid, me));
end $$;

create or replace function public.set_presence_hidden(h boolean)
returns void language sql security definer set search_path = '' as $$
  insert into public.user_presence (user_id, hidden, last_seen_at)
  values (auth.uid(), h, case when h then null else now() end)
  on conflict (user_id) do update set hidden = excluded.hidden,
    last_seen_at = case when excluded.hidden then null else public.user_presence.last_seen_at end;
$$;

revoke execute on function public.presence_ping(boolean), public.set_presence_hidden(boolean) from public, anon;
grant execute on function public.presence_ping(boolean), public.set_presence_hidden(boolean) to authenticated;
