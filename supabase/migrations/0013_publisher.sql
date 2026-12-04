-- =====================================================================
-- Kitaplar: yayınevi bilgisi (İthaki, Pegasus...). Eser kartında görünür,
-- katalog aramasında da kullanılır ("dune ithaki").
-- =====================================================================

alter table public.works add column if not exists publisher text check (char_length(publisher) <= 200);

-- Elle eklenen eserin sahibi yayınevini de düzeltebilir (RLS 0001'deki gibi)
grant update (publisher) on public.works to authenticated;

create or replace function public.works_before_write()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.search_text := public.normalize_search(concat_ws(' ',
    new.title, new.original_title,
    array_to_string(new.alt_titles, ' '),
    array_to_string(new.creators, ' '),
    new.publisher,
    new.isbn13));
  if tg_op = 'UPDATE' then new.updated_at := now(); end if;
  return new;
end $$;

-- Dış kaynaktan eklenen eser yayınevini de taşır; var olan eserde boşsa tamamlanır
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
      publisher         = coalesce(publisher, nullif(left(btrim(w ->> 'publisher'), 200), '')),
      alt_titles        = (select coalesce(array_agg(distinct t), '{}')
                           from unnest(alt_titles || alts) t
                           where t is not null and t <> '' and t <> title)
    where id = wid;
    return wid;
  end if;

  insert into public.works (type, title, original_title, alt_titles, original_language, creators, year,
                            cover_url, description, isbn13, page_count, episode_count, publisher, source, external_id, created_by)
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
    nullif(left(btrim(w ->> 'publisher'), 200), ''),
    src,
    ext,
    auth.uid()
  )
  returning id into wid;
  return wid;
end $$;

-- Katalog araması: kelimeler yan yana olmasa da bulunsun ("dune ithaki", "herbert dune")
create or replace function public.search_works(q text, kind public.work_type default null, lim int default 20)
returns setof public.works
language sql stable set search_path = '' as $$
  with n as (select public.normalize_search(q) as nq)
  select w.*
  from public.works w, n
  where char_length(n.nq) > 0
    and (kind is null or w.type = kind)
    and (
      w.search_text like '%' || replace(replace(replace(n.nq, '\', '\\'), '%', '\%'), '_', '\_') || '%'
      or n.nq operator(extensions.<%) w.search_text
      or (position(' ' in n.nq) > 0 and not exists (
            select 1 from unnest(string_to_array(n.nq, ' ')) t
            where t <> '' and w.search_text not like '%' || replace(replace(replace(t, '\', '\\'), '%', '\%'), '_', '\_') || '%'))
    )
  order by extensions.word_similarity(n.nq, w.search_text) desc, w.year desc nulls last
  limit least(greatest(lim, 1), 50);
$$;

-- Vikipedi küçük resimleri artık thumb.wikimedia.org'dan da geliyor (kapaklar/afişler düşmesin)
create or replace function public.is_allowed_image_url(url text)
returns boolean language sql immutable set search_path = '' as $$
  select url is null or url ~ ('^https://('
    || 'image\.tmdb\.org'
    || '|books\.google\.com|books\.googleusercontent\.com'
    || '|covers\.openlibrary\.org'
    || '|upload\.wikimedia\.org|thumb\.wikimedia\.org'
    || '|commons\.wikimedia\.org/wiki/Special:FilePath'
    || '|static\.tvmaze\.com'
    || '|lh[0-9]\.googleusercontent\.com'                -- Google profil fotoğrafları
    || '|[a-z0-9-]+\.supabase\.co/storage/v1/object/public'   -- kendi depolamamız
    || ')/');
$$;
