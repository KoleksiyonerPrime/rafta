-- =====================================================================
-- Uygulamanın tablo izinleri (açıkça)
-- Yeni Supabase projeleri tabloları API'ye otomatik açmıyor: giriş yapan
-- kullanıcıya hiçbir tablo izni verilmemişti, uygulama hiçbir şey okuyamıyordu.
-- Burada her tabloya sadece uygulamanın kullandığı işlemler açılır.
-- Hangi satırın görüleceği/değiştirileceği yine RLS kurallarıyla sınırlıdır;
-- 0008'deki sütun kısıtları (ör. profiles, posts, library_entries) aynen kalır.
-- Giriş yapmamış kullanıcıya (anon) hiçbir tablo açılmaz.
-- =====================================================================

-- Sadece okunan tablolar
grant select on public.achievements, public.user_achievements, public.shop_items, public.user_items,
                public.point_events, public.conversations, public.conversation_members
  to authenticated;

-- Profil: okuma (güncellenebilir sütunlar 0008'de)
grant select on public.profiles to authenticated;

-- Katalog: okuma + elle eser ekleme (dış kaynaklı eserler upsert_external_work ile)
grant select, insert on public.works to authenticated;
-- Elle eklenen eserini sahibi düzeltebilir (RLS: sadece kendi 'manual' eserleri; kaynak/sahip değiştirilemez)
grant update (title, original_title, alt_titles, original_language, creators, year, cover_url, description,
              isbn13, page_count, episode_count) on public.works to authenticated;

-- Kütüphane: okuma + silme (eklenebilir/güncellenebilir sütunlar 0008'de)
grant select, delete on public.library_entries to authenticated;

-- Raflar, vitrin, hedefler
grant select, insert, update, delete on public.shelves to authenticated;
grant select, insert, delete on public.shelf_items to authenticated;
grant select, insert, delete on public.profile_favorites to authenticated;
grant select, insert, update, delete on public.yearly_goals to authenticated;

-- Takip (istek onayı için status güncellemesi 0001'de)
grant select, insert, delete on public.follows to authenticated;

-- Akış (paylaşım metni düzenleme 0008'de)
grant select, insert, delete on public.posts to authenticated;
grant select, insert on public.poll_options to authenticated;
grant select, insert, delete on public.poll_votes to authenticated;
grant update (option_id) on public.poll_votes to authenticated;
grant select, insert, delete on public.post_reactions to authenticated;
grant update (emoji) on public.post_reactions to authenticated;
grant select, insert, delete on public.post_comments to authenticated;
grant select, delete on public.notifications to authenticated;

-- Sohbet (mesaj düzenleme/geri alma ve okundu bilgisi 0001/0005'te)
grant select, insert on public.messages to authenticated;
grant select, insert, delete on public.message_reactions to authenticated;
grant update (emoji) on public.message_reactions to authenticated;

-- Bu projede yeni fonksiyonlar da kimseye otomatik açılmıyor: mevcutları 0008 açtı,
-- sonradan eklenen her fonksiyon kendi dosyasında açıkça "grant execute" almalı.
