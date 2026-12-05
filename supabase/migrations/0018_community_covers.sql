-- =====================================================================
-- Topluluk kapakları: kapağı olmayan bir esere herkes kapak yükleyebilir.
--   - Sadece kapağı boş eserlere (ya da kendi yüklediğin topluluk kapağının yerine)
--   - Sadece kendi yüklediğin dosya: work-covers/<senin-id>/<uuid>.webp
--   - Günde en fazla 30 kapak
-- Yükleyen kişi works.cover_by'da tutulur (kötüye kullanımda bulunabilsin).
-- =====================================================================

alter table public.works add column if not exists cover_by uuid references public.profiles (id) on delete set null;
alter table public.works add column if not exists cover_at timestamptz;
create index if not exists works_cover_by on public.works (cover_by, cover_at desc) where cover_by is not null;

create or replace function public.set_community_cover(work uuid, url text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  file text;
begin
  if me is null then raise exception 'not authenticated'; end if;
  file := substring(url from '^https://[a-z0-9-]+\.supabase\.co/storage/v1/object/public/work-covers/(' || me::text || '/[0-9a-f-]{36}\.webp)$');
  if file is null then raise exception 'bad cover url'; end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'work-covers' and o.name = file) then
    raise exception 'cover file not found';
  end if;
  if (select count(*) from public.works w where w.cover_by = me and w.cover_at > now() - interval '1 day') >= 30 then
    raise exception 'rate limit exceeded' using errcode = 'P0429';
  end if;
  update public.works w set cover_url = url, cover_by = me, cover_at = now(), updated_at = now()
  where w.id = work and (w.cover_url is null or w.cover_by = me);
  if not found then raise exception 'work already has a cover'; end if;
end $$;

-- Kendi yüklediğin topluluk kapağını geri al
create or replace function public.remove_community_cover(work uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.works w set cover_url = null, cover_by = null, cover_at = null, updated_at = now()
  where w.id = work and w.cover_by = auth.uid();
  if not found then raise exception 'not allowed'; end if;
end $$;

revoke execute on function public.set_community_cover(uuid, text), public.remove_community_cover(uuid) from public, anon;
grant execute on function public.set_community_cover(uuid, text), public.remove_community_cover(uuid) to authenticated;
