-- ============================================================================
-- LeadFlow CRM — Supabase PostgreSQL Schema, Auth Multi-Tenancy & RLS Setup
-- Run this in Supabase Dashboard -> SQL Editor -> New Query
-- ============================================================================

-- 1. Core Leads Table (scoped per authenticated user)
create table if not exists public.leads (
  id text primary key default gen_random_uuid()::text,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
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
  updated_at timestamptz not null default now()
);

-- Safe upgrade if public.leads existed prior to auth user_id rollout
alter table public.leads
  add column if not exists user_id uuid not null default auth.uid();

alter table public.leads
  drop constraint if exists leads_contact_unique;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'leads_user_contact_unique'
  ) then
    alter table public.leads
      add constraint leads_user_contact_unique unique (user_id, contact);
  end if;
end $$;

-- 2. Agency Settings Table (one settings row per authenticated user)
create table if not exists public.agency_settings (
  id text primary key default gen_random_uuid()::text,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  base_demo_url text not null default '',
  upi_id text not null default '',
  daily_limit integer not null default 20 check (daily_limit > 0 and daily_limit <= 500),
  batch_size integer not null default 5 check (batch_size > 0 and batch_size <= 50),
  pricing jsonb not null default '[]'::jsonb,
  templates jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.agency_settings
  add column if not exists user_id uuid not null default auth.uid();

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'agency_settings_user_unique'
  ) then
    alter table public.agency_settings
      add constraint agency_settings_user_unique unique (user_id);
  end if;
end $$;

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

-- 4. Indexes for Fast Per-User Dashboard, Analytics & 48h Follow-Up Queries
create index if not exists idx_leads_user_created_at
  on public.leads (user_id, created_at desc);

create index if not exists idx_leads_city_niche
  on public.leads (user_id, city, niche);

create index if not exists idx_leads_followup_radar
  on public.leads (user_id, msg_sent_at)
  where msg_sent = true and replied = false;

-- 5. Explicit Data API Grants + Strict Per-User Row-Level Security (RLS)
grant usage on schema public to authenticated;
revoke all on public.leads, public.agency_settings from anon;
grant select, insert, update, delete on public.leads, public.agency_settings to authenticated;

alter table public.leads enable row level security;
alter table public.agency_settings enable row level security;

drop policy if exists "leads_workspace_select" on public.leads;
drop policy if exists "leads_workspace_insert" on public.leads;
drop policy if exists "leads_workspace_update" on public.leads;
drop policy if exists "leads_workspace_delete" on public.leads;
drop policy if exists "leads_user_select" on public.leads;
drop policy if exists "leads_user_insert" on public.leads;
drop policy if exists "leads_user_update" on public.leads;
drop policy if exists "leads_user_delete" on public.leads;

create policy "leads_user_select"
  on public.leads for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "leads_user_insert"
  on public.leads for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy "leads_user_update"
  on public.leads for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "leads_user_delete"
  on public.leads for delete
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "agency_settings_workspace_select" on public.agency_settings;
drop policy if exists "agency_settings_workspace_insert" on public.agency_settings;
drop policy if exists "agency_settings_workspace_update" on public.agency_settings;
drop policy if exists "agency_settings_user_select" on public.agency_settings;
drop policy if exists "agency_settings_user_insert" on public.agency_settings;
drop policy if exists "agency_settings_user_update" on public.agency_settings;

create policy "agency_settings_user_select"
  on public.agency_settings for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "agency_settings_user_insert"
  on public.agency_settings for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy "agency_settings_user_update"
  on public.agency_settings for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
