-- What users tell us, from Settings > Tell us.
--
-- The app writes a row straight through RLS: a signed-in user can insert their
-- own feedback and nothing else. Nobody can read it back from the app (no
-- select policy); it is read in the Supabase dashboard only. No admin screen.
-- Deleted with the account (cascade).
--
-- Idempotent.

create table if not exists public.feedback (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  message     text not null check (char_length(btrim(message)) between 1 and 1000),
  app_version text check (app_version is null or char_length(app_version) <= 20),
  platform    text check (platform is null or char_length(platform) <= 10),
  created_at  timestamptz not null default now()
);

create index if not exists feedback_created_at_idx on public.feedback (created_at desc);

alter table public.feedback enable row level security;

drop policy if exists "feedback_insert_own" on public.feedback;
create policy "feedback_insert_own" on public.feedback
  for insert to authenticated with check (auth.uid() = user_id);

revoke all on public.feedback from anon;
revoke all on public.feedback from authenticated;
grant insert on public.feedback to authenticated;
