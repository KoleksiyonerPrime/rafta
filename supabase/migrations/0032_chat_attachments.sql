-- Sohbette fotoğraf ve dosya
-- * Dosyalar özel "chat-files" alanında: <sohbet>/<gönderen>/<ad>. Yalnızca sohbetin üyeleri görür.
-- * En fazla 10 MB; çalıştırılabilir dosyalar (.exe vb.) engellenir.
-- * Fotoğraflar kalıcı; diğer dosyalar 30 gün sonra alıcılara kapanır ve gönderenin uygulaması
--   bir sonraki açılışta dosyayı kendi yetkisiyle siler (servis anahtarı kullanılmaz).
-- * Eski sürümler eki tanımaz: ekli mesajda metin yoksa "📷 Fotoğraf" / "📎 ad" metni yazılır (auto_body).

alter table public.messages add column if not exists attachment jsonb;
-- Ekleme yetkileri sütun bazında (0025); ek yalnızca gönderirken yazılır, sonradan değiştirilemez
grant insert (attachment) on public.messages to authenticated;

alter table public.messages drop constraint if exists messages_has_content;
alter table public.messages add constraint messages_has_content check (
  deleted_at is not null or body is not null or work_id is not null or post_id is not null
  or call_id is not null or attachment is not null
);

-- Temizlik ve "hangi dosya hangi mesajın" sorgusu için
create index if not exists messages_attachment_path_idx on public.messages ((attachment->>'path')) where attachment is not null;

insert into storage.buckets (id, name, public, file_size_limit)
values ('chat-files', 'chat-files', false, 10485760)
on conflict (id) do update set public = false, file_size_limit = 10485760;

-- Engellenen uzantılar (çalıştırılabilir / sistem dosyaları)
create or replace function public.chat_file_blocked(p_name text)
returns boolean language sql immutable set search_path = '' as $$
  select lower(coalesce(substring(p_name from '\.([^./]+)$'), '')) = any (array[
    'exe','msi','msp','msix','appx','appxbundle','bat','cmd','com','scr','pif','cpl','ps1','psm1','psd1',
    'vbs','vbe','js','jse','mjs','wsf','wsh','hta','jar','apk','aab','dll','sys','drv','ocx','lnk','url',
    'reg','msc','inf','sh','bash','dmg','pkg','iso','img','vhd','vhdx','gadget','application','scf','chm'
  ])
$$;
revoke all on function public.chat_file_blocked(text) from public, anon, authenticated;

-- Depolama erişimi: yol <sohbet-uuid>/<kullanıcı-uuid>/<dosya>
create or replace function public.chat_file_access(p_name text, p_write boolean)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare
  parts text[] := storage.foldername(p_name);
  cid uuid;
begin
  if coalesce(array_length(parts, 1), 0) <> 2 or parts[1] !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;
  cid := parts[1]::uuid;
  if p_write then
    return parts[2] = (select auth.uid())::text
      and public.is_active_member(cid)
      and not public.dm_blocked(cid)
      and not public.chat_file_blocked(p_name);
  end if;
  -- Süresi dolan dosyayı yalnızca gönderen görür (silebilmesi için); diğer üyelere kapanır
  return public.is_member(cid) and (
    parts[2] = (select auth.uid())::text
    or not exists (select 1 from public.messages m where m.attachment->>'path' = p_name
                   and ((m.attachment ? 'purged') or (m.attachment->>'expires_at')::timestamptz < now()))
  );
end $$;
revoke all on function public.chat_file_access(text, boolean) from public, anon;
grant execute on function public.chat_file_access(text, boolean) to authenticated;

drop policy if exists chat_files_insert on storage.objects;
drop policy if exists chat_files_select on storage.objects;
drop policy if exists chat_files_delete on storage.objects;
create policy chat_files_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'chat-files' and public.chat_file_access(name, true));
create policy chat_files_select on storage.objects for select to authenticated
  using (bucket_id = 'chat-files' and public.chat_file_access(name, false));
create policy chat_files_delete on storage.objects for delete to authenticated
  using (bucket_id = 'chat-files' and (storage.foldername(name))[2] = (select auth.uid())::text);

-- Mesaj eklenirken ek doğrulanır ve sunucu bilgileriyle (gerçek boyut, tür, son tarih) yeniden yazılır
create or replace function public.messages_before_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  a jsonb := new.attachment;
  obj record;
  kind text;
  mime text;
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

  if a is not null then
    if jsonb_typeof(a) <> 'object' then raise exception 'bad attachment'; end if;
    kind := a->>'kind';
    if kind is null or kind not in ('image', 'file') then raise exception 'bad attachment'; end if;
    if coalesce(a->>'path', '') not like new.conversation_id::text || '/' || new.sender_id::text || '/%' then
      raise exception 'bad attachment path';
    end if;
    select o.name, o.metadata into obj from storage.objects o where o.bucket_id = 'chat-files' and o.name = a->>'path';
    if not found then raise exception 'attachment not uploaded'; end if;
    if exists (select 1 from public.messages m where m.attachment->>'path' = a->>'path') then
      raise exception 'attachment already used';
    end if;
    mime := coalesce(obj.metadata->>'mimetype', 'application/octet-stream');
    if kind = 'image' and mime not in ('image/jpeg', 'image/png', 'image/webp', 'image/gif') then kind := 'file'; end if;
    new.attachment := jsonb_strip_nulls(jsonb_build_object(
      'path', a->>'path',
      'name', left(coalesce(nullif(btrim(a->>'name'), ''), 'dosya'), 200),
      'size', coalesce((obj.metadata->>'size')::bigint, 0),
      'mime', left(mime, 120),
      'kind', kind,
      'w', case when kind = 'image' and (a->>'w') ~ '^\d{1,5}$' then (a->>'w')::int end,
      'h', case when kind = 'image' and (a->>'h') ~ '^\d{1,5}$' then (a->>'h')::int end,
      'auto_body', case when (a->>'auto_body') = 'true' and new.body is not null then true end,
      'expires_at', case when kind = 'file' then to_char((now() + interval '30 days') at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') end
    ));
  end if;
  return new;
end $$;

create or replace function public.messages_before_update()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.deleted_at is not null then raise exception 'message was unsent'; end if;
  -- Ek yalnızca geri alınınca kalkar; temizlik yalnızca "silindi" işareti ekleyebilir
  if new.attachment is distinct from old.attachment and new.attachment is distinct from old.attachment || '{"purged": true}'::jsonb then
    new.attachment := old.attachment;
  end if;
  if new.deleted_at is not null then
    -- Geri al: içerik herkesten silinir, "bu mesaj geri alındı" yazar
    new.deleted_at := now();
    new.body := null; new.work_id := null; new.post_id := null; new.attachment := null;
  elsif new.body is distinct from old.body then
    new.body := nullif(btrim(new.body), '');
    if new.body is null and new.work_id is null and new.post_id is null and new.attachment is null then
      raise exception 'message cannot be empty';
    end if;
    new.edited_at := now();
    -- Elle düzenlenen metin artık otomatik metin değil
    if new.attachment ? 'auto_body' then new.attachment := new.attachment - 'auto_body'; end if;
  end if;
  return new;
end $$;

-- Temizlik (gönderenin uygulaması çağırır): kendi süresi dolan dosyaların ve hiçbir mesaja bağlanmamış eski yüklemelerin
create or replace function public.my_chat_files_due(p_limit int default 100)
returns table (path text, message_id uuid) language sql stable security definer set search_path = '' as $$
  (select m.attachment->>'path', m.id from public.messages m
    where m.sender_id = (select auth.uid()) and m.attachment->>'kind' = 'file' and not (m.attachment ? 'purged')
      and (m.attachment->>'expires_at')::timestamptz < now()
    limit p_limit)
  union all
  (select o.name, null::uuid from storage.objects o
    where o.bucket_id = 'chat-files' and (storage.foldername(o.name))[2] = (select auth.uid())::text
      and o.created_at < now() - interval '1 day'
      and not exists (select 1 from public.messages m where m.attachment->>'path' = o.name)
    limit p_limit)
$$;
revoke all on function public.my_chat_files_due(int) from public, anon;
grant execute on function public.my_chat_files_due(int) to authenticated;

-- Dosya silindikten sonra mesajı işaretle (yalnızca kendi, süresi dolmuş ve dosyası gerçekten silinmiş mesajlar)
create or replace function public.chat_files_mark_purged(p_ids uuid[])
returns void language sql security definer set search_path = '' as $$
  update public.messages m set attachment = m.attachment || '{"purged": true}'::jsonb
  where m.id = any (p_ids) and m.sender_id = (select auth.uid()) and m.attachment is not null
    and not (m.attachment ? 'purged') and (m.attachment->>'expires_at')::timestamptz < now()
    and not exists (select 1 from storage.objects o where o.bucket_id = 'chat-files' and o.name = m.attachment->>'path')
$$;
revoke all on function public.chat_files_mark_purged(uuid[]) from public, anon;
grant execute on function public.chat_files_mark_purged(uuid[]) to authenticated;
