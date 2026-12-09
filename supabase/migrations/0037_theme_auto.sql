-- Otomatik tema: işletim sisteminin koyu/açık moduna uy, her mod için ayrı tema seçilir.
-- Eski sürümler ui_theme'i okumaya devam eder (yeni sütunları bilmezler, bozulmaz).
alter table public.profiles
  add column if not exists ui_theme_auto boolean not null default false,
  add column if not exists ui_theme_dark text not null default 'night',
  add column if not exists ui_theme_light text not null default 'paper';

alter table public.profiles drop constraint if exists profiles_ui_theme_dark_check;
alter table public.profiles add constraint profiles_ui_theme_dark_check check (ui_theme_dark in (
  'night', 'library', 'paper', 'forest', 'ocean', 'rose',
  'midnight', 'lavender', 'sunset', 'nord', 'mocha', 'mint'
));
alter table public.profiles drop constraint if exists profiles_ui_theme_light_check;
alter table public.profiles add constraint profiles_ui_theme_light_check check (ui_theme_light in (
  'night', 'library', 'paper', 'forest', 'ocean', 'rose',
  'midnight', 'lavender', 'sunset', 'nord', 'mocha', 'mint'
));

grant update (ui_theme_auto, ui_theme_dark, ui_theme_light) on public.profiles to authenticated;
