-- What each user actually wore, one outfit per calendar day.
--
-- Written by the app's "Wore it" button. Kept apart from public.outfits on
-- purpose: a new generation deletes the previous outfits, but the record of
-- what was worn must survive it (the brain will read it to avoid repeats, and
-- the home-screen widget shows yesterday's). The pieces are copied in, so the
-- row stands on its own even after the outfit row is gone.
--
-- Owner-only through RLS. Idempotent.

create table if not exists public.worn_outfits (
  user_id    uuid not null references auth.users (id) on delete cascade,
  worn_on    date not null,
  outfit_id  uuid,
  item_ids   uuid[] not null default '{}',
  reasoning  text not null default '',
  created_at timestamptz not null default now(),
  primary key (user_id, worn_on)
);

alter table public.worn_outfits enable row level security;

drop policy if exists "worn_select_own" on public.worn_outfits;
create policy "worn_select_own" on public.worn_outfits
  for select to authenticated using (auth.uid() = user_id);

drop policy if exists "worn_insert_own" on public.worn_outfits;
create policy "worn_insert_own" on public.worn_outfits
  for insert to authenticated with check (auth.uid() = user_id);

drop policy if exists "worn_update_own" on public.worn_outfits;
create policy "worn_update_own" on public.worn_outfits
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "worn_delete_own" on public.worn_outfits;
create policy "worn_delete_own" on public.worn_outfits
  for delete to authenticated using (auth.uid() = user_id);

revoke all on public.worn_outfits from anon;
grant select, insert, update, delete on public.worn_outfits to authenticated;
