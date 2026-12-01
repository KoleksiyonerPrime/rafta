-- =====================================================================
-- Adım 6: Sohbet - birebir, grup, eser tartışma odaları, mesaj istekleri,
-- yanıt, tepki, eser/paylaşım gönderme, düzenleme ve geri alma
-- =====================================================================

create type public.conversation_kind as enum ('direct', 'group', 'room');
create type public.member_status     as enum ('active', 'request');   -- 'request': mesaj isteği / grup daveti bekliyor
create type public.member_role       as enum ('owner', 'admin', 'member');

alter table public.conversations
  add column kind    public.conversation_kind not null default 'direct',
  add column work_id uuid references public.works (id) on delete cascade;
update public.conversations set kind = 'group' where is_group;
alter table public.conversations add constraint conversations_room_has_work check ((kind = 'room') = (work_id is not null));
create unique index conversations_room_work on public.conversations (work_id) where kind = 'room';

alter table public.conversation_members
  add column role   public.member_role   not null default 'member',
  add column status public.member_status not null default 'active',
  add column muted  boolean not null default false;
grant update (muted) on public.conversation_members to authenticated;

-- Mesaj gönderebilmek için aktif üye olmak gerekir (istek kutusundakiler önce kabul etmeli)
create or replace function public.is_active_member(conv uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.conversation_members m
                 where m.conversation_id = conv and m.user_id = auth.uid() and m.status = 'active');
$$;

create or replace function public.is_conv_admin(conv uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.conversation_members m
                 where m.conversation_id = conv and m.user_id = auth.uid() and m.status = 'active' and m.role in ('owner', 'admin'));
$$;

-- Hedef kişi beni takip ediyorsa doğrudan, etmiyorsa istek olarak eklenir
create or replace function public.member_status_for(target uuid)
returns public.member_status language sql stable security definer set search_path = '' as $$
  select case when exists (select 1 from public.follows f
                           where f.follower_id = target and f.following_id = auth.uid() and f.status = 'accepted')
              then 'active' else 'request' end::public.member_status;
$$;

-- ---------------------------------------------------------------------
-- Mesajlar: yanıt, eser/paylaşım, düzenleme, geri alma
-- ---------------------------------------------------------------------
alter table public.messages drop constraint messages_body_check;
alter table public.messages alter column body drop not null;
alter table public.messages
  add column reply_to   uuid references public.messages (id) on delete set null,
  add column work_id    uuid references public.works (id) on delete set null,
  add column post_id    uuid references public.posts (id) on delete set null,
  add column edited_at  timestamptz,
  add column deleted_at timestamptz;
alter table public.messages add constraint messages_body_len check (body is null or char_length(body) between 1 and 4000);
alter table public.messages add constraint messages_has_content
  check (deleted_at is not null or body is not null or work_id is not null or post_id is not null);

create or replace function public.messages_before_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.body := nullif(btrim(new.body), '');
  new.edited_at := null;
  new.deleted_at := null;
  if new.reply_to is not null and not exists (select 1 from public.messages m where m.id = new.reply_to and m.conversation_id = new.conversation_id) then
    raise exception 'reply must be in the same conversation';
  end if;
  if new.post_id is not null and not exists (select 1 from public.posts p where p.id = new.post_id and public.can_view_user(p.author_id)) then
    raise exception 'post not visible';
  end if;
  return new;
end $$;
create trigger messages_before_insert before insert on public.messages
  for each row execute function public.messages_before_insert();

create or replace function public.messages_before_update()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.deleted_at is not null then raise exception 'message was unsent'; end if;
  if new.deleted_at is not null then
    -- Geri al: içerik herkesten silinir, "bu mesaj geri alındı" yazar
    new.deleted_at := now();
    new.body := null; new.work_id := null; new.post_id := null;
  elsif new.body is distinct from old.body then
    new.body := nullif(btrim(new.body), '');
    if new.body is null and new.work_id is null and new.post_id is null then raise exception 'message cannot be empty'; end if;
    new.edited_at := now();
  end if;
  return new;
end $$;
create trigger messages_before_update before update on public.messages
  for each row execute function public.messages_before_update();

drop policy messages_insert on public.messages;
create policy messages_insert on public.messages for insert to authenticated
  with check (sender_id = auth.uid() and public.is_active_member(conversation_id));
create policy messages_update on public.messages for update to authenticated
  using (sender_id = auth.uid()) with check (sender_id = auth.uid());
revoke update on public.messages from authenticated, anon;
grant update (body, deleted_at) on public.messages to authenticated;

-- ---------------------------------------------------------------------
-- Mesaj tepkileri
-- ---------------------------------------------------------------------
create table public.message_reactions (
  message_id uuid not null references public.messages (id) on delete cascade,
  user_id    uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  emoji      text not null check (emoji in ('❤️', '😂', '😮', '😢', '🔥', '👍')),
  created_at timestamptz not null default now(),
  primary key (message_id, user_id)
);

create or replace function public.message_conversation(mid uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select conversation_id from public.messages where id = mid;
$$;

alter table public.message_reactions enable row level security;
create policy mreact_select on public.message_reactions for select to authenticated
  using (public.is_member(public.message_conversation(message_id)));
create policy mreact_insert on public.message_reactions for insert to authenticated
  with check (user_id = auth.uid() and public.is_active_member(public.message_conversation(message_id)));
create policy mreact_update on public.message_reactions for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy mreact_delete on public.message_reactions for delete to authenticated
  using (user_id = auth.uid());

-- ---------------------------------------------------------------------
-- Sohbet başlatma ve yönetimi
-- ---------------------------------------------------------------------
create or replace function public.start_direct_conversation(other uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  conv uuid;
begin
  if me is null then raise exception 'not authenticated'; end if;
  if other = me then raise exception 'cannot message yourself'; end if;
  if not exists (select 1 from public.profiles where id = other) then raise exception 'user not found'; end if;

  select c.id into conv
  from public.conversations c
  join public.conversation_members a on a.conversation_id = c.id and a.user_id = me
  join public.conversation_members b on b.conversation_id = c.id and b.user_id = other
  where c.kind = 'direct'
  limit 1;

  if conv is null then
    insert into public.conversations (kind, created_by) values ('direct', me) returning id into conv;
    insert into public.conversation_members (conversation_id, user_id, status)
    values (conv, me, 'active'), (conv, other, public.member_status_for(other));
  end if;
  return conv;
end $$;

alter table public.conversations drop column is_group;

-- Mesaj isteği / grup davetini kabul et veya reddet
create or replace function public.answer_conversation_request(conv uuid, accept boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare k public.conversation_kind;
begin
  if not exists (select 1 from public.conversation_members where conversation_id = conv and user_id = auth.uid() and status = 'request') then
    raise exception 'no pending request';
  end if;
  select kind into k from public.conversations where id = conv;
  if accept then
    update public.conversation_members set status = 'active', last_read_at = now()
    where conversation_id = conv and user_id = auth.uid();
  elsif k = 'direct' then
    delete from public.conversations where id = conv;   -- reddedilen birebir istek tamamen silinir
  else
    delete from public.conversation_members where conversation_id = conv and user_id = auth.uid();
  end if;
end $$;

create or replace function public.create_group(title text, members uuid[])
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  conv uuid;
  ids uuid[] := array(select distinct u from unnest(coalesce(members, '{}')) u where u <> me);
begin
  if me is null then raise exception 'not authenticated'; end if;
  if char_length(btrim(coalesce(create_group.title, ''))) not between 1 and 100 then raise exception 'group title must be 1-100 characters'; end if;
  if cardinality(ids) = 0 or cardinality(ids) > 49 then raise exception 'a group needs 1-49 other members'; end if;
  if exists (select 1 from unnest(ids) u where not exists (select 1 from public.profiles p where p.id = u)) then raise exception 'user not found'; end if;

  insert into public.conversations (kind, title, created_by) values ('group', btrim(create_group.title), me) returning id into conv;
  insert into public.conversation_members (conversation_id, user_id, role, status) values (conv, me, 'owner', 'active');
  insert into public.conversation_members (conversation_id, user_id, status)
  select conv, u, public.member_status_for(u) from unnest(ids) u;
  return conv;
end $$;

create or replace function public.add_group_members(conv uuid, members uuid[])
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_conv_admin(conv) or (select kind from public.conversations where id = conv) <> 'group' then
    raise exception 'only group admins can add members';
  end if;
  if (select count(*) from public.conversation_members where conversation_id = conv) + cardinality(members) > 50 then
    raise exception 'groups are limited to 50 members';
  end if;
  insert into public.conversation_members (conversation_id, user_id, status)
  select conv, u, public.member_status_for(u)
  from (select distinct u from unnest(members) u) x
  where exists (select 1 from public.profiles p where p.id = x.u)
  on conflict do nothing;
end $$;

create or replace function public.rename_group(conv uuid, title text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_conv_admin(conv) then raise exception 'only group admins can rename'; end if;
  if char_length(btrim(coalesce(rename_group.title, ''))) not between 1 and 100 then raise exception 'group title must be 1-100 characters'; end if;
  update public.conversations set title = btrim(rename_group.title) where id = conv and kind = 'group';
end $$;

-- Üye çıkar (yönetici) veya kendin ayrıl. Sahip ayrılırsa en eski üye sahip olur; kimse kalmazsa grup silinir.
create or replace function public.remove_group_member(conv uuid, member uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  removed_role public.member_role;
  heir uuid;
begin
  if member <> auth.uid() and not public.is_conv_admin(conv) then raise exception 'only group admins can remove members'; end if;
  if member <> auth.uid() and (select role from public.conversation_members where conversation_id = conv and user_id = member) = 'owner' then
    raise exception 'the owner cannot be removed';
  end if;
  delete from public.conversation_members where conversation_id = conv and user_id = member returning role into removed_role;
  if removed_role = 'owner' then
    select user_id into heir from public.conversation_members
    where conversation_id = conv and status = 'active' order by (role = 'admin') desc, joined_at limit 1;
    if heir is null then
      delete from public.conversations where id = conv;
    else
      update public.conversation_members set role = 'owner' where conversation_id = conv and user_id = heir;
    end if;
  end if;
end $$;

create or replace function public.set_group_admin(conv uuid, member uuid, make_admin boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if (select role from public.conversation_members where conversation_id = conv and user_id = auth.uid()) <> 'owner' then
    raise exception 'only the owner can change admins';
  end if;
  update public.conversation_members set role = case when make_admin then 'admin' else 'member' end::public.member_role
  where conversation_id = conv and user_id = member and role <> 'owner';
end $$;

-- Eserin tartışma odasını aç (yoksa oluştur) ve katıl
create or replace function public.open_work_room(work uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare conv uuid;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if not exists (select 1 from public.works where id = work) then raise exception 'work not found'; end if;
  select id into conv from public.conversations where kind = 'room' and work_id = work;
  if conv is null then
    insert into public.conversations (kind, work_id, created_by) values ('room', work, auth.uid())
    on conflict (work_id) where kind = 'room' do nothing
    returning id into conv;
    if conv is null then select id into conv from public.conversations where kind = 'room' and work_id = work; end if;
  end if;
  insert into public.conversation_members (conversation_id, user_id, status, last_read_at)
  values (conv, auth.uid(), 'active', now())
  on conflict do nothing;
  return conv;
end $$;

create or replace function public.leave_room(conv uuid)
returns void language sql security definer set search_path = '' as $$
  delete from public.conversation_members m
  using public.conversations c
  where c.id = m.conversation_id and c.kind = 'room' and m.conversation_id = conv and m.user_id = auth.uid();
$$;

-- Bir eserin tartışma odasında kaç kişi var (odaya katılmadan önce göstermek için)
create or replace function public.work_room_info(work uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'conversation_id', c.id,
    'members', (select count(*) from public.conversation_members m where m.conversation_id = c.id),
    'joined', exists (select 1 from public.conversation_members m where m.conversation_id = c.id and m.user_id = auth.uid()))
  from public.conversations c where c.kind = 'room' and c.work_id = work;
$$;

-- ---------------------------------------------------------------------
-- Sohbet listesi: son mesaj, okunmamış sayısı ve üyelerle tek istekte
-- ---------------------------------------------------------------------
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
                                               'has_post', x.post_id is not null)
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

-- Düzenleme, geri alma ve tepkiler de anlık yansısın
alter table public.messages replica identity full;
alter publication supabase_realtime add table public.message_reactions;
alter publication supabase_realtime add table public.conversation_members;
