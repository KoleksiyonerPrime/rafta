-- =====================================================================
-- Akıştaki kütüphane paylaşımları incelemeyi de gösterir
--   entry: {status, rating} → {status, rating, review, review_spoiler}
--   Kayıt canlı bağlıdır: inceleme sonradan düzenlenirse gönderide de güncellenir.
--   Eski istemciler yeni alanları yok sayar.
-- =====================================================================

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
    'entry', (select jsonb_build_object('status', e.status, 'rating', e.rating,
                                        'review', e.review, 'review_spoiler', e.review_spoiler)
              from public.library_entries e where e.id = p.entry_id),
    'reactions', coalesce((select jsonb_object_agg(x.emoji, x.c)
                           from (select r.emoji, count(*) as c from public.post_reactions r
                                 where r.post_id = p.id group by r.emoji) x), '{}'::jsonb),
    'my_reaction', (select r.emoji from public.post_reactions r where r.post_id = p.id and r.user_id = auth.uid()),
    'comment_count', (select count(*) from public.post_comments c where c.post_id = p.id),
    'repost_count', (select count(*) from public.posts r where r.repost_of = p.id),
    'reposted_by_me', exists (select 1 from public.posts r where r.repost_of = p.id and r.author_id = auth.uid() and r.body is null),
    'my_repost', (select jsonb_build_object('id', r.id, 'body', r.body) from public.posts r
                  where r.repost_of = p.id and r.author_id = auth.uid()
                  order by (r.body is null), r.created_at desc limit 1),
    'poll', case when exists (select 1 from public.poll_options o where o.post_id = p.id) then jsonb_build_object(
      'ends_at', p.poll_ends_at,
      'my_vote', (select v.option_id from public.poll_votes v where v.post_id = p.id and v.user_id = auth.uid()),
      'options', (select jsonb_agg(jsonb_build_object('id', o.id, 'label', o.label,
                                   'votes', (select count(*) from public.poll_votes v where v.option_id = o.id))
                                   order by o.position)
                  from public.poll_options o where o.post_id = p.id)) end
  );
$$;
