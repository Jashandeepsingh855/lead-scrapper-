-- ============================================================================
-- LeadFlow CRM — Supabase PostgreSQL Schema & RLS Setup
-- Run this once in Supabase Dashboard -> SQL Editor -> New Query
-- ============================================================================

-- 1. Core Leads Table
create table if not exists public.leads (
  id text primary key default gen_random_uuid()::text,
  business_name text not null,
  city text not null default '',
  niche text not null default 'Other Businesses',
  contact text not null,
  msg_sent boolean not null default false,
  replied boolean not null default false,
  demo_sent boolean not null default false,
  details_received boolean not null default false,
  in_progress boolean not null default false,
  delivered boolean not null default false,
  quote_amount numeric(12, 2) not null default 0,
  notes text not null default '',
  msg_sent_at timestamptz,
  rating numeric(3, 1),
  reviews_count integer,
  website text,
  address text,
  google_maps_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint leads_contact_unique unique (contact)
);

-- 2. Agency Settings Table (Singleton row: id = 'default')
create table if not exists public.agency_settings (
  id text primary key default 'default',
  base_demo_url text not null default '',
  upi_id text not null default '',
  daily_limit integer not null default 20 check (daily_limit > 0 and daily_limit <= 500),
  batch_size integer not null default 5 check (batch_size > 0 and batch_size <= 50),
  pricing jsonb not null default '[]'::jsonb,
  templates jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 3. Automatic updated_at Timestamp Trigger
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_leads_updated_at on public.leads;
create trigger trg_leads_updated_at
  before update on public.leads
  for each row execute function public.set_updated_at();

drop trigger if exists trg_agency_settings_updated_at on public.agency_settings;
create trigger trg_agency_settings_updated_at
  before update on public.agency_settings
  for each row execute function public.set_updated_at();

-- 4. Indexes for Fast Dashboard, Analytics & 48h Follow-Up Queries
create index if not exists idx_leads_created_at
  on public.leads (created_at desc);

create index if not exists idx_leads_city_niche
  on public.leads (city, niche);

create index if not exists idx_leads_followup_radar
  on public.leads (msg_sent_at)
  where msg_sent = true and replied = false;

-- 5. Seed Default Agency Settings Row (Safe idempotent insert)
insert into public.agency_settings (
  id,
  base_demo_url,
  upi_id,
  daily_limit,
  batch_size,
  pricing,
  templates
)
values (
  'default',
  '',
  '',
  20,
  5,
  '[
    {"id": "menu_redesign", "label": "Menu Redesign", "price": 1499},
    {"id": "digital_qr_menu", "label": "Digital QR Menu", "price": 999},
    {"id": "smart_qr_stand", "label": "All-in-One Smart QR Standee", "price": 999},
    {"id": "hospitality_bundle", "label": "Full Hospitality Bundle", "price": 2199}
  ]'::jsonb,
  '{
    "autoAttachMenuQr": true,
    "autoAttachSmartQr": true,
    "preferCustomNicheTemplate": false
  }'::jsonb
)
on conflict (id) do nothing;

-- 6. Explicit Data API Grants + Row-Level Security (RLS)
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on public.leads, public.agency_settings to anon, authenticated;

alter table public.leads enable row level security;
alter table public.agency_settings enable row level security;

-- NOTE: Single-operator workspace policies.
-- When adding Supabase Auth multi-user login later, replace these with:
--   to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)

drop policy if exists "leads_workspace_select" on public.leads;
create policy "leads_workspace_select"
  on public.leads for select
  to anon, authenticated
  using (true);

drop policy if exists "leads_workspace_insert" on public.leads;
create policy "leads_workspace_insert"
  on public.leads for insert
  to anon, authenticated
  with check (true);

drop policy if exists "leads_workspace_update" on public.leads;
create policy "leads_workspace_update"
  on public.leads for update
  to anon, authenticated
  using (true)
  with check (true);

drop policy if exists "leads_workspace_delete" on public.leads;
create policy "leads_workspace_delete"
  on public.leads for delete
  to anon, authenticated
  using (true);

drop policy if exists "agency_settings_workspace_select" on public.agency_settings;
create policy "agency_settings_workspace_select"
  on public.agency_settings for select
  to anon, authenticated
  using (id = 'default');

drop policy if exists "agency_settings_workspace_insert" on public.agency_settings;
create policy "agency_settings_workspace_insert"
  on public.agency_settings for insert
  to anon, authenticated
  with check (id = 'default');

drop policy if exists "agency_settings_workspace_update" on public.agency_settings;
create policy "agency_settings_workspace_update"
  on public.agency_settings for update
  to anon, authenticated
  using (id = 'default')
  with check (id = 'default');
