-- =====================================================================
-- Yazarlık: kullanıcılar kısa hikâye ya da bölüm bölüm kitap yazar.
--   - Taslaklar sadece yazara görünür; yayınlanınca herkes (gizli hesapta
--     takipçiler) okuyabilir.
--   - Kitapta her bölüm ayrı yayınlanır; ilk bölüm yayınlanınca kitap görünür.
--   - Okurlar beğenir, bölümlere yorum yapar, eseri takip eder (yeni bölüm bildirimi).
--   - Yazar eserinin haklarını seçer (Tüm hakları saklı / Creative Commons / CC0).
--   - Yayınlanan eser katalogda kitap olarak açılır (source = 'rafta'):
--     okurlar kütüphanesine ekleyip puanlayabilir; okuduğu bölüm ilerlemeye yazılır.
-- Yayınlama, bölüm ekleme ve okuma ilerlemesi yalnızca aşağıdaki fonksiyonlarla.
-- =====================================================================

alter type public.work_source add value if not exists 'rafta';
alter type public.notification_kind add value if not exists 'writing_like';
alter type public.notification_kind add value if not exists 'writing_comment';
alter type public.notification_kind add value if not exists 'new_chapter';

create or replace function public.valid_tags(t text[])
returns boolean language sql immutable set search_path = '' as $$
  select coalesce(cardinality(t), 0) <= 10
     and not exists (select 1 from unnest(t) x where char_length(btrim(x)) not between 1 and 30);
$$;

create table public.writings (
  id           uuid primary key default gen_random_uuid(),
  author_id    uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  kind         text not null check (kind in ('story', 'book')),
  title        text not null check (char_length(btrim(title)) between 1 and 200),
  summary      text check (char_length(summary) <= 3000),
  cover_url    text check (public.is_allowed_image_url(cover_url)),
  language     text not null default 'tr' check (language ~ '^[a-z]{2,3}$'),
  genre        text check (genre in ('fantasy', 'scifi', 'romance', 'mystery', 'thriller', 'horror', 'literary', 'historical',
                                     'adventure', 'humor', 'drama', 'poetry', 'fanfiction', 'children', 'young_adult', 'nonfiction', 'other')),
  tags         text[] not null default '{}' check (public.valid_tags(tags)),
  mature       boolean not null default false,
  license      text not null default 'all_rights'
               check (license in ('all_rights', 'cc_by', 'cc_by_sa', 'cc_by_nc', 'cc_by_nc_sa', 'cc_by_nd', 'cc_by_nc_nd', 'cc0')),
  completed    boolean not null default false,
  published_at timestamptz,
  work_id      uuid references public.works (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index writings_author on public.writings (author_id, updated_at desc);
create index writings_published on public.writings (published_at desc) where published_at is not null;

create table public.writing_chapters (
  id           uuid primary key default gen_random_uuid(),
  writing_id   uuid not null references public.writings (id) on delete cascade,
  author_id    uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  position     int not null default 0 check (position between 0 and 100000),
  title        text not null default '' check (char_length(title) <= 200),
  body         text not null default '' check (char_length(body) <= 300000),
  words        int not null default 0,
  published_at timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index writing_chapters_writing on public.writing_chapters (writing_id, position);
create index writing_chapters_author_created on public.writing_chapters (author_id, created_at desc);

create table public.writing_likes (
  writing_id uuid not null references public.writings (id) on delete cascade,
  user_id    uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (writing_id, user_id)
);
create index writing_likes_user on public.writing_likes (user_id, created_at desc);

create table public.writing_comments (
  id         uuid primary key default gen_random_uuid(),
  writing_id uuid not null references public.writings (id) on delete cascade,
  chapter_id uuid not null references public.writing_chapters (id) on delete cascade,
  author_id  uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  body       text not null check (char_length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index writing_comments_chapter on public.writing_comments (chapter_id, created_at);
create index writing_comments_author_created on public.writing_comments (author_id, created_at desc);

create table public.writing_follows (
  writing_id uuid not null references public.writings (id) on delete cascade,
  user_id    uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (writing_id, user_id)
);
create index writing_follows_user on public.writing_follows (user_id, created_at desc);

create table public.writing_progress (
  writing_id uuid not null references public.writings (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  chapter_id uuid references public.writing_chapters (id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (writing_id, user_id)
);
create index writing_progress_user on public.writing_progress (user_id, updated_at desc);

alter table public.notifications
  add column if not exists writing_id uuid references public.writings (id) on delete cascade,
  add column if not exists chapter_id uuid references public.writing_chapters (id) on delete cascade;

-- ---------------------------------------------------------------------
-- Tetikleyiciler
-- ---------------------------------------------------------------------
create or replace function public.writings_before_write()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.title := btrim(new.title);
  new.tags := coalesce((select array_agg(distinct lower(btrim(x))) from unnest(new.tags) x where btrim(x) <> ''), '{}');
  if tg_op = 'UPDATE' then new.updated_at := now(); end if;
  return new;
end $$;
create trigger writings_before_write before insert or update on public.writings
  for each row execute function public.writings_before_write();

create or replace function public.writing_chapters_before_write()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.words := case when btrim(new.body) = '' then 0
                    else coalesce(array_length(regexp_split_to_array(btrim(new.body), '\s+'), 1), 0) end;
  if tg_op = 'UPDATE' then new.updated_at := now(); end if;
  return new;
end $$;
create trigger writing_chapters_before_write before insert or update on public.writing_chapters
  for each row execute function public.writing_chapters_before_write();

do $$
declare t text;
begin
  foreach t in array array['writings', 'writing_chapters', 'writing_likes', 'writing_comments', 'writing_follows'] loop
    execute format('create trigger %I before insert or update on public.%I for each row execute function public.force_server_timestamps()',
                   t || '_server_timestamps', t);
  end loop;
end $$;

create trigger writing_chapters_rate_limit before insert on public.writing_chapters
  for each row execute function public.rate_limit('author_id', '60', '1 hour');
create trigger writing_likes_rate_limit before insert on public.writing_likes
  for each row execute function public.rate_limit('user_id', '120', '1 hour');
create trigger writing_comments_rate_limit before insert on public.writing_comments
  for each row execute function public.rate_limit('author_id', '10', '1 minute');
create trigger writing_follows_rate_limit before insert on public.writing_follows
  for each row execute function public.rate_limit('user_id', '60', '1 hour');

-- Yorum hangi esere ait: bölümden alınır (istemci yanlış eser yazamasın)
create or replace function public.writing_comments_set_writing()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  select c.writing_id into new.writing_id from public.writing_chapters c where c.id = new.chapter_id;
  return new;
end $$;
create trigger writing_comments_set_writing before insert on public.writing_comments
  for each row execute function public.writing_comments_set_writing();

-- ---------------------------------------------------------------------
-- Görünürlük
-- ---------------------------------------------------------------------
create or replace function public.can_view_writing(w uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.writings x where x.id = w
                 and (x.author_id = auth.uid() or (x.published_at is not null and public.can_view_user(x.author_id))));
$$;

-- Yayınlanmış ve görülebilir (beğeni, yorum, takip için)
create or replace function public.can_read_writing(w uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.writings x where x.id = w
                 and x.published_at is not null and public.can_view_user(x.author_id));
$$;

alter table public.writings enable row level security;
alter table public.writing_chapters enable row level security;
alter table public.writing_likes enable row level security;
alter table public.writing_comments enable row level security;
alter table public.writing_follows enable row level security;
alter table public.writing_progress enable row level security;

create policy writings_select on public.writings for select to authenticated
  using (author_id = auth.uid() or (published_at is not null and public.can_view_user(author_id)));
create policy writings_update on public.writings for update to authenticated
  using (author_id = auth.uid()) with check (author_id = auth.uid());
create policy writings_delete on public.writings for delete to authenticated
  using (author_id = auth.uid());

create policy writing_chapters_select on public.writing_chapters for select to authenticated
  using (author_id = auth.uid() or (published_at is not null and public.can_read_writing(writing_id)));
create policy writing_chapters_update on public.writing_chapters for update to authenticated
  using (author_id = auth.uid()) with check (author_id = auth.uid());
-- Kısa hikâyenin tek bölümü silinmez (hikâyenin kendisi silinir)
create policy writing_chapters_delete on public.writing_chapters for delete to authenticated
  using (author_id = auth.uid() and exists (select 1 from public.writings x where x.id = writing_id and x.kind = 'book'));

create policy writing_likes_select on public.writing_likes for select to authenticated
  using (public.can_view_writing(writing_id));
create policy writing_likes_insert on public.writing_likes for insert to authenticated
  with check (user_id = auth.uid() and public.can_read_writing(writing_id)
              and not exists (select 1 from public.writings x where x.id = writing_id and x.author_id = auth.uid()));
create policy writing_likes_delete on public.writing_likes for delete to authenticated
  using (user_id = auth.uid());

create policy writing_comments_select on public.writing_comments for select to authenticated
  using (public.can_view_writing(writing_id));
create policy writing_comments_insert on public.writing_comments for insert to authenticated
  with check (author_id = auth.uid()
              and exists (select 1 from public.writing_chapters c where c.id = chapter_id and c.published_at is not null
                          and public.can_read_writing(c.writing_id)));
-- Kendi yorumunu ya da yazar kendi eserindeki yorumu silebilir
create policy writing_comments_delete on public.writing_comments for delete to authenticated
  using (author_id = auth.uid() or exists (select 1 from public.writings x where x.id = writing_id and x.author_id = auth.uid()));

create policy writing_follows_select on public.writing_follows for select to authenticated
  using (user_id = auth.uid());
create policy writing_follows_insert on public.writing_follows for insert to authenticated
  with check (user_id = auth.uid() and public.can_read_writing(writing_id));
create policy writing_follows_delete on public.writing_follows for delete to authenticated
  using (user_id = auth.uid());

create policy writing_progress_select on public.writing_progress for select to authenticated
  using (user_id = auth.uid());

grant select, delete on public.writings to authenticated;
grant update (title, summary, cover_url, language, genre, tags, mature, license, completed) on public.writings to authenticated;
grant select, delete on public.writing_chapters to authenticated;
grant update (title, body, position) on public.writing_chapters to authenticated;
grant select, insert, delete on public.writing_likes to authenticated;
grant select, delete on public.writing_comments to authenticated;
grant insert (chapter_id, body) on public.writing_comments to authenticated;
grant select, insert, delete on public.writing_follows to authenticated;
grant select on public.writing_progress to authenticated;

-- ---------------------------------------------------------------------
-- Katalog bağlantısı: 'rafta' eserlerini yalnızca bu dosyadaki fonksiyonlar açar
-- ---------------------------------------------------------------------
create policy works_insert_not_rafta on public.works as restrictive for insert to authenticated
  with check (source::text <> 'rafta');

-- Yazarın eserine topluluk kapağı eklenemez (kapağı yazar seçer)
create or replace function public.works_no_community_cover_on_rafta()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.source = 'rafta' and new.cover_by is not null then
    raise exception 'cover upload not allowed: author_work' using errcode = 'P0403';
  end if;
  return new;
end $$;
create trigger works_no_community_cover_on_rafta before update of cover_by on public.works
  for each row execute function public.works_no_community_cover_on_rafta();

create or replace function public.sync_writing_work(w uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  x public.writings;
  author text;
  wid uuid;
begin
  select * into x from public.writings where id = w;
  if x.id is null then return; end if;
  select coalesce(nullif(btrim(p.display_name), ''), p.username) into author from public.profiles p where p.id = x.author_id;
  if x.work_id is null then
    insert into public.works (type, title, creators, cover_url, description, original_language, source, external_id, created_by)
    values ('book', x.title, array[author], x.cover_url, x.summary, x.language, 'rafta', x.id::text, x.author_id)
    on conflict (source, external_id) do update
      set title = excluded.title, creators = excluded.creators, cover_url = excluded.cover_url,
          description = excluded.description, original_language = excluded.original_language
    returning id into wid;
    update public.writings set work_id = wid where id = w;
  else
    update public.works set title = x.title, creators = array[author], cover_url = x.cover_url,
                            description = x.summary, original_language = x.language
    where id = x.work_id;
  end if;
end $$;

create or replace function public.writings_after_update()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.work_id is not null then perform public.sync_writing_work(new.id); end if;
  return null;
end $$;
create trigger writings_after_update after update of title, summary, cover_url, language on public.writings
  for each row execute function public.writings_after_update();

-- Eser silinince katalogdaki kaydı da gider (bir kulüp kullanıyorsa kalır)
create or replace function public.writings_after_delete()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.work_id is not null and not exists (select 1 from public.clubs c where c.work_id = old.work_id) then
    delete from public.works w where w.id = old.work_id;
  end if;
  return null;
end $$;
create trigger writings_after_delete after delete on public.writings
  for each row execute function public.writings_after_delete();

-- ---------------------------------------------------------------------
-- Bildirimler
-- ---------------------------------------------------------------------
create or replace function public.notify_writing(recipient uuid, actor uuid, k public.notification_kind, w uuid, ch uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if recipient is null or recipient = actor then return; end if;
  insert into public.notifications (user_id, actor_id, kind, writing_id, chapter_id) values (recipient, actor, k, w, ch);
end $$;

create or replace function public.writing_likes_notify()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- Beğen-vazgeç-beğen ile bildirim yağmuru olmasın: günde bir kez
  if not exists (select 1 from public.notifications n where n.actor_id = new.user_id and n.writing_id = new.writing_id
                 and n.kind = 'writing_like' and n.created_at > now() - interval '1 day') then
    perform public.notify_writing((select x.author_id from public.writings x where x.id = new.writing_id),
                                  new.user_id, 'writing_like', new.writing_id);
  end if;
  return null;
end $$;
create trigger writing_likes_notify after insert on public.writing_likes
  for each row execute function public.writing_likes_notify();

create or replace function public.writing_comments_notify()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.notify_writing((select x.author_id from public.writings x where x.id = new.writing_id),
                                new.author_id, 'writing_comment', new.writing_id, new.chapter_id);
  return null;
end $$;
create trigger writing_comments_notify after insert on public.writing_comments
  for each row execute function public.writing_comments_notify();

-- ---------------------------------------------------------------------
-- Yazma işlemleri
-- ---------------------------------------------------------------------
-- Yeni eser (taslak) + ilk bölüm; döndürür: eserin id'si
create or replace function public.create_writing(kind text, title text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  wid uuid;
begin
  if me is null then raise exception 'not authenticated'; end if;
  if (select count(*) from public.writings x where x.author_id = me and x.created_at > now() - interval '1 day') >= 20 then
    raise exception 'rate limit exceeded' using errcode = 'P0429';
  end if;
  insert into public.writings (author_id, kind, title) values (me, create_writing.kind, create_writing.title) returning id into wid;
  insert into public.writing_chapters (writing_id, author_id, position, title) values (wid, me, 1, '');
  return wid;
end $$;

-- Kitaba yeni bölüm (taslak); döndürür: bölümün id'si
create or replace function public.add_chapter(w uuid, title text default '')
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  cid uuid;
begin
  if not exists (select 1 from public.writings x where x.id = w and x.author_id = me and x.kind = 'book') then
    raise exception 'not allowed';
  end if;
  if (select count(*) from public.writing_chapters c where c.writing_id = w) >= 1000 then
    raise exception 'too many chapters';
  end if;
  insert into public.writing_chapters (writing_id, author_id, position, title)
  values (w, me, coalesce((select max(c.position) from public.writing_chapters c where c.writing_id = w), 0) + 1,
          coalesce(add_chapter.title, ''))
  returning id into cid;
  return cid;
end $$;

-- Eseri yayınla / yayından kaldır. Hikâyede metin de yayınlanır;
-- kitapta en az bir yayınlanmış bölüm gerekir.
create or replace function public.publish_writing(w uuid, publish boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  x public.writings;
begin
  select * into x from public.writings where id = w;
  if x.id is null or x.author_id is distinct from auth.uid() then raise exception 'not allowed'; end if;
  if not publish then
    update public.writings set published_at = null where id = w;
    return;
  end if;
  if x.kind = 'story' then
    if not exists (select 1 from public.writing_chapters c where c.writing_id = w and c.words > 0) then
      raise exception 'empty writing';
    end if;
    update public.writing_chapters set published_at = coalesce(published_at, now()) where writing_id = w;
  elsif not exists (select 1 from public.writing_chapters c where c.writing_id = w and c.published_at is not null) then
    raise exception 'no published chapter';
  end if;
  update public.writings set published_at = coalesce(published_at, now()) where id = w;
  perform public.sync_writing_work(w);
end $$;

-- Kitap bölümünü yayınla / taslağa al. İlk bölüm yayınlanınca kitap da yayınlanır;
-- kitap zaten yayındaysa takipçilere "yeni bölüm" bildirimi gider.
create or replace function public.publish_chapter(ch uuid, publish boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  c public.writing_chapters;
  x public.writings;
begin
  select * into c from public.writing_chapters where id = ch;
  if c.id is null or c.author_id is distinct from auth.uid() then raise exception 'not allowed'; end if;
  select * into x from public.writings where id = c.writing_id;
  if x.kind <> 'book' then raise exception 'use publish_writing'; end if;
  if not publish then
    update public.writing_chapters set published_at = null where id = ch;
    return;
  end if;
  if c.words = 0 then raise exception 'empty writing'; end if;
  if c.published_at is not null then return; end if;
  update public.writing_chapters set published_at = now() where id = ch;
  if x.published_at is null then
    update public.writings set published_at = now() where id = x.id;
    perform public.sync_writing_work(x.id);
  else
    insert into public.notifications (user_id, actor_id, kind, writing_id, chapter_id)
    select f.user_id, x.author_id, 'new_chapter', x.id, ch
    from public.writing_follows f
    where f.writing_id = x.id and f.user_id <> x.author_id and public.can_view_user_as(f.user_id, x.author_id);
  end if;
end $$;

-- Okur bir bölümü açtı: kaldığı yer + (kütüphanesindeyse) ilerleme = bölüm sırası
create or replace function public.mark_chapter_read(ch uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  c public.writing_chapters;
  x public.writings;
  n int;
begin
  if me is null then raise exception 'not authenticated'; end if;
  select * into c from public.writing_chapters where id = ch;
  if c.id is null or c.published_at is null or not public.can_read_writing(c.writing_id) then return; end if;
  select * into x from public.writings where id = c.writing_id;
  if x.author_id = me then return; end if;
  insert into public.writing_progress (writing_id, user_id, chapter_id, updated_at) values (x.id, me, ch, now())
  on conflict (writing_id, user_id) do update set chapter_id = excluded.chapter_id, updated_at = now();
  if x.work_id is not null then
    select count(*) into n from public.writing_chapters o
    where o.writing_id = x.id and o.published_at is not null and (o.position, o.created_at) <= (c.position, c.created_at);
    update public.library_entries e
    set progress = greatest(coalesce(e.progress, 0), n),
        status = case when e.status = 'planned' then 'in_progress'::public.entry_status else e.status end
    where e.user_id = me and e.work_id = x.work_id;
  end if;
end $$;

-- ---------------------------------------------------------------------
-- Okuma
-- ---------------------------------------------------------------------
create or replace function public.writing_card(w uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', x.id, 'kind', x.kind, 'title', x.title, 'summary', x.summary, 'cover_url', x.cover_url,
    'language', x.language, 'genre', x.genre, 'tags', to_jsonb(x.tags), 'mature', x.mature,
    'license', x.license, 'completed', x.completed, 'published_at', x.published_at,
    'created_at', x.created_at, 'updated_at', x.updated_at, 'work_id', x.work_id,
    'author', jsonb_build_object('id', p.id, 'username', p.username, 'display_name', p.display_name, 'avatar_url', p.avatar_url),
    'likes', (select count(*) from public.writing_likes l where l.writing_id = x.id),
    'reads', (select count(*) from public.writing_progress r where r.writing_id = x.id),
    'comments', (select count(*) from public.writing_comments m where m.writing_id = x.id),
    'chapters', (select count(*) from public.writing_chapters c where c.writing_id = x.id
                 and (c.published_at is not null or x.author_id = auth.uid())),
    'words', (select coalesce(sum(c.words), 0) from public.writing_chapters c where c.writing_id = x.id
              and (c.published_at is not null or x.author_id = auth.uid())),
    'last_chapter_at', (select max(c.published_at) from public.writing_chapters c where c.writing_id = x.id),
    'liked', exists (select 1 from public.writing_likes l where l.writing_id = x.id and l.user_id = auth.uid()),
    'following', exists (select 1 from public.writing_follows f where f.writing_id = x.id and f.user_id = auth.uid()),
    'my_chapter', (select r.chapter_id from public.writing_progress r where r.writing_id = x.id and r.user_id = auth.uid())
  )
  from public.writings x join public.profiles p on p.id = x.author_id
  where x.id = w;
$$;

-- mode: latest | popular | following | reading | mine | user
create or replace function public.list_writings(mode text default 'latest', target uuid default null,
  kind_filter text default null, genre_filter text default null, lim int default 24, off int default 0)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  res jsonb;
begin
  if me is null then raise exception 'not authenticated'; end if;
  with base as (
    select x.id,
      row_number() over (order by
        case when mode = 'popular' then
          (select count(*) from public.writing_likes l where l.writing_id = x.id) * 3
          + (select count(*) from public.writing_progress r where r.writing_id = x.id) end desc nulls last,
        case when mode = 'reading' then (select r.updated_at from public.writing_progress r where r.writing_id = x.id and r.user_id = me) end desc nulls last,
        case when mode = 'mine' then x.updated_at end desc nulls last,
        greatest(x.published_at, (select max(c.published_at) from public.writing_chapters c where c.writing_id = x.id)) desc nulls last,
        x.created_at desc) as ord
    from public.writings x
    where (case mode
             when 'mine' then x.author_id = me
             when 'user' then x.author_id = target and (x.author_id = me or (x.published_at is not null and public.can_view_user(x.author_id)))
             when 'following' then x.published_at is not null and public.can_view_user(x.author_id)
               and exists (select 1 from public.follows f where f.follower_id = me and f.following_id = x.author_id and f.status = 'accepted')
             when 'reading' then x.published_at is not null and public.can_view_user(x.author_id)
               and exists (select 1 from public.writing_progress r where r.writing_id = x.id and r.user_id = me)
             else x.published_at is not null and public.can_view_user(x.author_id)
           end)
      and (kind_filter is null or x.kind = kind_filter)
      and (genre_filter is null or x.genre = genre_filter)
  )
  select coalesce(jsonb_agg(public.writing_card(b.id) order by b.ord), '[]'::jsonb) into res
  from base b
  where b.ord > greatest(off, 0) and b.ord <= greatest(off, 0) + least(greatest(lim, 1), 50);
  return res;
end $$;

-- Eser + bölüm listesi (yazar taslakları da görür); göremiyorsa null
create or replace function public.get_writing(w uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  mine boolean;
begin
  if not public.can_view_writing(w) then return null; end if;
  mine := exists (select 1 from public.writings x where x.id = w and x.author_id = auth.uid());
  return public.writing_card(w) || jsonb_build_object('chapter_list', coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', c.id, 'position', c.position, 'title', c.title, 'words', c.words,
      'published_at', c.published_at, 'updated_at', c.updated_at,
      'comments', (select count(*) from public.writing_comments m where m.chapter_id = c.id))
      order by c.position, c.created_at)
    from public.writing_chapters c
    where c.writing_id = w and (mine or c.published_at is not null)), '[]'::jsonb));
end $$;

revoke execute on function public.valid_tags(text[]) from public, anon;
grant execute on function public.valid_tags(text[]) to authenticated;
revoke execute on function
  public.writings_before_write(), public.writing_chapters_before_write(), public.writing_comments_set_writing(),
  public.works_no_community_cover_on_rafta(), public.sync_writing_work(uuid), public.writings_after_update(),
  public.writings_after_delete(), public.notify_writing(uuid, uuid, public.notification_kind, uuid, uuid),
  public.writing_likes_notify(), public.writing_comments_notify(), public.writing_card(uuid)
  from public, anon, authenticated;
revoke execute on function
  public.can_view_writing(uuid), public.can_read_writing(uuid), public.create_writing(text, text),
  public.add_chapter(uuid, text), public.publish_writing(uuid, boolean), public.publish_chapter(uuid, boolean),
  public.mark_chapter_read(uuid), public.list_writings(text, uuid, text, text, int, int), public.get_writing(uuid)
  from public, anon;
grant execute on function
  public.can_view_writing(uuid), public.can_read_writing(uuid), public.create_writing(text, text),
  public.add_chapter(uuid, text), public.publish_writing(uuid, boolean), public.publish_chapter(uuid, boolean),
  public.mark_chapter_read(uuid), public.list_writings(text, uuid, text, text, int, int), public.get_writing(uuid)
  to authenticated;
