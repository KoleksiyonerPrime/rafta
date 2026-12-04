-- =====================================================================
-- "Ekle, varsa değiştir" (upsert) izinleri
-- Uygulama tepki ve oyları upsert ile yazar; API bu durumda anahtar sütunları
-- da günceller, bu yüzden onlara da güncelleme izni gerekir.
-- Güncelleme kuralları sıkılaştırılır: bir tepki/oy, görülemeyen bir paylaşıma
-- veya üyesi olunmayan bir sohbete taşınamaz (eklemedeki kuralların aynısı).
-- =====================================================================
grant update (post_id, user_id, emoji) on public.post_reactions to authenticated;
grant update (post_id, user_id, option_id) on public.poll_votes to authenticated;
grant update (message_id, user_id, emoji) on public.message_reactions to authenticated;

drop policy reactions_update on public.post_reactions;
create policy reactions_update on public.post_reactions for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and public.can_view_post(post_id));

drop policy poll_votes_update on public.poll_votes;
create policy poll_votes_update on public.poll_votes for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and public.can_view_post(post_id) and public.poll_is_open(post_id, option_id));

drop policy mreact_update on public.message_reactions;
create policy mreact_update on public.message_reactions for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and public.is_active_member(public.message_conversation(message_id)));
