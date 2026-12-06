-- =====================================================================
-- Kişiye özel anlık kanal: user:<kullanıcı id>
--   Veritabanı değişikliklerini her istemcinin RLS ile ayrı ayrı süzdüğü
--   postgres_changes yerine, tetikleyiciler yalnızca ilgili kişilerin özel
--   kanalına yayın yapar (Supabase'in büyük ölçek için önerisi).
--   Olaylar: message, message_update, notification, membership, read, reaction,
--   call_insert, call_update. Eski sürümler için tablolar yayın listesinde kalır.
-- =====================================================================

-- Kanalı yalnızca sahibi dinleyebilir; istemciler bu kanala yazamaz (insert kuralı yok)
create policy user_topic_read on realtime.messages for select to authenticated
  using (realtime.topic() = 'user:' || (select auth.uid())::text and extension = 'broadcast');

-- Bir sohbetin üyelerine yayın (hata olursa asıl işlem bozulmasın)
create or replace function public.rt_to_members(conv uuid, ev text, payload jsonb, only_active boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform realtime.send(payload, ev, 'user:' || m.user_id::text, true)
  from public.conversation_members m
  where m.conversation_id = conv and (not only_active or m.status = 'active');
exception when others then
  raise warning 'rt_to_members: %', sqlerrm;
end $$;

create or replace function public.rt_to_user(uid uuid, ev text, payload jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform realtime.send(payload, ev, 'user:' || uid::text, true);
exception when others then
  raise warning 'rt_to_user: %', sqlerrm;
end $$;

-- Mesajlar (RLS: sohbetin tüm üyeleri okuyabilir)
create or replace function public.rt_messages()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.rt_to_members(new.conversation_id, case when tg_op = 'INSERT' then 'message' else 'message_update' end, to_jsonb(new));
  return null;
end $$;
create trigger rt_messages after insert or update on public.messages
  for each row execute function public.rt_messages();

-- Bildirimler
create or replace function public.rt_notifications()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.rt_to_user(new.user_id, 'notification', jsonb_build_object('id', new.id, 'kind', new.kind));
  return null;
end $$;
create trigger rt_notifications after insert on public.notifications
  for each row execute function public.rt_notifications();

-- Üyelik: kişinin kendi üyeliği değişince; okundu bilgisi değişince (birebir/grup) sohbetteki herkese
create or replace function public.rt_members()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  r public.conversation_members;
begin
  r := coalesce(new, old);
  perform public.rt_to_user(r.user_id, 'membership', jsonb_build_object('conversation_id', r.conversation_id, 'op', lower(tg_op)));
  if tg_op = 'UPDATE' and new.last_read_at is distinct from old.last_read_at
     and exists (select 1 from public.conversations c where c.id = new.conversation_id and c.kind in ('direct', 'group')) then
    perform public.rt_to_members(new.conversation_id, 'read', jsonb_build_object('conversation_id', new.conversation_id, 'user_id', new.user_id));
  end if;
  return null;
end $$;
create trigger rt_members after insert or update or delete on public.conversation_members
  for each row execute function public.rt_members();

-- Mesaj tepkileri
create or replace function public.rt_message_reactions()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  r public.message_reactions;
  conv uuid;
begin
  r := coalesce(new, old);
  select conversation_id into conv from public.messages where id = r.message_id;
  if conv is not null then
    perform public.rt_to_members(conv, 'reaction', jsonb_build_object('conversation_id', conv, 'message_id', r.message_id));
  end if;
  return null;
end $$;
create trigger rt_message_reactions after insert or update or delete on public.message_reactions
  for each row execute function public.rt_message_reactions();

-- Aramalar (RLS: sohbetin üyeleri görür)
create or replace function public.rt_calls()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.rt_to_members(new.conversation_id, case when tg_op = 'INSERT' then 'call_insert' else 'call_update' end, to_jsonb(new));
  return null;
end $$;
create trigger rt_calls after insert or update on public.calls
  for each row execute function public.rt_calls();

revoke execute on function
  public.rt_to_members(uuid, text, jsonb, boolean), public.rt_to_user(uuid, text, jsonb),
  public.rt_messages(), public.rt_notifications(), public.rt_members(), public.rt_message_reactions(), public.rt_calls()
  from public, anon, authenticated;
