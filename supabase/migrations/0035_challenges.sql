-- Arkadaşlarla yarışmalar + takip ettiklerim arasında aylık sıralama
-- * Ölçütler: sayfa, kitap, izlenen film/dizi, bölüm, okuma süresi (yalnızca sayaçla tutulan)
-- * Puanlar okuma günlüğünden / bitirme anından / oturumlardan sunucuda hesaplanır (elle yazılamaz)
-- * Bitince kazanan(lar) bildirim + başarım alır; en az 2 katılımcılı ve 7+ gün süren yarışmada 150 puan
--   (ayda en fazla 4 yarışma ödülü)
-- Eski sürümler bu tablolara dokunmaz; yeni bildirim türleri eski sürümde düz metin görünür.

alter type public.notification_kind add value if not exists 'challenge_invite';
alter type public.notification_kind add value if not exists 'challenge_joined';
alter type public.notification_kind add value if not exists 'challenge_won';

create table if not exists public.challenges (
  id           uuid primary key default gen_random_uuid(),
  creator_id   uuid not null references public.profiles (id) on delete cascade,
  title        text not null check (char_length(btrim(title)) between 1 and 80),
  metric       text not null check (metric in ('pages', 'books', 'watched', 'episodes', 'minutes')),
  starts_at    timestamptz not null,
  ends_at      timestamptz not null,
  created_at   timestamptz not null default now(),
  finalized_at timestamptz,
  winner_ids   uuid[],
  check (ends_at > starts_at and ends_at - starts_at <= interval '366 days')
);
create index if not exists challenges_creator on public.challenges (creator_id);
create index if not exists challenges_open on public.challenges (ends_at) where finalized_at is null;

create table if not exists public.challenge_members (
  challenge_id uuid not null references public.challenges (id) on delete cascade,
  user_id      uuid not null references public.profiles (id) on delete cascade,
  status       text not null check (status in ('invited', 'joined', 'declined')),
  invited_by   uuid references public.profiles (id) on delete set null,
  created_at   timestamptz not null default now(),
  joined_at    timestamptz,
  primary key (challenge_id, user_id)
);
create index if not exists challenge_members_user on public.challenge_members (user_id, status);
create index if not exists challenge_members_invited_by on public.challenge_members (invited_by);

alter table public.notifications add column if not exists challenge_id uuid references public.challenges (id) on delete cascade;
create index if not exists notifications_challenge on public.notifications (challenge_id) where challenge_id is not null;

alter table public.challenges enable row level security;
alter table public.challenge_members enable row level security;

create or replace function public.is_challenge_member(ch uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.challenge_members m where m.challenge_id = ch and m.user_id = (select auth.uid()) and m.status <> 'declined')
$$;
revoke all on function public.is_challenge_member(uuid) from public, anon;
grant execute on function public.is_challenge_member(uuid) to authenticated;

create policy challenges_select on public.challenges for select to authenticated using (public.is_challenge_member(id));
create policy challenge_members_select on public.challenge_members for select to authenticated using (public.is_challenge_member(challenge_id));
grant select on public.challenges, public.challenge_members to authenticated;
-- Yazma yalnızca aşağıdaki fonksiyonlarla

-- Puan: kişinin [başlangıç, bitiş) aralığındaki etkinliği
create or replace function public.challenge_score(uid uuid, p_metric text, p_from timestamptz, p_to timestamptz)
returns int language sql stable security definer set search_path = '' as $$
  select case p_metric
    when 'pages' then (select coalesce(sum(amount), 0) from public.reading_log where user_id = uid and unit = 'page' and created_at >= p_from and created_at < p_to)
    when 'episodes' then (select coalesce(sum(amount), 0) from public.reading_log where user_id = uid and unit = 'episode' and created_at >= p_from and created_at < p_to)
    when 'minutes' then (select coalesce(sum(minutes), 0) from public.reading_sessions where user_id = uid and not manual and ended_at is not null and started_at >= p_from and started_at < p_to)
    when 'books' then (select count(*) from public.library_entries e join public.works w on w.id = e.work_id
                       where e.user_id = uid and w.type = 'book' and e.status = 'completed' and e.completed_at >= p_from and e.completed_at < p_to)
    when 'watched' then (select count(*) from public.library_entries e join public.works w on w.id = e.work_id
                         where e.user_id = uid and w.type <> 'book' and e.status = 'completed' and e.completed_at >= p_from and e.completed_at < p_to)
  end::int
$$;
revoke all on function public.challenge_score(uuid, text, timestamptz, timestamptz) from public, anon, authenticated;

-- Davet edilebilecekler: karşılıklı takipleştiğim, engelleşmediğim kişiler
create or replace function public.challenge_invite_ok(inviter uuid, invitee uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select inviter <> invitee and public.mutual_follow(inviter, invitee) and not public.is_blocked(inviter, invitee)
$$;
revoke all on function public.challenge_invite_ok(uuid, uuid) from public, anon, authenticated;

create or replace function public.create_challenge(p_title text, p_metric text, p_starts timestamptz, p_ends timestamptz, p_invitees uuid[])
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  cid uuid;
  u uuid;
begin
  if uid is null then raise exception 'not authenticated'; end if;
  if p_starts < now() - interval '1 day' then raise exception 'start in past'; end if;
  if coalesce(array_length(p_invitees, 1), 0) > 19 then raise exception 'too many members'; end if;
  if (select count(*) from public.challenges c where c.creator_id = uid and c.created_at > now() - interval '1 day') >= 10 then
    raise exception 'rate limit exceeded';
  end if;
  insert into public.challenges (creator_id, title, metric, starts_at, ends_at)
  values (uid, btrim(p_title), p_metric, p_starts, p_ends) returning id into cid;
  insert into public.challenge_members (challenge_id, user_id, status, joined_at) values (cid, uid, 'joined', now());
  foreach u in array (select coalesce(array_agg(distinct x), '{}') from unnest(p_invitees) x where x is not null) loop
    if public.challenge_invite_ok(uid, u) then
      insert into public.challenge_members (challenge_id, user_id, status, invited_by) values (cid, u, 'invited', uid)
      on conflict do nothing;
      insert into public.notifications (user_id, actor_id, kind, challenge_id) values (u, uid, 'challenge_invite', cid);
    end if;
  end loop;
  return cid;
end $$;

-- Katılan herkes kendi arkadaşlarını davet edebilir (en fazla 20 kişi)
create or replace function public.invite_to_challenge(p_challenge uuid, p_invitees uuid[])
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  c public.challenges;
  u uuid;
begin
  select * into c from public.challenges where id = p_challenge;
  if not found or c.finalized_at is not null or c.ends_at <= now() then raise exception 'challenge closed'; end if;
  if not exists (select 1 from public.challenge_members where challenge_id = p_challenge and user_id = uid and status = 'joined') then
    raise exception 'not a member';
  end if;
  foreach u in array coalesce(p_invitees, '{}') loop
    if (select count(*) from public.challenge_members where challenge_id = p_challenge) >= 20 then raise exception 'too many members'; end if;
    if public.challenge_invite_ok(uid, u) and not exists (select 1 from public.challenge_members where challenge_id = p_challenge and user_id = u) then
      insert into public.challenge_members (challenge_id, user_id, status, invited_by) values (p_challenge, u, 'invited', uid);
      insert into public.notifications (user_id, actor_id, kind, challenge_id) values (u, uid, 'challenge_invite', p_challenge);
    end if;
  end loop;
end $$;

create or replace function public.answer_challenge(p_challenge uuid, p_accept boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  m public.challenge_members;
begin
  select * into m from public.challenge_members where challenge_id = p_challenge and user_id = uid;
  if not found or m.status <> 'invited' then raise exception 'no invitation'; end if;
  if p_accept and exists (select 1 from public.challenges where id = p_challenge and (finalized_at is not null or ends_at <= now())) then
    raise exception 'challenge closed';
  end if;
  update public.challenge_members set status = case when p_accept then 'joined' else 'declined' end,
    joined_at = case when p_accept then now() end
  where challenge_id = p_challenge and user_id = uid;
  if p_accept and m.invited_by is not null then
    insert into public.notifications (user_id, actor_id, kind, challenge_id) values (m.invited_by, uid, 'challenge_joined', p_challenge);
  end if;
end $$;

-- Ayrıl (kurucu ayrılırsa ve kimse kalmazsa yarışma silinir)
create or replace function public.leave_challenge(p_challenge uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid());
begin
  delete from public.challenge_members where challenge_id = p_challenge and user_id = uid;
  if not exists (select 1 from public.challenge_members where challenge_id = p_challenge and status = 'joined') then
    delete from public.challenges where id = p_challenge;
  end if;
end $$;

-- Bitmiş yarışmayı sonuçlandır (ilk bakan tetikler): kazanan(lar), bildirim, puan
create or replace function public.finalize_challenge(p_challenge uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  c public.challenges;
  best int;
  winners uuid[];
  joined int;
  u uuid;
begin
  select * into c from public.challenges where id = p_challenge for update;
  if not found or c.finalized_at is not null or c.ends_at > now() then return; end if;
  select count(*) into joined from public.challenge_members where challenge_id = c.id and status = 'joined';
  select max(public.challenge_score(m.user_id, c.metric, c.starts_at, c.ends_at)) into best
  from public.challenge_members m where m.challenge_id = c.id and m.status = 'joined';
  if coalesce(best, 0) > 0 and joined >= 2 then
    select array_agg(m.user_id) into winners from public.challenge_members m
    where m.challenge_id = c.id and m.status = 'joined' and public.challenge_score(m.user_id, c.metric, c.starts_at, c.ends_at) = best;
  end if;
  update public.challenges set finalized_at = now(), winner_ids = coalesce(winners, '{}') where id = c.id;
  foreach u in array coalesce(winners, '{}') loop
    insert into public.notifications (user_id, actor_id, kind, challenge_id) values (u, u, 'challenge_won', c.id);
    if c.ends_at - c.starts_at >= interval '7 days'
       and (select count(*) from public.point_events where user_id = u and kind = 'challenge' and created_at > date_trunc('month', now())) < 4 then
      insert into public.point_events (user_id, kind, amount) values (u, 'challenge', 150);
    end if;
  end loop;
end $$;
revoke all on function public.finalize_challenge(uuid) from public, anon, authenticated;

alter table public.point_events drop constraint if exists point_events_kind_check;
alter table public.point_events add constraint point_events_kind_check check (kind in ('review', 'purchase', 'gift', 'challenge'));

-- Sıralama tablosu (üyeler görür); bitmişse önce sonuçlandırır
create or replace function public.challenge_board(p_challenge uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  c public.challenges;
begin
  if not public.is_challenge_member(p_challenge) then return null; end if;
  perform public.finalize_challenge(p_challenge);
  select * into c from public.challenges where id = p_challenge;
  return jsonb_build_object(
    'challenge', to_jsonb(c),
    'my_status', (select status from public.challenge_members where challenge_id = c.id and user_id = (select auth.uid())),
    'members', (select coalesce(jsonb_agg(x order by (x->>'joined')::boolean desc, (x->>'score')::int desc, x->>'display_name'), '[]') from (
      select jsonb_build_object('id', p.id, 'username', p.username, 'display_name', p.display_name, 'avatar_url', p.avatar_url,
               'status', m.status, 'joined', m.status = 'joined',
               'score', case when m.status = 'joined' then public.challenge_score(m.user_id, c.metric, c.starts_at, least(c.ends_at, now())) else 0 end,
               'winner', p.id = any (coalesce(c.winner_ids, '{}'))) x
      from public.challenge_members m join public.profiles p on p.id = m.user_id
      where m.challenge_id = c.id and m.status <> 'declined' and not public.blocked_with(m.user_id)) z)
  );
end $$;

-- Yarışmalarım (davetler dahil); bitenleri sonuçlandırır
create or replace function public.my_challenges()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  r record;
begin
  for r in select c.id from public.challenges c join public.challenge_members m on m.challenge_id = c.id and m.user_id = uid
           where c.finalized_at is null and c.ends_at <= now() loop
    perform public.finalize_challenge(r.id);
  end loop;
  return (select coalesce(jsonb_agg(j order by (j->>'ends_at') desc), '[]') from (
    select jsonb_build_object('id', c.id, 'title', c.title, 'metric', c.metric, 'starts_at', c.starts_at, 'ends_at', c.ends_at,
             'finalized_at', c.finalized_at, 'my_status', m.status, 'creator_id', c.creator_id,
             'i_won', uid = any (coalesce(c.winner_ids, '{}')),
             'members', (select count(*) from public.challenge_members x where x.challenge_id = c.id and x.status = 'joined'),
             'my_score', public.challenge_score(uid, c.metric, c.starts_at, least(c.ends_at, now())),
             'my_rank', (select 1 + count(*) from public.challenge_members x where x.challenge_id = c.id and x.status = 'joined'
                          and public.challenge_score(x.user_id, c.metric, c.starts_at, least(c.ends_at, now()))
                              > public.challenge_score(uid, c.metric, c.starts_at, least(c.ends_at, now())))) j
    from public.challenges c join public.challenge_members m on m.challenge_id = c.id and m.user_id = uid
    where m.status <> 'declined' order by c.ends_at desc limit 100) z);
end $$;

-- Aylık sıralama: ben + takip ettiklerim (profilini görebildiklerim), en fazla 50 kişi
create or replace function public.monthly_leaderboard(p_metric text, p_month date default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  m0 timestamptz := date_trunc('month', coalesce(p_month, now()::date)::timestamptz);
  m1 timestamptz := date_trunc('month', coalesce(p_month, now()::date)::timestamptz) + interval '1 month';
begin
  if p_metric not in ('pages', 'books', 'watched', 'episodes', 'minutes') then raise exception 'bad metric'; end if;
  return (select coalesce(jsonb_agg(x order by (x->>'score')::int desc, x->>'display_name'), '[]') from (
    select jsonb_build_object('id', p.id, 'username', p.username, 'display_name', p.display_name, 'avatar_url', p.avatar_url,
             'me', p.id = uid, 'score', public.challenge_score(p.id, p_metric, m0, m1)) x
    from public.profiles p
    where p.id = uid or (p.id in (select following_id from public.follows where follower_id = uid and status = 'accepted')
                         and public.can_view_user(p.id))
    limit 51) z);
end $$;

revoke all on function public.create_challenge(text, text, timestamptz, timestamptz, uuid[]), public.invite_to_challenge(uuid, uuid[]),
  public.answer_challenge(uuid, boolean), public.leave_challenge(uuid), public.challenge_board(uuid), public.my_challenges(),
  public.monthly_leaderboard(text, date) from public, anon;
grant execute on function public.create_challenge(text, text, timestamptz, timestamptz, uuid[]), public.invite_to_challenge(uuid, uuid[]),
  public.answer_challenge(uuid, boolean), public.leave_challenge(uuid), public.challenge_board(uuid), public.my_challenges(),
  public.monthly_leaderboard(text, date) to authenticated;

-- Başarımlar: yarışma kazanmak (check_achievements ile kutlama + akışta paylaşma)
do $$
begin
  if to_regprocedure('public.achievement_metrics_base(uuid)') is null then
    alter function public.achievement_metrics(uuid) rename to achievement_metrics_base;
  end if;
end $$;
create or replace function public.achievement_metrics(uid uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select public.achievement_metrics_base(uid) || jsonb_build_object(
    'challenge_wins', (select count(*) from public.challenges c where uid = any (coalesce(c.winner_ids, '{}'))),
    'reading_minutes', (select coalesce(sum(minutes), 0) from public.reading_sessions s where s.user_id = uid and not s.manual and s.ended_at is not null)
  )
$$;
revoke all on function public.achievement_metrics(uuid) from public, anon, authenticated;
revoke all on function public.achievement_metrics_base(uuid) from public, anon, authenticated;

insert into public.achievements (id, category, tier, hidden, icon, metric, target, sort) values
  ('challenge_win_1', 'social', 'silver', false, '🏆', 'challenge_wins', 1, 400),
  ('challenge_win_5', 'social', 'gold', false, '🥇', 'challenge_wins', 5, 401),
  ('reading_hours_10', 'milestone', 'bronze', false, '⏱️', 'reading_minutes', 600, 402),
  ('reading_hours_100', 'milestone', 'gold', false, '⌛', 'reading_minutes', 6000, 403)
on conflict (id) do nothing;
