-- =====================================================================
-- Film/dizi kaynağı: TMDB yerine Wikidata (+ Vikipedi afişleri) ve TVmaze.
-- İkisi de anahtar istemez; TMDB'ye erişilemeyen ülkelerde de çalışır.
-- =====================================================================
alter type public.work_source add value if not exists 'wikidata';
alter type public.work_source add value if not exists 'tvmaze';

-- Afiş/kapak adresleri: Vikipedi/Commons ve TVmaze görselleri de kabul edilir
create or replace function public.is_allowed_image_url(url text)
returns boolean language sql immutable set search_path = '' as $$
  select url is null or url ~ ('^https://('
    || 'image\.tmdb\.org'
    || '|books\.google\.com|books\.googleusercontent\.com'
    || '|covers\.openlibrary\.org'
    || '|upload\.wikimedia\.org'
    || '|commons\.wikimedia\.org/wiki/Special:FilePath'
    || '|static\.tvmaze\.com'
    || '|lh[0-9]\.googleusercontent\.com'                -- Google profil fotoğrafları
    || '|[a-z0-9-]+\.supabase\.co/storage/v1/object/public'   -- kendi depolamamız
    || ')/');
$$;
