-- =====================================================================
-- Arama kuralları ve kayıtları
--   - Birebir arama yalnızca karşılıklı takipleşenler arasında
--   - Grup aramasında yalnızca arayanla karşılıklı takipleşenlerin telefonu çalar
--     (diğer üyeler sohbette "Katıl" görür)
--   - Aranan kişi reddedebilir ya da meşgul döner; arayan bunu anlık görür
--   - Arama bitince sohbete "Sesli arama · süre" ya da "Cevapsız arama" kaydı düşer
-- =====================================================================

create or replace function public.mutual_follow(a uuid, b uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.follows f where f.follower_id = a and f.following_id = b and f.status = 'accepted')
     and exists (select 1 from public.follows f where f.follower_id = b and f.following_id = a and f.status = 'accepted');
$$;

-- Neden arayamıyorum? ('ok' | 'not_member' | 'not_callable' | 'blocked' | 'not_mutual')
create or replace function public.call_permission(conv uuid)
returns text language plpgsql stable security definer set search_path = '' as $$
declare
  k public.conversation_kind;
  other uuid;
begin
  if auth.uid() is null or not public.is_active_member(conv) then return 'not_member'; end if;
  select kind into k from public.conversations where id = conv;
  if k is null or k not in ('direct', 'group') then return 'not_callable'; end if;
  if public.dm_blocked(conv) then return 'blocked'; end if;
  if k = 'direct' then
    select m.user_id into other from public.conversation_members m where m.conversation_id = conv and m.user_id <> auth.uid() limit 1;
    if other is null or not public.mutual_follow(auth.uid(), other) then return 'not_mutual'; end if;
  end if;
  return 'ok';
end $$;

create or replace function public.can_call(conv uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.call_permission(conv) = 'ok';
$$;

-- ---------------------------------------------------------------------
-- Yanıtlar: katıldı / reddetti / meşgul
-- ---------------------------------------------------------------------
alter table public.calls add column answered_at timestamptz;
alter table public.call_participants
  add column status text not null default 'joined' check (status in ('joined', 'declined', 'busy'));

-- Arayan, aranan kişinin yanıtını anlık görsün (RLS: yalnızca sohbet üyeleri)
alter publication supabase_realtime add table public.call_participants;

create or replace function public.join_call(c uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  conv uuid;
  starter uuid;
begin
  select conversation_id, started_by into conv, starter from public.calls where id = c and ended_at is null;
  if conv is null then raise exception 'call ended'; end if;
  if not public.can_call(conv) then raise exception 'cannot call'; end if;
  if public.call_live_count(c) >= 8
     and not exists (select 1 from public.call_participants where call_id = c and user_id = auth.uid()
                     and left_at is null and last_seen_at > now() - interval '45 seconds') then
    raise exception 'call is full';
  end if;
  insert into public.call_participants (call_id, user_id) values (c, auth.uid())
  on conflict (call_id, user_id) do update set status = 'joined', left_at = null, last_seen_at = now(), joined_at =
    case when public.call_participants.left_at is null and public.call_participants.status = 'joined'
         then public.call_participants.joined_at else now() end;
  if auth.uid() <> starter then
    update public.calls set answered_at = now() where id = c and answered_at is null;
  end if;
end $$;

-- Gelen aramayı reddet ya da (başka aramadaysan) meşgul dön
create or replace function public.decline_call(c uuid, busy boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
declare
  conv uuid;
  k public.conversation_kind;
begin
  select x.conversation_id, v.kind into conv, k
  from public.calls x join public.conversations v on v.id = x.conversation_id
  where x.id = c and x.ended_at is null;
  if conv is null or not public.is_active_member(conv) then return; end if;
  -- Aramadaysam reddetmek yerine çıkmalıyım
  if exists (select 1 from public.call_participants p where p.call_id = c and p.user_id = auth.uid()
             and p.status = 'joined' and p.left_at is null and p.last_seen_at > now() - interval '45 seconds') then
    return;
  end if;
  insert into public.call_participants (call_id, user_id, status, left_at)
  values (c, auth.uid(), case when busy then 'busy' else 'declined' end, now())
  on conflict (call_id, user_id) do update set status = excluded.status, left_at = now(), last_seen_at = now();
  -- Birebir arama: karşı taraf açmadıysa arama biter
  if k = 'direct' then
    update public.calls set ended_at = now() where id = c and ended_at is null and answered_at is null;
  end if;
end $$;

-- Gelen arama bende çalsın mı? (grup: yalnızca arayanla karşılıklı takipleşiyorsam)
create or replace function public.call_should_ring(c uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.calls x join public.conversations v on v.id = x.conversation_id
    where x.id = c and x.ended_at is null and x.started_by <> auth.uid()
      and public.can_call(x.conversation_id)
      and not public.is_blocked(auth.uid(), x.started_by) and not public.is_blocked(x.started_by, auth.uid())
      and (v.kind = 'direct' or public.mutual_follow(auth.uid(), x.started_by))
      and not exists (select 1 from public.call_participants p where p.call_id = c and p.user_id = auth.uid()));
$$;

-- ---------------------------------------------------------------------
-- Sohbette arama kaydı
-- ---------------------------------------------------------------------
alter table public.messages add column call_id uuid references public.calls (id) on delete set null;
alter table public.messages drop constraint messages_has_content;
alter table public.messages add constraint messages_has_content
  check (deleted_at is not null or body is not null or work_id is not null or post_id is not null or call_id is not null);
create unique index messages_one_per_call on public.messages (call_id) where call_id is not null;

-- Arama kaydını yalnızca sunucu yazar
revoke insert on public.messages from authenticated;
grant insert (conversation_id, sender_id, body, reply_to, work_id, post_id) on public.messages to authenticated;

create or replace function public.calls_after_end()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.ended_at is null and new.ended_at is not null then
    begin
      insert into public.messages (conversation_id, sender_id, call_id) values (new.conversation_id, new.started_by, new.id);
    exception when others then null;  -- kayıt yazılamasa da arama kapansın
    end;
  end if;
  return new;
end $$;
create trigger calls_after_end after update of ended_at on public.calls
  for each row execute function public.calls_after_end();

-- Sohbet listesinde son mesaj arama kaydıysa
create or replace function public.my_conversations()
returns setof jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', c.id,
    'kind', c.kind,
    'title', c.title,
    'created_at', c.created_at,
    'last_message_at', c.last_message_at,
    'my_status', m.status,
    'my_role', m.role,
    'muted', m.muted,
    'last_read_at', m.last_read_at,
    'work', (select jsonb_build_object('id', w.id, 'title', w.title, 'type', w.type, 'cover_url', w.cover_url, 'creators', w.creators, 'year', w.year)
             from public.works w where w.id = c.work_id),
    'member_count', (select count(*) from public.conversation_members x where x.conversation_id = c.id),
    'members', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'username', p.username, 'display_name', p.display_name,
                                                             'avatar_url', p.avatar_url, 'role', mm.role, 'status', mm.status,
                                                             'last_read_at', mm.last_read_at) order by mm.joined_at), '[]'::jsonb)
                from (select * from public.conversation_members x where x.conversation_id = c.id order by x.joined_at limit 50) mm
                join public.profiles p on p.id = mm.user_id),
    'last_message', (select jsonb_build_object('id', x.id, 'body', x.body, 'sender_id', x.sender_id, 'created_at', x.created_at,
                                               'deleted', x.deleted_at is not null,
                                               'work_title', (select w.title from public.works w where w.id = x.work_id),
                                               'has_post', x.post_id is not null,
                                               'call', case when x.call_id is null then null
                                                            else (select case when k.answered_at is null then 'missed' else 'answered' end
                                                                  from public.calls k where k.id = x.call_id) end)
                     from public.messages x where x.conversation_id = c.id order by x.created_at desc limit 1),
    'unread', (select count(*) from public.messages x
               where x.conversation_id = c.id and x.sender_id is distinct from auth.uid()
                 and x.deleted_at is null and x.created_at > coalesce(m.last_read_at, '-infinity'))
  )
  from public.conversation_members m
  join public.conversations c on c.id = m.conversation_id
  where m.user_id = auth.uid()
  order by coalesce(c.last_message_at, c.created_at) desc;
$$;

revoke execute on function
  public.mutual_follow(uuid, uuid), public.calls_after_end()
  from public, anon, authenticated;
revoke execute on function
  public.call_permission(uuid), public.decline_call(uuid, boolean), public.call_should_ring(uuid)
  from public, anon;
grant execute on function
  public.call_permission(uuid), public.decline_call(uuid, boolean), public.call_should_ring(uuid)
  to authenticated;
