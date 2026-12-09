-- "Okuyacağım / İzleyeceğim" listesi sürükleyerek sıralanabilir
-- * queue_pos: küçük olan önde; boş olanlar (yeni eklenenler) sona, eklenme sırasıyla
-- * Yalnızca sıra değişince "son güncellenen" sırası bozulmasın (updated_at değişmez)
-- Eski sürümler bu sütunu bilmez ve dokunmaz; uyumlu.

alter table public.library_entries add column if not exists queue_pos double precision;
grant update (queue_pos) on public.library_entries to authenticated;

create or replace function public.library_before_write()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status = 'completed'
     and (tg_op = 'INSERT' or old.status is distinct from 'completed') then
    new.times_completed := new.times_completed + 1;
    new.finished_at := coalesce(new.finished_at, current_date);
    -- "Şimdi bitirdim" (içe aktarma gibi geçmiş tarihli değil): tam zamanı sakla
    if new.finished_at >= current_date - 1 then new.completed_at := now(); end if;
  end if;
  if new.status = 'in_progress' and new.started_at is null then
    new.started_at := current_date;
  end if;
  if tg_op = 'UPDATE' then
    if (to_jsonb(new) - 'queue_pos' - 'updated_at') = (to_jsonb(old) - 'queue_pos' - 'updated_at') then
      new.updated_at := old.updated_at;
    else
      new.updated_at := now();
    end if;
  end if;
  return new;
end $$;

-- Sıralamayı tek istekte kaydet: verilen sırayla 1, 2, 3… (yalnızca kendi kayıtlarım; RLS de uygulanır)
create or replace function public.set_queue_order(p_ids uuid[])
returns void language plpgsql set search_path = '' as $$
begin
  if coalesce(array_length(p_ids, 1), 0) > 2000 then raise exception 'too many items'; end if;
  update public.library_entries e set queue_pos = x.ord
  from unnest(p_ids) with ordinality as x(id, ord)
  where e.id = x.id and e.user_id = (select auth.uid()) and e.queue_pos is distinct from x.ord;
end $$;
revoke all on function public.set_queue_order(uuid[]) from public, anon;
grant execute on function public.set_queue_order(uuid[]) to authenticated;
