-- =====================================================================
-- Sesli arama: birebir ve grup sohbetlerinde (en fazla 8 kişi, P2P WebRTC)
--   - Arama kaydı (calls) + katılımcılar; katılımcılar 15 sn'de bir "buradayım" der,
--     45 sn ses gelmeyen ayrılmış sayılır, kimse kalmayınca arama biter
--   - Sinyalleşme (SDP/ICE) ve "birlikte dinle" Supabase Realtime'ın özel kanalından
--     ("call:<id>") geçer; kanala yalnızca o sohbetin aktif üyeleri girebilir
--   - Engel varsa birebir arama başlatılamaz
-- =====================================================================

create table public.calls (
  id              uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  started_by      uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  created_at      timestamptz not null default now(),
  ended_at        timestamptz
);
create unique index calls_one_open on public.calls (conversation_id) where ended_at is null;
create index calls_started_by_created on public.calls (started_by, created_at desc);

create table public.call_participants (
  call_id      uuid not null references public.calls (id) on delete cascade,
  user_id      uuid not null references public.profiles (id) on delete cascade,
  joined_at    timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  left_at      timestamptz,
  primary key (call_id, user_id)
);

alter table public.calls enable row level security;
alter table public.call_participants enable row level security;
create policy calls_select on public.calls for select to authenticated using (public.is_member(conversation_id));
create policy call_participants_select on public.call_participants for select to authenticated
  using (exists (select 1 from public.calls c where c.id = call_id and public.is_member(c.conversation_id)));
revoke all on public.calls, public.call_participants from anon, authenticated;
grant select on public.calls, public.call_participants to authenticated;

alter publication supabase_realtime add table public.calls;

create trigger calls_rate_limit before insert on public.calls
  for each row execute function public.rate_limit('started_by', '30', '1 hour');

-- Aramada şu an kimler var (son 45 sn içinde ses verenler)
create or replace function public.call_live_count(c uuid)
returns int language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.call_participants p
  where p.call_id = c and p.left_at is null and p.last_seen_at > now() - interval '45 seconds';
$$;

-- Kimse kalmamış açık aramaları kapat
create or replace function public.close_stale_calls(conv uuid)
returns void language sql security definer set search_path = '' as $$
  update public.calls c set ended_at = now()
  where c.conversation_id = conv and c.ended_at is null and public.call_live_count(c.id) = 0
    and c.created_at < now() - interval '45 seconds';
$$;

create or replace function public.can_call(conv uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_active_member(conv)
     and exists (select 1 from public.conversations c where c.id = conv and c.kind in ('direct', 'group'))
     and not public.dm_blocked(conv);
$$;

-- Arama başlat (sohbette açık arama varsa ona katılır). Arama kimliğini döndürür.
create or replace function public.start_call(conv uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  c uuid;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if not public.can_call(conv) then raise exception 'cannot call'; end if;
  perform public.close_stale_calls(conv);
  select id into c from public.calls where conversation_id = conv and ended_at is null;
  if c is null then
    insert into public.calls (conversation_id, started_by) values (conv, auth.uid()) returning id into c;
  end if;
  perform public.join_call(c);
  return c;
end $$;

create or replace function public.join_call(c uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  conv uuid;
begin
  select conversation_id into conv from public.calls where id = c and ended_at is null;
  if conv is null then raise exception 'call ended'; end if;
  if not public.can_call(conv) then raise exception 'cannot call'; end if;
  if public.call_live_count(c) >= 8
     and not exists (select 1 from public.call_participants where call_id = c and user_id = auth.uid()
                     and left_at is null and last_seen_at > now() - interval '45 seconds') then
    raise exception 'call is full';
  end if;
  insert into public.call_participants (call_id, user_id) values (c, auth.uid())
  on conflict (call_id, user_id) do update set left_at = null, last_seen_at = now(), joined_at =
    case when public.call_participants.left_at is null then public.call_participants.joined_at else now() end;
end $$;

-- 15 sn'de bir çağrılır; aramadaki kişileri döndürür (arama bittiyse boş)
create or replace function public.call_heartbeat(c uuid)
returns uuid[] language plpgsql security definer set search_path = '' as $$
begin
  update public.call_participants set last_seen_at = now()
  where call_id = c and user_id = auth.uid() and left_at is null
    and exists (select 1 from public.calls x where x.id = c and x.ended_at is null);
  if not found then return '{}'; end if;
  return array(select p.user_id from public.call_participants p
               where p.call_id = c and p.left_at is null and p.last_seen_at > now() - interval '45 seconds'
               order by p.joined_at);
end $$;

create or replace function public.leave_call(c uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.call_participants set left_at = now() where call_id = c and user_id = auth.uid() and left_at is null;
  update public.calls set ended_at = now() where id = c and ended_at is null and public.call_live_count(c) = 0;
end $$;

-- Üyesi olduğum sohbetlerdeki süren aramalar (uygulama açılınca "katıl" göstermek için)
create or replace function public.my_active_calls()
returns setof jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', c.id, 'conversation_id', c.conversation_id, 'started_by', c.started_by,
                            'created_at', c.created_at,
                            'participants', array(select p.user_id from public.call_participants p
                                                  where p.call_id = c.id and p.left_at is null
                                                    and p.last_seen_at > now() - interval '45 seconds'))
  from public.calls c
  join public.conversation_members m on m.conversation_id = c.conversation_id and m.user_id = auth.uid() and m.status = 'active'
  where c.ended_at is null and public.call_live_count(c.id) > 0;
$$;

-- ---------------------------------------------------------------------
-- Realtime yetkisi: "call:<arama-id>" özel kanalı
-- (yalnızca özel kanallar için geçerlidir; mevcut açık kanallar etkilenmez)
-- ---------------------------------------------------------------------
create or replace function public.can_use_call_topic(topic text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare
  c uuid;
  conv uuid;
begin
  if topic is null or topic !~ '^call:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return false; end if;
  c := substring(topic from 6)::uuid;
  select conversation_id into conv from public.calls where id = c and ended_at is null;
  return conv is not null and public.can_call(conv);
end $$;

create policy rafta_call_channel_read on realtime.messages for select to authenticated
  using (public.can_use_call_topic(realtime.topic()));
create policy rafta_call_channel_write on realtime.messages for insert to authenticated
  with check (public.can_use_call_topic(realtime.topic()));

revoke execute on function
  public.call_live_count(uuid), public.close_stale_calls(uuid), public.can_call(uuid), public.start_call(uuid),
  public.join_call(uuid), public.call_heartbeat(uuid), public.leave_call(uuid), public.my_active_calls(),
  public.can_use_call_topic(text)
  from public, anon, authenticated;
grant execute on function
  public.can_call(uuid), public.start_call(uuid), public.join_call(uuid), public.call_heartbeat(uuid),
  public.leave_call(uuid), public.my_active_calls(), public.can_use_call_topic(text)
  to authenticated;
