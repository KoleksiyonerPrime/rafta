-- =====================================================================
-- Hediye puan: yönetici tarafından (doğrudan veritabanından) verilen puanlar.
-- Uygulamadan kimse kendine hediye yazamaz: point_events'e ekleme izni yok.
-- =====================================================================
alter table public.point_events drop constraint point_events_kind_check;
alter table public.point_events add constraint point_events_kind_check check (kind in ('review', 'purchase', 'gift'));
