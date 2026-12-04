-- Product usage events: one row per step a person takes in the app
-- ("first piece added", "outfits ready", "opened the Gap"...). This is how we
-- see where people start, where they stop and who comes back.
--
-- What is NOT here: no photos, no text the user typed, no email, no IP. A row is
-- a step name, a few small numbers/labels (props), a random per-install device id,
-- and the user id once they have an account. Written only by the server
-- (/api/events, service role); nobody can read or write it from the app.
-- Rows tied to an account go with the account (cascade). Idempotent.

create table if not exists public.events (
  id          bigint generated always as identity primary key,
  created_at  timestamptz not null default now(),
  device_id   text not null,
  user_id     uuid references auth.users (id) on delete cascade,
  name        text not null,
  props       jsonb not null default '{}'::jsonb,
  app_version text,
  platform    text
);

alter table public.events enable row level security;
revoke all on public.events from anon, authenticated;

create index if not exists events_name_created_idx on public.events (name, created_at);
create index if not exists events_device_created_idx on public.events (device_id, created_at);
create index if not exists events_user_created_idx on public.events (user_id, created_at);
