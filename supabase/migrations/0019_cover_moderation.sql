-- =====================================================================
-- Topluluk kapaklarına karşı kötüye kullanım önlemleri
--   1) Yükleme şartı: hesap en az 3 günlük ve kütüphanede en az 5 eser; günde en fazla 10 kapak
--   2) Bildirim: farklı 3 kişi (ya da "uygunsuz" diyen 2 kişi) bildirince kapak kendiliğinden kalkar
--      Bildirmek için de hesap en az 3 günlük olmalı; günde en fazla 30 bildirim
--   3) Kaldırılan kapak yükleyene ihlal yazar; aynı esere bir daha yükleyemez,
--      3 ihlalde kapak yüklemesi tamamen kapanır
--   4) Yöneticiler (app_admins) bir kapağı anında kaldırıp yükleyeni yasaklayabilir
-- Bildirimler yükleyen kişiye bağlıdır: kapağı değiştirmek bildirimleri sıfırlamaz.
-- =====================================================================

create table public.app_admins (
  user_id uuid primary key references public.profiles (id) on delete cascade
);

create table public.cover_reports (
  work_id     uuid not null references public.works (id) on delete cascade,
  uploader_id uuid not null references public.profiles (id) on delete cascade,
  reporter_id uuid not null references public.profiles (id) on delete cascade,
  reason      text not null check (reason in ('inappropriate', 'wrong', 'low_quality')),
  created_at  timestamptz not null default now(),
  primary key (work_id, uploader_id, reporter_id)
);
create index cover_reports_reporter on public.cover_reports (reporter_id, created_at desc);

create table public.cover_strikes (
  uploader_id uuid not null references public.profiles (id) on delete cascade,
  work_id     uuid not null references public.works (id) on delete cascade,
  reason      text not null,
  created_at  timestamptz not null default now(),
  primary key (uploader_id, work_id)
);

create table public.cover_bans (
  user_id    uuid primary key references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.app_admins enable row level security;
alter table public.cover_reports enable row level security;
alter table public.cover_strikes enable row level security;
alter table public.cover_bans enable row level security;
create policy app_admins_select on public.app_admins for select to authenticated using (user_id = auth.uid());
create policy cover_reports_select on public.cover_reports for select to authenticated using (reporter_id = auth.uid());
create policy cover_strikes_select on public.cover_strikes for select to authenticated using (uploader_id = auth.uid());
create policy cover_bans_select on public.cover_bans for select to authenticated using (user_id = auth.uid());
grant select on public.app_admins, public.cover_reports, public.cover_strikes, public.cover_bans to authenticated;

create or replace function public.is_app_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.app_admins a where a.user_id = auth.uid());
$$;

-- Kapak yükleyebilir miyim? {allowed, reason}
create or replace function public.cover_upload_status()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then raise exception 'not authenticated'; end if;
  if public.is_app_admin() then return jsonb_build_object('allowed', true); end if;
  if exists (select 1 from public.cover_bans b where b.user_id = me) then
    return jsonb_build_object('allowed', false, 'reason', 'banned');
  end if;
  if (select p.created_at from public.profiles p where p.id = me) > now() - interval '3 days' then
    return jsonb_build_object('allowed', false, 'reason', 'new_account');
  end if;
  if (select count(*) from public.library_entries e where e.user_id = me) < 5 then
    return jsonb_build_object('allowed', false, 'reason', 'few_entries');
  end if;
  if (select count(*) from public.works w where w.cover_by = me and w.cover_at > now() - interval '1 day') >= 10 then
    return jsonb_build_object('allowed', false, 'reason', 'limit');
  end if;
  return jsonb_build_object('allowed', true);
end $$;

create or replace function public.set_community_cover(work uuid, url text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  file text;
  st jsonb;
begin
  if me is null then raise exception 'not authenticated'; end if;
  st := public.cover_upload_status();
  if not (st ->> 'allowed')::boolean then
    raise exception 'cover upload not allowed: %', st ->> 'reason' using errcode = 'P0403';
  end if;
  if exists (select 1 from public.cover_strikes s where s.uploader_id = me and s.work_id = work) then
    raise exception 'cover upload not allowed: removed_before' using errcode = 'P0403';
  end if;
  file := substring(url from '^https://[a-z0-9-]+\.supabase\.co/storage/v1/object/public/work-covers/(' || me::text || '/[0-9a-f-]{36}\.webp)$');
  if file is null then raise exception 'bad cover url'; end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'work-covers' and o.name = file) then
    raise exception 'cover file not found';
  end if;
  update public.works w set cover_url = url, cover_by = me, cover_at = now(), updated_at = now()
  where w.id = work and (w.cover_url is null or w.cover_by = me);
  if not found then raise exception 'work already has a cover'; end if;
end $$;

-- Kapağı kaldır + yükleyene ihlal yaz (3 ihlalde yasak)
create or replace function public.strike_cover(work uuid, why text, ban boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uploader uuid;
begin
  select w.cover_by into uploader from public.works w where w.id = work;
  if uploader is null then return; end if;
  update public.works w set cover_url = null, cover_by = null, cover_at = null, updated_at = now() where w.id = work;
  insert into public.cover_strikes (uploader_id, work_id, reason) values (uploader, work, why) on conflict do nothing;
  if ban or (select count(*) from public.cover_strikes s where s.uploader_id = uploader) >= 3 then
    insert into public.cover_bans (user_id) values (uploader) on conflict do nothing;
  end if;
end $$;

-- Topluluk kapağını bildir; döndürür: true = kapak kaldırıldı
create or replace function public.report_community_cover(work uuid, reason text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  uploader uuid;
  total int;
  bad int;
begin
  if me is null then raise exception 'not authenticated'; end if;
  if reason not in ('inappropriate', 'wrong', 'low_quality') then raise exception 'bad reason'; end if;
  select w.cover_by into uploader from public.works w where w.id = work;
  if uploader is null then raise exception 'not a community cover'; end if;
  if uploader = me then raise exception 'cannot report own cover'; end if;
  -- Bildirimle kapak düşürmek için sahte hesap açmak işe yaramasın
  if (select p.created_at from public.profiles p where p.id = me) > now() - interval '3 days' then
    raise exception 'account too new to report' using errcode = 'P0403';
  end if;
  if (select count(*) from public.cover_reports r where r.reporter_id = me and r.created_at > now() - interval '1 day') >= 30 then
    raise exception 'rate limit exceeded' using errcode = 'P0429';
  end if;
  insert into public.cover_reports (work_id, uploader_id, reporter_id, reason)
  values (work, uploader, me, reason) on conflict do nothing;
  select count(*), count(*) filter (where r.reason = 'inappropriate') into total, bad
  from public.cover_reports r where r.work_id = work and r.uploader_id = uploader;
  if total >= 3 or bad >= 2 then
    perform public.strike_cover(work, case when bad >= 2 then 'inappropriate' else 'reports' end);
    return true;
  end if;
  return false;
end $$;

-- Yönetici: kapağı hemen kaldır (isteğe bağlı: yükleyeni kapak yüklemekten yasakla)
create or replace function public.moderate_cover(work uuid, ban boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_app_admin() then raise exception 'not allowed'; end if;
  if not exists (select 1 from public.works w where w.id = work and w.cover_by is not null) then
    raise exception 'not a community cover';
  end if;
  perform public.strike_cover(work, 'moderator', ban);
end $$;

revoke execute on function public.is_app_admin(), public.cover_upload_status(), public.strike_cover(uuid, text, boolean),
  public.report_community_cover(uuid, text), public.moderate_cover(uuid, boolean) from public, anon, authenticated;
grant execute on function public.is_app_admin(), public.cover_upload_status(),
  public.report_community_cover(uuid, text), public.moderate_cover(uuid, boolean) to authenticated;
