-- =====================================================================
-- Daha fazla kişiselleştirme: 14 yeni duvar kağıdı + 6 yeni tema
-- =====================================================================

insert into public.shop_items (id, tier, price, animated, sort) values
  ('notebook',   'bronze',    300,  false, 14),
  ('terrazzo',   'bronze',    300,  false, 15),
  ('retro',      'bronze',    300,  false, 16),
  ('coffee',     'bronze',    300,  false, 17),
  ('cappadocia', 'silver',    800,  false, 24),
  ('pines',      'silver',    800,  false, 25),
  ('dunes',      'silver',    800,  false, 26),
  ('halftone',   'silver',    800,  false, 27),
  ('lighthouse', 'gold',      1500, false, 32),
  ('pixelcity',  'gold',      1500, false, 33),
  ('ephesus',    'gold',      1500, false, 34),
  ('rain',       'legendary', 3000, true,  42),
  ('fireflies',  'legendary', 3000, true,  43),
  ('snowfall',   'legendary', 3000, true,  44)
on conflict (id) do nothing;

alter table public.profiles drop constraint if exists profiles_ui_theme_check;
alter table public.profiles add constraint profiles_ui_theme_check check (ui_theme in (
  'night', 'library', 'paper', 'forest', 'ocean', 'rose',
  'midnight', 'lavender', 'sunset', 'nord', 'mocha', 'mint'
));
