-- Birlikte okuma daveti: kabul / reddet / geri çek
-- * Davet kabul edilmeden okuma ilerlemez: durak ancak en az iki kişi katıldıysa açılır
--   (eskiden tek başına "bitirdim" diyen başlatan, karşı taraf okuyormuş gibi ilerliyordu).
-- * Davetli "Reddet" diyebilir; başlatana bildirim gider. Davet edilen kimse kalmadıysa okuma iptal olur.
-- * Başlatan daveti geri çekebilir (readalong_cancel, değişmedi).
-- Eski sürümler readalong_decline'ı çağırmaz; yeni bildirim türü eski sürümde ham anahtar görünebilir.

alter type public.notification_kind add value if not exists 'readalong_declined';

-- Başlatan dışında davetli ya da katılan kimse kalmadıysa iptal et
create or replace function public.readalong_close_if_alone(ra uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare r public.readalongs;
begin
  select * into r from public.readalongs where id = ra for update;
  if r.id is null or r.status <> 'active' then return false; end if;
  if exists (select 1 from public.readalong_members m where m.readalong_id = ra and m.user_id <> r.creator_id
             and m.status in ('invited', 'joined')) then
    return false;
  end if;
  update public.readalongs set status = 'cancelled', finished_at = now(), live_started_at = null where id = ra;
  return true;
end $$;
revoke all on function public.readalong_close_if_alone(uuid) from public, anon, authenticated;

-- Herkes bitirdiyse sonraki durağı aç (ya da bitir). En az iki kişi katılmış olmalı.
create or replace function public.readalong_try_advance(ra uuid, actor uuid, forced boolean default false)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  r public.readalongs;
  last_idx int;
begin
  select * into r from public.readalongs where id = ra for update;
  if r.id is null or r.status <> 'active' then return false; end if;
  if not forced and (
       (select count(*) from public.readalong_members m where m.readalong_id = ra and m.status = 'joined') < 2
       or exists (select 1 from public.readalong_members m
                  where m.readalong_id = ra and m.status = 'joined' and m.done_upto < r.current_stop)) then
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

-- Daveti reddet (ya da katıldıktan sonra vazgeç): başlatana haber verilir
create or replace function public.readalong_decline(ra uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  r public.readalongs;
begin
  if uid is null then raise exception 'not authenticated'; end if;
  select * into r from public.readalongs where id = ra;
  if r.id is null or r.status <> 'active' then return; end if;
  if r.creator_id = uid then raise exception 'not allowed'; end if;
  update public.readalong_members set status = 'left', live_joined_at = null, updated_at = now()
  where readalong_id = ra and user_id = uid and status in ('invited', 'joined');
  if not found then return; end if;
  if not public.is_blocked(uid, r.creator_id) then
    insert into public.notifications (user_id, actor_id, kind, readalong_id) values (r.creator_id, uid, 'readalong_declined', ra);
  end if;
  if not public.readalong_close_if_alone(ra) then
    perform public.readalong_try_advance(ra, uid);
  end if;
end $$;
revoke all on function public.readalong_decline(uuid) from public, anon;
grant execute on function public.readalong_decline(uuid) to authenticated;

-- Ayrıl: kimse kalmadıysa okuma kapanır, yoksa bekleyen tek kişi oysa grup devam eder
create or replace function public.readalong_leave(ra uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid());
begin
  update public.readalong_members set status = 'left', live_joined_at = null, updated_at = now()
  where readalong_id = ra and user_id = uid;
  if not public.readalong_close_if_alone(ra) then
    perform public.readalong_try_advance(ra, uid);
  end if;
end $$;
