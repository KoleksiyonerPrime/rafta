-- =====================================================================
-- Adım 7: Başarımlar - kilometre taşları, dil ve kültür, gizli ve sosyal.
-- İlerleme her zaman gerçek veriden sunucuda hesaplanır (hile yapılamaz).
-- =====================================================================

create type public.achievement_category as enum ('milestone', 'culture', 'secret', 'social');
create type public.achievement_tier     as enum ('bronze', 'silver', 'gold', 'legendary');

create table public.achievements (
  id       text primary key,                 -- adı/açıklaması uygulamadaki çevirilerde: achievements.<id>
  category public.achievement_category not null,
  tier     public.achievement_tier not null,
  hidden   boolean not null default false,   -- kazanılana kadar "???"
  icon     text not null,
  metric   text not null,                    -- achievement_metrics() anahtarı
  target   int not null check (target > 0),
  sort     int not null
);

create table public.user_achievements (
  user_id        uuid not null references public.profiles (id) on delete cascade,
  achievement_id text not null references public.achievements (id) on delete cascade,
  earned_at      timestamptz not null default now(),
  primary key (user_id, achievement_id)
);
create index user_achievements_achievement on public.user_achievements (achievement_id);

alter table public.achievements      enable row level security;
alter table public.user_achievements enable row level security;
create policy achievements_select on public.achievements for select to authenticated using (true);
create policy user_achievements_select on public.user_achievements for select to authenticated
  using (public.can_view_user(user_id));
-- Ekleme sadece check_achievements() üzerinden (security definer)

insert into public.achievements (id, category, tier, hidden, icon, metric, target, sort) values
  -- Kilometre taşları
  ('books_1',          'milestone', 'bronze',    false, '📖', 'books',              1,      10),
  ('books_10',         'milestone', 'bronze',    false, '📚', 'books',              10,     11),
  ('books_50',         'milestone', 'silver',    false, '🏛️', 'books',              50,     12),
  ('books_100',        'milestone', 'gold',      false, '👑', 'books',              100,    13),
  ('books_500',        'milestone', 'legendary', false, '🐉', 'books',              500,    14),
  ('movies_10',        'milestone', 'bronze',    false, '🎬', 'movies',             10,     20),
  ('movies_100',       'milestone', 'silver',    false, '🍿', 'movies',             100,    21),
  ('movies_500',       'milestone', 'gold',      false, '🎞️', 'movies',             500,    22),
  ('series_1',         'milestone', 'bronze',    false, '📺', 'series',             1,      30),
  ('series_10',        'milestone', 'silver',    false, '🛋️', 'series',             10,     31),
  ('series_50',        'milestone', 'gold',      false, '🌌', 'series',             50,     32),
  ('pages_10k',        'milestone', 'silver',    false, '📜', 'pages',              10000,  40),
  ('pages_100k',       'milestone', 'legendary', false, '🗻', 'pages',              100000, 41),
  ('goal_reached',     'milestone', 'silver',    false, '🎯', 'goals_reached',      1,      50),
  ('all_types',        'milestone', 'bronze',    false, '🎭', 'types_done',         3,      51),
  ('shelves_5',        'milestone', 'bronze',    false, '🗄️', 'shelves',            5,      52),
  ('showcase',         'milestone', 'bronze',    false, '🖼️', 'favorites',          4,      53),
  ('rated_100',        'milestone', 'silver',    false, '⭐', 'rated',              100,    54),
  -- Dil ve kültür
  ('langs_3',          'culture',   'bronze',    false, '🧭', 'langs',              3,      100),
  ('langs_5',          'culture',   'silver',    false, '🗼', 'langs',              5,      101),
  ('langs_10',         'culture',   'gold',      false, '🌍', 'langs',              10,     102),
  ('translated_10',    'culture',   'silver',    false, '🪶', 'translated',         10,     103),
  ('original_foreign', 'culture',   'bronze',    false, '🔤', 'original_foreign',   1,      104),
  ('persian_5',        'culture',   'silver',    false, '🌹', 'persian',            5,      105),
  ('turkish_10',       'culture',   'bronze',    false, '🧿', 'turkish',            10,     106),
  ('classics_10',      'culture',   'silver',    false, '🏺', 'classics',           10,     107),
  ('catalog_1',        'culture',   'bronze',    false, '✍️', 'manual_works',       1,      108),
  ('catalog_10',       'culture',   'silver',    false, '🗃️', 'manual_works',       10,     109),
  -- Gizli ve eğlenceli
  ('night_owl',        'secret',    'silver',    true,  '🦉', 'night_owl',          1,      200),
  ('early_bird',       'secret',    'bronze',    true,  '🐓', 'early_bird',         1,      201),
  ('brick',            'secret',    'gold',      true,  '🧱', 'brick',              1,      202),
  ('deja_vu',          'secret',    'silver',    true,  '🔁', 'max_rereads',        3,      203),
  ('harsh_critic',     'secret',    'silver',    true,  '🍅', 'harsh',              10,     204),
  ('perfect_ten',      'secret',    'bronze',    true,  '💯', 'perfect',            10,     205),
  ('quitter',          'secret',    'bronze',    true,  '🏳️', 'dropped',            5,      206),
  ('dreamer',          'secret',    'silver',    true,  '☁️', 'planned',            100,    207),
  ('spoiler_ninja',    'secret',    'bronze',    true,  '🥷', 'spoilers',           1,      208),
  ('time_traveler',    'secret',    'silver',    true,  '⏳', 'ancient',            1,      209),
  ('binge_day',        'secret',    'gold',      true,  '🌀', 'binge_day',          3,      210),
  ('endless_story',    'secret',    'gold',      true,  '♾️', 'endless',            1,      211),
  ('icebreaker',       'secret',    'silver',    true,  '🧊', 'icebreaker',         1,      212),
  ('short_sweet',      'secret',    'bronze',    true,  '🍬', 'short_books',        5,      213),
  -- Sosyal
  ('first_review',     'social',    'bronze',    false, '🖋️', 'reviews',            1,      300),
  ('critic_25',        'social',    'silver',    false, '🧐', 'reviews',            25,     301),
  ('first_post',       'social',    'bronze',    false, '👋', 'posts',              1,      302),
  ('quoter_10',        'social',    'silver',    false, '❝',  'quotes',             10,     303),
  ('pollster',         'social',    'bronze',    false, '🗳️', 'polls',              1,      304),
  ('beloved_100',      'social',    'silver',    false, '💖', 'reactions_received', 100,    305),
  ('viral',            'social',    'gold',      false, '🚀', 'viral',              50,     306),
  ('commenter_50',     'social',    'silver',    false, '💬', 'comments',           50,     307),
  ('followers_10',     'social',    'bronze',    false, '🤝', 'followers',          10,     308),
  ('followers_100',    'social',    'gold',      false, '🧲', 'followers',          100,    309),
  ('book_club',        'social',    'bronze',    false, '☕', 'groups_created',     1,      310),
  ('debater_50',       'social',    'silver',    false, '🎙️', 'room_messages',      50,     311);

-- ---------------------------------------------------------------------
-- "Gece Kuşu" gibi saate bağlı başarımlar için: kullanıcının saat dilimi
-- ve bir eserin tam olarak ne zaman bitirildiği
-- ---------------------------------------------------------------------
alter table public.profiles add column timezone text;

create or replace function public.profiles_validate_timezone()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.timezone is not null then
    begin
      perform now() at time zone new.timezone;
    exception when others then
      new.timezone := null;   -- geçersiz saat dilimi sessizce yok sayılır
    end;
  end if;
  return new;
end $$;
create trigger profiles_validate_timezone before insert or update of timezone on public.profiles
  for each row execute function public.profiles_validate_timezone();

alter table public.library_entries add column completed_at timestamptz;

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
  if tg_op = 'UPDATE' then new.updated_at := now(); end if;
  return new;
end $$;

-- ---------------------------------------------------------------------
-- Ölçümler: bir kullanıcının tüm başarım sayaçları tek sorguda
-- ---------------------------------------------------------------------
create or replace function public.achievement_metrics(uid uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  with e as (
    select e.status, e.rating, e.review, e.review_spoiler, e.times_completed, e.read_language, e.finished_at, e.completed_at,
           w.type, w.page_count, w.episode_count, w.original_language, w.year
    from public.library_entries e join public.works w on w.id = e.work_id
    where e.user_id = uid
  ),
  d as (select * from e where status = 'completed'),
  p as (select coalesce(timezone, 'UTC') as tz, locale from public.profiles where id = uid)
  select jsonb_build_object(
    'books',      (select count(*) from d where type = 'book'),
    'movies',     (select count(*) from d where type = 'movie'),
    'series',     (select count(*) from d where type = 'series'),
    'pages',      (select coalesce(sum(page_count), 0) from d where type = 'book'),
    'types_done', (select count(distinct type) from d),
    'shelves',    (select count(*) from public.shelves where user_id = uid),
    'favorites',  (select count(*) from public.profile_favorites where user_id = uid),
    'rated',      (select count(*) from e where rating is not null),
    'goals_reached', (select count(*) from public.yearly_goals g where g.user_id = uid
                        and g.target <= (select count(*) from d where d.type = g.work_type and extract(year from d.finished_at) = g.year)),
    'langs',      (select count(distinct original_language) from d),
    'translated', (select count(*) from d where type = 'book' and read_language is not null
                     and original_language is not null and read_language <> original_language),
    'original_foreign', (select count(*) from d, p where d.type = 'book' and d.original_language is not null
                           and d.original_language <> p.locale
                           and (d.read_language is null or d.read_language = d.original_language)),
    'persian',    (select count(*) from d where original_language = 'fa'),
    'turkish',    (select count(*) from d where original_language = 'tr'),
    'classics',   (select count(*) from d where year <= extract(year from now()) - 100),
    'manual_works', (select count(*) from public.works where created_by = uid and source = 'manual'),
    'night_owl',  (select count(*) from d, p where completed_at is not null and extract(hour from completed_at at time zone p.tz) < 5),
    'early_bird', (select count(*) from d, p where completed_at is not null and extract(hour from completed_at at time zone p.tz) between 5 and 6),
    'brick',      (select count(*) from d where type = 'book' and page_count >= 1000),
    'max_rereads', (select coalesce(max(times_completed), 0) from e),
    'harsh',      (select count(*) from e where rating <= 3),
    'perfect',    (select count(*) from e where rating = 10),
    'dropped',    (select count(*) from e where status = 'dropped'),
    'planned',    (select count(*) from e where status = 'planned'),
    'spoilers',   (select count(*) from e where review_spoiler or review ~ '\|\|.+\|\|'),
    'ancient',    (select count(*) from d where year < 1800),
    'binge_day',  (select coalesce(max(c), 0) from (select count(*) as c from d where finished_at is not null group by finished_at) x),
    'endless',    (select count(*) from d where type = 'series' and episode_count >= 100),
    'short_books', (select count(*) from d where type = 'book' and page_count < 150),
    'reviews',    (select count(*) from e where char_length(review) >= 100),
    'posts',      (select count(*) from public.posts where author_id = uid and not (repost_of is not null and body is null)),
    'quotes',     (select count(*) from public.posts where author_id = uid and quote_text is not null),
    'polls',      (select count(*) from public.posts p2 where p2.author_id = uid and exists (select 1 from public.poll_options o where o.post_id = p2.id)),
    'reactions_received', (select count(*) from public.post_reactions r join public.posts p3 on p3.id = r.post_id
                             where p3.author_id = uid and r.user_id <> uid),
    'viral',      (select coalesce(max(c), 0) from (select count(*) as c from public.post_reactions r join public.posts p4 on p4.id = r.post_id
                                                     where p4.author_id = uid and r.user_id <> uid group by r.post_id) x),
    'comments',   (select count(*) from public.post_comments where author_id = uid),
    'followers',  (select count(*) from public.follows where following_id = uid and status = 'accepted'),
    'groups_created', (select count(*) from public.conversations where created_by = uid and kind = 'group'),
    'room_messages',  (select count(*) from public.messages m join public.conversations c on c.id = m.conversation_id
                         where m.sender_id = uid and c.kind = 'room' and m.deleted_at is null),
    'icebreaker', (select count(*) from public.conversations c where c.kind = 'room'
                     and (select m.sender_id from public.messages m where m.conversation_id = c.id order by m.created_at limit 1) = uid)
  );
$$;
revoke execute on function public.achievement_metrics(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Bildirim ve paylaşım
-- ---------------------------------------------------------------------
alter type public.notification_kind add value 'achievement';
alter table public.notifications add column achievement_id text references public.achievements (id) on delete cascade;

alter table public.posts add column achievement_id text references public.achievements (id) on delete set null;
alter table public.posts drop constraint posts_has_content;
alter table public.posts add constraint posts_has_content
  check (body is not null or work_id is not null or repost_of is not null or quote_text is not null or achievement_id is not null);

-- Sadece kazanılmış başarım paylaşılabilir
create or replace function public.posts_check_achievement()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.achievement_id is not null and not exists (
    select 1 from public.user_achievements where user_id = new.author_id and achievement_id = new.achievement_id) then
    raise exception 'achievement not earned';
  end if;
  return new;
end $$;
create trigger posts_check_achievement before insert on public.posts
  for each row execute function public.posts_check_achievement();

-- ---------------------------------------------------------------------
-- Kontrol: yeni kazanılanları kaydet, bildirim oluştur, döndür (kutlama için)
-- ---------------------------------------------------------------------
create or replace function public.check_achievements()
returns setof jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  m jsonb;
  total numeric;
begin
  if uid is null then return; end if;
  m := public.achievement_metrics(uid);
  total := greatest((select count(*) from public.profiles where onboarded), 1);
  return query
  with earned as (
    insert into public.user_achievements (user_id, achievement_id)
    select uid, a.id from public.achievements a
    where coalesce((m ->> a.metric)::numeric, 0) >= a.target
    on conflict do nothing
    returning achievement_id, earned_at
  ),
  notified as (
    insert into public.notifications (user_id, actor_id, kind, achievement_id)
    select uid, uid, 'achievement'::public.notification_kind, achievement_id from earned
    returning achievement_id
  )
  select jsonb_build_object('id', a.id, 'tier', a.tier, 'icon', a.icon, 'category', a.category, 'hidden', a.hidden,
           'earned_at', e.earned_at,
           'rarity', round(100.0 * ((select count(*) from public.user_achievements u where u.achievement_id = a.id) + 1) / total, 1))
  from earned e join public.achievements a on a.id = e.achievement_id
  order by a.sort;
end $$;

-- Profilde gösterilecek liste: kazanılanlar, ilerleme (gizlilere ilerleme yok) ve nadirlik
create or replace function public.achievements_for(target_user uuid)
returns setof jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  m jsonb;
  total numeric;
begin
  if not public.can_view_user(target_user) then return; end if;
  m := public.achievement_metrics(target_user);
  total := greatest((select count(*) from public.profiles where onboarded), 1);
  return query
  select jsonb_build_object(
    'id', a.id, 'category', a.category, 'tier', a.tier, 'hidden', a.hidden, 'icon', a.icon,
    'target', a.target,
    'earned_at', u.earned_at,
    'progress', case when u.earned_at is null and a.hidden then null
                     else least(coalesce((m ->> a.metric)::numeric, 0), a.target) end,
    'rarity', round(100.0 * (select count(*) from public.user_achievements x where x.achievement_id = a.id) / total, 1))
  from public.achievements a
  left join public.user_achievements u on u.achievement_id = a.id and u.user_id = target_user
  order by a.sort;
end $$;

-- Akış ve bildirimler başarımı göstersin
create or replace function public.post_json(p public.posts)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', p.id,
    'body', p.body,
    'created_at', p.created_at,
    'quote_text', p.quote_text,
    'quote_page', p.quote_page,
    'repost_of', p.repost_of,
    'achievement', (select jsonb_build_object('id', a.id, 'tier', a.tier, 'icon', a.icon, 'category', a.category,
                      'rarity', round(100.0 * (select count(*) from public.user_achievements x where x.achievement_id = a.id)
                                      / greatest((select count(*) from public.profiles where onboarded), 1), 1))
                    from public.achievements a where a.id = p.achievement_id),
    'author', (select jsonb_build_object('id', a.id, 'username', a.username, 'display_name', a.display_name,
                                         'avatar_url', a.avatar_url, 'is_private', a.is_private)
               from public.profiles a where a.id = p.author_id),
    'work', (select to_jsonb(w) - 'search_text' from public.works w where w.id = p.work_id),
    'entry', (select jsonb_build_object('status', e.status, 'rating', e.rating)
              from public.library_entries e where e.id = p.entry_id),
    'reactions', coalesce((select jsonb_object_agg(x.emoji, x.c)
                           from (select r.emoji, count(*) as c from public.post_reactions r
                                 where r.post_id = p.id group by r.emoji) x), '{}'::jsonb),
    'my_reaction', (select r.emoji from public.post_reactions r where r.post_id = p.id and r.user_id = auth.uid()),
    'comment_count', (select count(*) from public.post_comments c where c.post_id = p.id),
    'repost_count', (select count(*) from public.posts r where r.repost_of = p.id),
    'reposted_by_me', exists (select 1 from public.posts r where r.repost_of = p.id and r.author_id = auth.uid() and r.body is null),
    'poll', case when exists (select 1 from public.poll_options o where o.post_id = p.id) then jsonb_build_object(
      'ends_at', p.poll_ends_at,
      'my_vote', (select v.option_id from public.poll_votes v where v.post_id = p.id and v.user_id = auth.uid()),
      'options', (select jsonb_agg(jsonb_build_object('id', o.id, 'label', o.label,
                                   'votes', (select count(*) from public.poll_votes v where v.option_id = o.id))
                                   order by o.position)
                  from public.poll_options o where o.post_id = p.id)) end
  );
$$;

create or replace function public.create_post(
  body text default null,
  work_id uuid default null,
  quote_text text default null,
  quote_page int default null,
  repost_of uuid default null,
  poll_options text[] default null,
  poll_hours int default null,
  achievement_id text default null
) returns uuid language plpgsql set search_path = '' as $$
declare
  pid uuid;
  i int;
  opts text[] := array(select btrim(o) from unnest(coalesce(poll_options, '{}')) o where btrim(o) <> '');
begin
  if cardinality(opts) = 1 or cardinality(opts) > 4 then raise exception 'a poll needs 2-4 options'; end if;
  insert into public.posts (body, work_id, quote_text, quote_page, repost_of, poll_ends_at, achievement_id)
  values (nullif(btrim(body), ''), work_id, nullif(btrim(quote_text), ''), quote_page, repost_of,
          case when cardinality(opts) >= 2 then now() + make_interval(hours => least(greatest(coalesce(poll_hours, 24), 1), 24 * 14)) end,
          create_post.achievement_id)
  returning id into pid;
  for i in 1 .. cardinality(opts) loop
    insert into public.poll_options (post_id, position, label) values (pid, i, left(opts[i], 100));
  end loop;
  return pid;
end $$;
drop function public.create_post(text, uuid, text, int, uuid, text[], int);
