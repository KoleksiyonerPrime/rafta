-- Sohbet dosyaları Backblaze B2'de (10 GB ücretsiz)
-- * Yükleme/indirme bağlantılarını "files" edge function'ı imzalar; B2 anahtarı yalnızca sunucuda durur.
-- * Erişim kuralları aynı: yolu <sohbet>/<gönderen>/<ad>, yalnızca üyeler görür (chat_file_access).
-- * Fonksiyon, yüklenen dosyanın B2'deki gerçek boyutunu ve türünü chat_uploads'a yazar;
--   mesaj eklenirken ek bu kayıttan doğrulanır (Supabase depolamadaki storage.objects yerine).
-- * B2 ayarlanmadıysa (ya da eski sürümlerde) ekler Supabase depolamada kalmaya devam eder.

create table if not exists public.chat_uploads (
  path text primary key,
  uploader uuid not null references auth.users (id) on delete cascade,
  size bigint not null check (size between 1 and 10485760),
  mime text not null check (length(mime) <= 120),
  created_at timestamptz not null default now()
);
create index if not exists chat_uploads_uploader_idx on public.chat_uploads (uploader, created_at);
alter table public.chat_uploads enable row level security;
grant select on public.chat_uploads to authenticated;
drop policy if exists chat_uploads_own on public.chat_uploads;
create policy chat_uploads_own on public.chat_uploads for select to authenticated using (uploader = (select auth.uid()));

-- files fonksiyonu yüklemeyi doğruladıktan sonra kullanıcının kendi oturumuyla çağırır
create or replace function public.chat_upload_register(p_path text, p_size bigint, p_mime text)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid());
begin
  if uid is null then raise exception 'not authenticated'; end if;
  if (storage.foldername(p_path))[2] is distinct from uid::text or not public.chat_file_access(p_path, true) then
    raise exception 'not allowed';
  end if;
  if p_size is null or p_size < 1 or p_size > 10485760 then raise exception 'file too big'; end if;
  -- Saatte en fazla 120 yükleme
  if (select count(*) from public.chat_uploads u where u.uploader = uid and u.created_at > now() - interval '1 hour') >= 120 then
    raise exception 'rate limit';
  end if;
  insert into public.chat_uploads (path, uploader, size, mime)
  values (p_path, uid, p_size, left(coalesce(nullif(p_mime, ''), 'application/octet-stream'), 120))
  on conflict (path) do nothing;
end $$;
revoke all on function public.chat_upload_register(text, bigint, text) from public, anon;
grant execute on function public.chat_upload_register(text, bigint, text) to authenticated;

-- B2'den silinen kendi yüklemelerimin kaydını kaldır
create or replace function public.chat_upload_forget(p_paths text[])
returns void language sql security definer set search_path = '' as $$
  delete from public.chat_uploads u where u.path = any (p_paths) and u.uploader = (select auth.uid())
$$;
revoke all on function public.chat_upload_forget(text[]) from public, anon;
grant execute on function public.chat_upload_forget(text[]) to authenticated;

-- Mesaj eklenirken ek: B2 kaydı ya da Supabase depolama nesnesi
create or replace function public.messages_before_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  a jsonb := new.attachment;
  obj record;
  kind text;
  mime text;
  fsize bigint;
  b2 boolean;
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
    b2 := (a->>'store') = 'b2';
    if b2 then
      select u.size, u.mime into fsize, mime from public.chat_uploads u where u.path = a->>'path' and u.uploader = new.sender_id;
      if not found then raise exception 'attachment not uploaded'; end if;
    else
      select o.name, o.metadata into obj from storage.objects o where o.bucket_id = 'chat-files' and o.name = a->>'path';
      if not found then raise exception 'attachment not uploaded'; end if;
      fsize := coalesce((obj.metadata->>'size')::bigint, 0);
      mime := coalesce(obj.metadata->>'mimetype', 'application/octet-stream');
    end if;
    if exists (select 1 from public.messages m where m.attachment->>'path' = a->>'path') then
      raise exception 'attachment already used';
    end if;
    if kind = 'image' and mime not in ('image/jpeg', 'image/png', 'image/webp', 'image/gif') then kind := 'file'; end if;
    new.attachment := jsonb_strip_nulls(jsonb_build_object(
      'path', a->>'path',
      'store', case when b2 then 'b2' end,
      'name', left(coalesce(nullif(btrim(a->>'name'), ''), 'dosya'), 200),
      'size', fsize,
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

-- Temizlik listesi: hangi depoda olduğu da döner (eski sürümler fazladan sütunu yok sayar)
drop function if exists public.my_chat_files_due(int);
create function public.my_chat_files_due(p_limit int default 100)
returns table (path text, message_id uuid, store text) language sql stable security definer set search_path = '' as $$
  (select m.attachment->>'path', m.id, coalesce(m.attachment->>'store', 'supabase') from public.messages m
    where m.sender_id = (select auth.uid()) and m.attachment->>'kind' = 'file' and not (m.attachment ? 'purged')
      and (m.attachment->>'expires_at')::timestamptz < now()
    limit p_limit)
  union all
  (select o.name, null::uuid, 'supabase' from storage.objects o
    where o.bucket_id = 'chat-files' and (storage.foldername(o.name))[2] = (select auth.uid())::text
      and o.created_at < now() - interval '1 day'
      and not exists (select 1 from public.messages m where m.attachment->>'path' = o.name)
    limit p_limit)
  union all
  (select u.path, null::uuid, 'b2' from public.chat_uploads u
    where u.uploader = (select auth.uid()) and u.created_at < now() - interval '1 day'
      and not exists (select 1 from public.messages m where m.attachment->>'path' = u.path)
    limit p_limit)
$$;
revoke all on function public.my_chat_files_due(int) from public, anon;
grant execute on function public.my_chat_files_due(int) to authenticated;

-- Dosya silindikten sonra mesajı işaretle (dosyası iki depoda da artık yoksa)
create or replace function public.chat_files_mark_purged(p_ids uuid[])
returns void language sql security definer set search_path = '' as $$
  update public.messages m set attachment = m.attachment || '{"purged": true}'::jsonb
  where m.id = any (p_ids) and m.sender_id = (select auth.uid()) and m.attachment is not null
    and not (m.attachment ? 'purged') and (m.attachment->>'expires_at')::timestamptz < now()
    and not exists (select 1 from storage.objects o where o.bucket_id = 'chat-files' and o.name = m.attachment->>'path')
    and not exists (select 1 from public.chat_uploads u where u.path = m.attachment->>'path')
$$;
revoke all on function public.chat_files_mark_purged(uuid[]) from public, anon;
grant execute on function public.chat_files_mark_purged(uuid[]) to authenticated;
