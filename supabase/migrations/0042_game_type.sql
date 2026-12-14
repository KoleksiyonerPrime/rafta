-- Oyunlar: yeni eser türü. Enum değeri tek başına bir geçişte eklenir
-- (aynı işlemde yeni değeri kullanan fonksiyon tanımlanamaz). Kullanımı 0043'te.
alter type public.work_type add value if not exists 'game';
