-- Ödünç takibi: "ödünç verdim / ödünç aldım"
-- * Karşı taraf Rafta kullanıcısıysa (karşılıklı takipleşilen) kayıt onda da görünür.
-- * Ödünç alan "geri verdim" der, veren "geri aldım" ile onaylar (veren doğrudan da kapatabilir).
-- * Karşı taraf yanlış kaydı kendinden kaldırabilir. Geciken ödünç için bir kez bildirim gider.
-- Eski sürümler bu tabloya dokunmaz; yeni bildirim türleri eski sürümde düz metin görünür.

alter type public.notification_kind add value if not exists 'loan_added';
alter type public.notification_kind add value if not exists 'loan_return_claimed';
alter type public.notification_kind add value if not exists 'loan_returned';
alter type public.notification_kind add value if not exists 'loan_due';

create table if not exists public.loans (
  id            uuid primary key default gen_random_uuid(),
  work_id       uuid not null references public.works (id) on delete cascade,
  created_by    uuid not null references public.profiles (id) on delete cascade,
  lender_id     uuid references public.profiles (id) on delete set null,
  lender_name   text check (char_length(btrim(lender_name)) between 1 and 60),
  borrower_id   uuid references public.profiles (id) on delete set null,
  borrower_name text check (char_length(btrim(borrower_name)) between 1 and 60),
  lent_on       date not null default current_date,
  due_on        date,
  status        text not null default 'out' check (status in ('out', 'return_claimed', 'returned')),
  returned_on   date,
  note          text check (char_length(note) <= 300),
  due_notified  boolean not null default false,
  hidden_for    uuid[] not null default '{}',
  created_at    timestamptz not null default now(),
  check (lender_id is not null or lender_name is not null),
  check (borrower_id is not null or borrower_name is not null),
  check (created_by = lender_id or created_by = borrower_id),
  check (due_on is null or due_on >= lent_on)
);
create index if not exists loans_work on public.loans (work_id);
create index if not exists loans_created_by on public.loans (created_by);
create index if not exists loans_lender on public.loans (lender_id) where lender_id is not null;
create index if not exists loans_borrower on public.loans (borrower_id) where borrower_id is not null;

alter table public.notifications add column if not exists loan_id uuid references public.loans (id) on delete cascade;
create index if not exists notifications_loan on public.notifications (loan_id) where loan_id is not null;

alter table public.loans enable row level security;
create policy loans_select on public.loans for select to authenticated
  using (((select auth.uid()) = lender_id or (select auth.uid()) = borrower_id) and not ((select auth.uid()) = any (hidden_for)));
grant select on public.loans to authenticated;
-- Yazma yalnızca aşağıdaki fonksiyonlarla

-- Ekle: p_direction 'lent' (ben verdim) | 'borrowed' (ben aldım); karşı taraf kullanıcı ya da serbest isim
create or replace function public.add_loan(p_work uuid, p_direction text, p_other uuid, p_other_name text,
                                           p_lent_on date default null, p_due_on date default null, p_note text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  lid uuid;
  nm text := nullif(btrim(coalesce(p_other_name, '')), '');
begin
  if uid is null then raise exception 'not authenticated'; end if;
  if p_direction not in ('lent', 'borrowed') then raise exception 'bad direction'; end if;
  if p_other is null and nm is null then raise exception 'counterpart required'; end if;
  if p_other is not null then
    nm := null;
    if not public.mutual_follow(uid, p_other) or public.is_blocked(uid, p_other) then raise exception 'not_mutual'; end if;
  end if;
  if not exists (select 1 from public.works where id = p_work) then raise exception 'work not found'; end if;
  if (select count(*) from public.loans where created_by = uid and created_at > now() - interval '1 day') >= 50 then
    raise exception 'rate limit exceeded';
  end if;
  insert into public.loans (work_id, created_by, lender_id, lender_name, borrower_id, borrower_name, lent_on, due_on, note)
  values (p_work, uid,
          case when p_direction = 'lent' then uid else p_other end,
          case when p_direction = 'lent' then null else nm end,
          case when p_direction = 'borrowed' then uid else p_other end,
          case when p_direction = 'borrowed' then null else nm end,
          coalesce(p_lent_on, current_date), p_due_on, nullif(btrim(coalesce(p_note, '')), ''))
  returning id into lid;
  if p_other is not null then
    insert into public.notifications (user_id, actor_id, kind, loan_id) values (p_other, uid, 'loan_added', lid);
  end if;
  return lid;
end $$;

-- İade: ödünç alan "geri verdim" der (karşı taraf kullanıcıysa onay bekler); veren "geri aldım" ile kapatır
create or replace function public.loan_returned(p_loan uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  l public.loans;
begin
  select * into l from public.loans where id = p_loan for update;
  if not found or not (uid = l.lender_id or uid = l.borrower_id) then raise exception 'not found'; end if;
  if l.status = 'returned' then return 'returned'; end if;
  if uid = l.lender_id or l.lender_id is null then
    update public.loans set status = 'returned', returned_on = current_date where id = l.id;
    if l.borrower_id is not null and l.borrower_id <> uid then
      insert into public.notifications (user_id, actor_id, kind, loan_id) values (l.borrower_id, uid, 'loan_returned', l.id);
    end if;
    return 'returned';
  end if;
  update public.loans set status = 'return_claimed' where id = l.id;
  insert into public.notifications (user_id, actor_id, kind, loan_id) values (l.lender_id, uid, 'loan_return_claimed', l.id);
  return 'return_claimed';
end $$;

-- Düzenle (yalnızca kaydı ekleyen): iade tarihi ve not
create or replace function public.update_loan(p_loan uuid, p_due_on date, p_note text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.loans set due_on = p_due_on, note = nullif(btrim(coalesce(p_note, '')), ''),
    due_notified = case when p_due_on is distinct from due_on then false else due_notified end
  where id = p_loan and created_by = (select auth.uid());
  if not found then raise exception 'not found'; end if;
end $$;

-- Sil: ekleyen tamamen siler; karşı taraf yalnızca kendinden gizler ("bu kayıt yanlış")
create or replace function public.remove_loan(p_loan uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid());
begin
  delete from public.loans where id = p_loan and created_by = uid;
  if found then return; end if;
  update public.loans set hidden_for = array_append(hidden_for, uid)
  where id = p_loan and (uid = lender_id or uid = borrower_id) and not (uid = any (hidden_for));
end $$;

-- Açılışta: geciken ödünçler için bir kez bildirim (iki tarafa da)
create or replace function public.loan_due_check()
returns int language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  l public.loans;
  n int := 0;
begin
  for l in select * from public.loans where status <> 'returned' and not due_notified and due_on < current_date
           and (lender_id = uid or borrower_id = uid) and not (uid = any (hidden_for)) for update loop
    update public.loans set due_notified = true where id = l.id;
    if l.lender_id is not null and not (l.lender_id = any (l.hidden_for)) then
      insert into public.notifications (user_id, actor_id, kind, loan_id) values (l.lender_id, coalesce(l.borrower_id, l.lender_id), 'loan_due', l.id);
    end if;
    if l.borrower_id is not null and not (l.borrower_id = any (l.hidden_for)) then
      insert into public.notifications (user_id, actor_id, kind, loan_id) values (l.borrower_id, coalesce(l.lender_id, l.borrower_id), 'loan_due', l.id);
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;

revoke all on function public.add_loan(uuid, text, uuid, text, date, date, text), public.loan_returned(uuid),
  public.update_loan(uuid, date, text), public.remove_loan(uuid), public.loan_due_check() from public, anon;
grant execute on function public.add_loan(uuid, text, uuid, text, date, date, text), public.loan_returned(uuid),
  public.update_loan(uuid, date, text), public.remove_loan(uuid), public.loan_due_check() to authenticated;
