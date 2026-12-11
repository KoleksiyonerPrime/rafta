-- =====================================================================
-- Paylaşılabilir web profili ve paylaşım bağlantısı
--   Kullanıcı isterse (web_visible, varsayılan kapalı) profili ve paylaşımları
--   uygulama dışında, tarayıcıda açılan bir bağlantıyla görülebilir.
--   Gizli hesaplar hiçbir zaman görünmez. Giriş yapmamış ziyaretçi sadece bu iki
--   fonksiyonu çağırabilir; tablolara erişimi yoktur. Dönen veri, uygulamadaki
--   herkese açık profilin bir alt kümesidir (e-posta, kimlik, ayarlar yok).
--   Eski istemciler yeni sütunu yok sayar.
-- =====================================================================

alter table public.profiles add column if not exists web_visible boolean not null default false;
grant update (web_visible) on public.profiles to authenticated;

create or replace function public.web_work_json(w public.works)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('title', w.title, 'type', w.type, 'year', w.year,
                            'creators', to_jsonb(w.creators[1:2]), 'cover_url', w.cover_url)
$$;

create or replace function public.web_post_json(p public.posts)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', p.id,
    'body', p.body,
    'created_at', p.created_at,
    'quote_text', p.quote_text,
    'quote_page', p.quote_page,
    'work', (select public.web_work_json(w) from public.works w where w.id = p.work_id),
    'entry', (select jsonb_build_object('status', e.status, 'rating', e.rating,
                                        'review', e.review, 'review_spoiler', e.review_spoiler)
              from public.library_entries e where e.id = p.entry_id),
    'reactions', (select count(*) from public.post_reactions r where r.post_id = p.id),
    'comment_count', (select count(*) from public.post_comments c where c.post_id = p.id)
  )
$$;

-- Profil (yoksa, gizliyse ya da web'de kapalıysa null)
create or replace function public.public_profile(p_username text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  pr public.profiles;
begin
  select * into pr from public.profiles
   where lower(username) = lower(p_username) and onboarded and not is_private and web_visible;
  if not found then return null; end if;

  return jsonb_build_object(
    'username', pr.username,
    'display_name', pr.display_name,
    'bio', pr.bio,
    'avatar_url', pr.avatar_url,
    'cover_url', pr.cover_url,
    'created_at', pr.created_at,
    'followers', (select count(*) from public.follows f where f.following_id = pr.id and f.status = 'accepted'),
    'following', (select count(*) from public.follows f where f.follower_id = pr.id and f.status = 'accepted'),
    'completed', (select coalesce(jsonb_object_agg(x.type, x.c), '{}'::jsonb) from (
                    select w.type, count(*) as c from public.library_entries e join public.works w on w.id = e.work_id
                     where e.user_id = pr.id and e.status = 'completed' group by w.type) x),
    'favorites', coalesce((select jsonb_agg(public.web_work_json(w) order by f.position)
                           from public.profile_favorites f join public.works w on w.id = f.work_id
                           where f.user_id = pr.id), '[]'::jsonb),
    'reviews', coalesce((select jsonb_agg(x.j order by x.at desc) from (
                  select jsonb_build_object('work', public.web_work_json(w), 'status', e.status, 'rating', e.rating,
                                            'review', e.review, 'review_spoiler', e.review_spoiler,
                                            'at', coalesce(e.completed_at, e.updated_at)) as j,
                         coalesce(e.completed_at, e.updated_at) as at
                    from public.library_entries e join public.works w on w.id = e.work_id
                   where e.user_id = pr.id and (e.rating is not null or nullif(btrim(e.review), '') is not null)
                   order by coalesce(e.completed_at, e.updated_at) desc limit 12) x), '[]'::jsonb),
    'posts', coalesce((select jsonb_agg(x.j order by x.created_at desc) from (
                  select public.web_post_json(p) as j, p.created_at from public.posts p
                   where p.author_id = pr.id and p.repost_of is null and p.achievement_id is null
                   order by p.created_at desc limit 10) x), '[]'::jsonb)
  );
end $$;

-- Tek paylaşım (yazarı web'de görünür değilse null)
create or replace function public.public_post(p_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select public.web_post_json(p) || jsonb_build_object('author', jsonb_build_object(
           'username', a.username, 'display_name', a.display_name, 'avatar_url', a.avatar_url))
    from public.posts p join public.profiles a on a.id = p.author_id
   where p.id = p_id and p.repost_of is null and a.onboarded and not a.is_private and a.web_visible
$$;

revoke all on function public.web_work_json(public.works), public.web_post_json(public.posts) from public, anon, authenticated;
revoke all on function public.public_profile(text), public.public_post(uuid) from public;
grant execute on function public.public_profile(text), public.public_post(uuid) to anon, authenticated;
