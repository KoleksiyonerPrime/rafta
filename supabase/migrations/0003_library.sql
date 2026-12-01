-- =====================================================================
-- Adım 4: Kütüphane - okuma dili/çevirmen, spoiler, özel raflar,
-- dış kaynaklardan eser ekleme, elle eklenen kapaklar
-- =====================================================================

alter table public.library_entries
  add column read_language  text check (read_language ~ '^[a-z]{2,3}$'),   -- hangi dilde okudum (ör. Farsça kitabı 'tr' çevirisinden)
  add column translator     text check (char_length(translator) <= 200),
  add column review_spoiler boolean not null default false;                -- incelemenin tamamı spoiler

-- ---------------------------------------------------------------------
-- Dış kaynaktan (TMDB / Google Books / Open Library) gelen eseri ekle.
-- Zaten varsa (aynı kaynak+id veya aynı ISBN) mevcut kaydı döndürür ve
-- eksik alanlarını tamamlar. Böylece katalogda kopya oluşmaz.
-- ---------------------------------------------------------------------
create or replace function public.upsert_external_work(w jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  src  public.work_source := (w ->> 'source')::public.work_source;
  ext  text := nullif(w ->> 'external_id', '');
  isbn text := case when w ->> 'isbn13' ~ '^[0-9]{13}$' then w ->> 'isbn13' end;
  lang text := case when w ->> 'original_language' ~ '^[a-z]{2,3}$' then w ->> 'original_language' end;
  alts text[] := coalesce((select array_agg(x) from jsonb_array_elements_text(coalesce(w -> 'alt_titles', '[]')) x), '{}');
  wid  uuid;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if src = 'manual' or ext is null then raise exception 'external works need a source and external_id'; end if;

  select id into wid from public.works where source = src and external_id = ext;
  if wid is null and isbn is not null then
    select id into wid from public.works where isbn13 = isbn;
  end if;

  if wid is not null then
    update public.works set
      cover_url         = coalesce(cover_url, w ->> 'cover_url'),
      description       = coalesce(description, left(w ->> 'description', 10000)),
      page_count        = coalesce(page_count, nullif((w ->> 'page_count')::int, 0)),
      episode_count     = coalesce(episode_count, nullif((w ->> 'episode_count')::int, 0)),
      original_language = coalesce(original_language, lang),
      isbn13            = coalesce(isbn13, isbn),
      alt_titles        = (select coalesce(array_agg(distinct t), '{}')
                           from unnest(alt_titles || alts) t
                           where t is not null and t <> '' and t <> title)
    where id = wid;
    return wid;
  end if;

  insert into public.works (type, title, original_title, alt_titles, original_language, creators, year,
                            cover_url, description, isbn13, page_count, episode_count, source, external_id, created_by)
  values (
    (w ->> 'type')::public.work_type,
    left(w ->> 'title', 500),
    nullif(left(w ->> 'original_title', 500), w ->> 'title'),
    (select coalesce(array_agg(distinct t), '{}') from unnest(alts) t where t <> '' and t <> w ->> 'title'),
    lang,
    coalesce((select array_agg(x) from jsonb_array_elements_text(coalesce(w -> 'creators', '[]')) x), '{}'),
    case when (w ->> 'year') ~ '^[0-9]{1,4}$' then (w ->> 'year')::int end,
    w ->> 'cover_url',
    left(w ->> 'description', 10000),
    isbn,
    nullif((w ->> 'page_count')::int, 0),
    nullif((w ->> 'episode_count')::int, 0),
    src,
    ext,
    auth.uid()
  )
  returning id into wid;
  return wid;
end $$;

-- ---------------------------------------------------------------------
-- Özel raflar: "Yaz tatili", "İran sineması"...
-- ---------------------------------------------------------------------
create table public.shelves (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 1 and 80),
  description text check (char_length(description) <= 500),
  is_public   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index shelves_user_name on public.shelves (user_id, lower(btrim(name)));
create trigger shelves_touch before update on public.shelves
  for each row execute function public.touch_updated_at();

create table public.shelf_items (
  shelf_id uuid not null references public.shelves (id) on delete cascade,
  work_id  uuid not null references public.works (id) on delete cascade,
  added_at timestamptz not null default now(),
  primary key (shelf_id, work_id)
);
create index shelf_items_work on public.shelf_items (work_id);

create or replace function public.can_view_shelf(s_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.shelves s
                 where s.id = s_id
                   and (s.user_id = auth.uid() or (s.is_public and public.can_view_user(s.user_id))));
$$;

create or replace function public.owns_shelf(s_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.shelves s where s.id = s_id and s.user_id = auth.uid());
$$;

alter table public.shelves     enable row level security;
alter table public.shelf_items enable row level security;

create policy shelves_select on public.shelves for select to authenticated
  using (user_id = auth.uid() or (is_public and public.can_view_user(user_id)));
create policy shelves_write on public.shelves for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy shelf_items_select on public.shelf_items for select to authenticated
  using (public.can_view_shelf(shelf_id));
create policy shelf_items_insert on public.shelf_items for insert to authenticated
  with check (public.owns_shelf(shelf_id));
create policy shelf_items_delete on public.shelf_items for delete to authenticated
  using (public.owns_shelf(shelf_id));

-- ---------------------------------------------------------------------
-- Elle eklenen eserlerin kapakları: work-covers/<kullanıcı-id>/<dosya>.webp
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('work-covers', 'work-covers', true, 3145728, array['image/webp', 'image/png', 'image/jpeg'])
on conflict (id) do nothing;

create policy work_covers_select on storage.objects for select to authenticated
  using (bucket_id = 'work-covers');
create policy work_covers_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'work-covers' and (storage.foldername(name))[1] = auth.uid()::text);
create policy work_covers_delete on storage.objects for delete to authenticated
  using (bucket_id = 'work-covers' and (storage.foldername(name))[1] = auth.uid()::text);
