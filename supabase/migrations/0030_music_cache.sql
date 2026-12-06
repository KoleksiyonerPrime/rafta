-- =====================================================================
-- YouTube arama önbelleği (7 gün)
--   Aynı aramayı yapan herkes, YouTube kotası harcamadan sonucu alır.
--   Kayıtları müzik sunucu fonksiyonu imzalar (anahtarı yalnızca o bilir);
--   imzası tutmayan kayıtlar yok sayılır, böylece sahte sonuç yerleştirilemez.
-- =====================================================================
create table public.music_search_cache (
  q          text primary key check (char_length(q) between 2 and 100),
  items      jsonb not null,
  sig        text not null check (char_length(sig) <= 128),
  created_at timestamptz not null default now()
);
create index music_search_cache_created on public.music_search_cache (created_at);
alter table public.music_search_cache enable row level security;
grant select on public.music_search_cache to authenticated;
create policy music_cache_select on public.music_search_cache for select to authenticated using (true);

-- Yalnızca az önce kota harcayıp gerçekten arama yapan kişi yazabilir
create or replace function public.music_cache_put(q text, items jsonb, sig text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if not exists (select 1 from public.music_searches s where s.user_id = auth.uid() and s.created_at > now() - interval '2 minutes') then
    raise exception 'no recent search';
  end if;
  if jsonb_typeof(items) <> 'array' or jsonb_array_length(items) > 20
     or exists (select 1 from jsonb_array_elements(items) e where not public.valid_track(e) or e ->> 's' <> 'yt') then
    raise exception 'invalid items';
  end if;
  insert into public.music_search_cache as c (q, items, sig) values (q, items, sig)
  on conflict on constraint music_search_cache_pkey do update set items = excluded.items, sig = excluded.sig, created_at = now();
  delete from public.music_search_cache where created_at < now() - interval '7 days';
end $$;

revoke execute on function public.music_cache_put(text, jsonb, text) from public, anon;
grant execute on function public.music_cache_put(text, jsonb, text) to authenticated;
