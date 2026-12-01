-- =====================================================================
-- Güvenlik sıkılaştırması
--  1) İç fonksiyonlar API'den çağrılamaz (ör. notify ile sahte bildirim)
--  2) Kullanıcılar sadece değiştirmesi gereken sütunları yazabilir
--     (tarih, başarım, "bitirme saati" sahteciliği kapanır)
--  3) Zaman damgaları her zaman sunucudan gelir
--  4) Resim adresleri sadece bilinen kaynaklardan (izleme pikseli/IP sızıntısı engellenir)
--  5) Spam'e karşı hız sınırları
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1) Fonksiyon yetkileri
-- Postgres varsayılan olarak her fonksiyonu herkese (PUBLIC) açar. Önce hepsini kapat,
-- giriş yapmış kullanıcılara aç, sonra sadece içeride kullanılanları onlardan da kapat.
-- ---------------------------------------------------------------------
revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;
grant execute on function public.is_username_available(text) to anon;   -- kayıt formu (giriş yapmadan)

revoke execute on function
  public.notify(uuid, uuid, public.notification_kind, uuid, uuid, text),
  public.can_view_user_as(uuid, uuid),
  public.member_status_for(uuid),
  public.mentioned_users(text),
  public.achievement_metrics(uuid),
  public.handle_new_user(),
  public.follows_set_status(),
  public.follows_after_change(),
  public.posts_after_insert(),
  public.posts_check_achievement(),
  public.reactions_after_write(),
  public.comments_after_insert(),
  public.comments_flatten_parent(),
  public.messages_before_insert(),
  public.messages_after_insert(),
  public.messages_before_update(),
  public.award_review_points(),
  public.profiles_check_wallpapers(),
  public.profiles_validate_timezone(),
  public.library_before_write(),
  public.works_before_write(),
  public.touch_updated_at()
from authenticated;

-- Bundan sonra eklenecek fonksiyonlar da varsayılan olarak herkese açık olmasın
-- (PUBLIC için genel varsayılan sadece şemasız komutla kapatılabilir)
alter default privileges revoke execute on functions from public;
alter default privileges in schema public revoke execute on functions from anon;

-- ---------------------------------------------------------------------
-- 2) Sütun düzeyinde yazma izinleri
-- ---------------------------------------------------------------------
-- Profil: kimlik, oluşturulma tarihi değiştirilemez
revoke insert, update on public.profiles from authenticated, anon;
grant update (username, display_name, bio, avatar_url, cover_url, locale, is_private, onboarded, timezone,
              ui_theme, ui_scale, profile_wallpaper, app_wallpaper) on public.profiles to authenticated;

-- Paylaşım: sonradan sadece metin düzenlenebilir (tarih, başarım, yeniden paylaşım hedefi değiştirilemez)
revoke update on public.posts from authenticated, anon;
grant update (body) on public.posts to authenticated;

-- Kütüphane: "bitirme anı" (Gece Kuşu vb. için) sadece sunucu tarafından yazılır
revoke insert, update on public.library_entries from authenticated, anon;
grant insert (user_id, work_id, status, rating, progress, times_completed, started_at, finished_at, review,
              review_spoiler, is_favorite, read_language, translator) on public.library_entries to authenticated;
grant update (user_id, work_id, status, rating, progress, started_at, finished_at, review, review_spoiler, is_favorite,
              read_language, translator) on public.library_entries to authenticated;

-- Tekrar sayısı (Déjà vu başarımı) içe aktarma dışında şişirilmesin: en fazla 50
alter table public.library_entries add constraint library_times_completed_sane check (times_completed <= 50) not valid;

-- ---------------------------------------------------------------------
-- 3) Zaman damgaları sunucudan
-- ---------------------------------------------------------------------
create or replace function public.force_server_timestamps()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := now();
  else
    new.created_at := old.created_at;
  end if;
  return new;
end $$;
revoke execute on function public.force_server_timestamps() from authenticated;

do $$
declare t text;
begin
  foreach t in array array['posts', 'post_comments', 'post_reactions', 'messages', 'follows', 'library_entries',
                           'shelves', 'works', 'conversations', 'poll_votes', 'message_reactions'] loop
    execute format('create trigger %I before insert or update on public.%I for each row execute function public.force_server_timestamps()',
                   t || '_server_timestamps', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- 4) Resim adresleri: sadece bilinen kaynaklar
-- Başka bir adres, kapağı gören herkesin IP adresini o sunucuya sızdırabilir.
-- ---------------------------------------------------------------------
create or replace function public.is_allowed_image_url(url text)
returns boolean language sql immutable set search_path = '' as $$
  select url is null or url ~ ('^https://('
    || 'image\.tmdb\.org'
    || '|books\.google\.com|books\.googleusercontent\.com'
    || '|covers\.openlibrary\.org'
    || '|lh[0-9]\.googleusercontent\.com'                -- Google profil fotoğrafları
    || '|[a-z0-9-]+\.supabase\.co/storage/v1/object/public'   -- kendi depolamamız
    || ')/');
$$;
grant execute on function public.is_allowed_image_url(text) to authenticated;

alter table public.works add constraint works_cover_url_allowed check (public.is_allowed_image_url(cover_url)) not valid;
alter table public.profiles add constraint profiles_avatar_url_allowed check (public.is_allowed_image_url(avatar_url)) not valid;
alter table public.profiles add constraint profiles_cover_url_allowed check (public.is_allowed_image_url(cover_url)) not valid;

-- Dış kaynaktan eklenen eserde izin verilmeyen kapak sessizce atılır (eser yine eklenir)
create or replace function public.works_drop_bad_cover()
returns trigger language plpgsql set search_path = '' as $$
begin
  if not public.is_allowed_image_url(new.cover_url) then new.cover_url := null; end if;
  return new;
end $$;
revoke execute on function public.works_drop_bad_cover() from authenticated;
create trigger works_drop_bad_cover before insert or update of cover_url on public.works
  for each row execute function public.works_drop_bad_cover();

-- Google ile kayıtta profil fotoğrafı da aynı kurala uysun (yoksa kayıt bozulmasın, sadece fotoğraf atlanır)
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  wanted text := new.raw_user_meta_data ->> 'username';
  pic text := new.raw_user_meta_data ->> 'avatar_url';
  base text;
  candidate text;
  n int := 0;
begin
  base := lower(regexp_replace(
    coalesce(wanted, split_part(coalesce(new.email, ''), '@', 1)),
    '[^A-Za-z0-9_.]', '', 'g'));
  if char_length(base) < 3 then base := base || 'user'; end if;
  base := left(base, 24);
  candidate := base;
  while exists (select 1 from public.profiles where lower(username) = candidate) loop
    n := n + 1;
    candidate := base || n::text;
  end loop;

  insert into public.profiles (id, username, display_name, avatar_url, locale, onboarded)
  values (
    new.id,
    candidate,
    left(coalesce(nullif(new.raw_user_meta_data ->> 'display_name', ''),
                  nullif(new.raw_user_meta_data ->> 'full_name', ''),
                  candidate), 60),
    case when public.is_allowed_image_url(pic) then pic end,
    case when new.raw_user_meta_data ->> 'locale' = 'en' then 'en' else 'tr' end,
    wanted is not null and lower(wanted) = candidate
  );
  return new;
end $$;
revoke execute on function public.handle_new_user() from authenticated;

-- ---------------------------------------------------------------------
-- 5) Hız sınırları (spam)
-- Tetikleyici argümanları: sahip sütunu, en fazla kayıt, süre
-- ---------------------------------------------------------------------
create or replace function public.rate_limit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  col text := tg_argv[0];
  max_rows int := tg_argv[1]::int;
  win interval := tg_argv[2]::interval;
  owner uuid := (to_jsonb(new) ->> col)::uuid;
  n int;
begin
  execute format('select count(*) from public.%I where %I = $1 and created_at > now() - $2', tg_table_name, col)
    into n using owner, win;
  if n >= max_rows then
    raise exception 'rate limit exceeded' using errcode = 'P0429', hint = format('%s / %s', max_rows, win);
  end if;
  return new;
end $$;
revoke execute on function public.rate_limit() from authenticated;

create index if not exists post_comments_author_created on public.post_comments (author_id, created_at desc);
create index if not exists messages_sender_created on public.messages (sender_id, created_at desc);
create index if not exists follows_follower_created on public.follows (follower_id, created_at desc);
create index if not exists post_reactions_user_created on public.post_reactions (user_id, created_at desc);

create trigger posts_rate_limit          before insert on public.posts          for each row execute function public.rate_limit('author_id', '10', '1 minute');
create trigger posts_rate_limit_day      before insert on public.posts          for each row execute function public.rate_limit('author_id', '200', '1 day');
create trigger comments_rate_limit       before insert on public.post_comments  for each row execute function public.rate_limit('author_id', '20', '1 minute');
create trigger messages_rate_limit       before insert on public.messages       for each row execute function public.rate_limit('sender_id', '30', '1 minute');
create trigger follows_rate_limit        before insert on public.follows        for each row execute function public.rate_limit('follower_id', '60', '1 hour');
create trigger reactions_rate_limit      before insert on public.post_reactions for each row execute function public.rate_limit('user_id', '60', '1 minute');
create trigger shelves_rate_limit        before insert on public.shelves        for each row execute function public.rate_limit('user_id', '30', '1 hour');

-- ---------------------------------------------------------------------
-- Son kontrol: bu dosyada eklenen fonksiyonlar dahil, giriş yapmadan sadece kullanıcı adı kontrolü
-- ---------------------------------------------------------------------
revoke execute on all functions in schema public from public, anon;
grant execute on function public.is_username_available(text) to anon;
