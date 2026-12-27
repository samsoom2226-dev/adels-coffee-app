-- Adel's coffee — Idempotent Supabase setup (safe to run even if other tables like "shops" already exist)
-- Run this once in the Supabase SQL Editor. The app auto-seeds on first request.

create table if not exists public.adels_coffee_state (
  id         text primary key,
  data       jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.adels_coffee_state enable row level security;
grant all on table public.adels_coffee_state to service_role;
-- Server routes use SUPABASE_SERVICE_ROLE_KEY / SUPABASE_SECRET_KEY (which bypasses RLS), keeping public access locked down.
