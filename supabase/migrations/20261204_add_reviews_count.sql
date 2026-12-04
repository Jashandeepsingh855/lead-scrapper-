-- Persist Google Maps total review count alongside star rating on leads
alter table public.leads
  add column if not exists reviews_count integer;
