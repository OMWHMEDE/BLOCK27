-- Pre-launch security check, Dec 2026. Closes the money and storage drains found
-- by reading the app the way an attacker would. Idempotent.

-- ---------------------------------------------------------------------------
-- 1. Storage: clients can't write into the photo bucket any more.
--    Before, a signed-in user could upload any number of files of any size into
--    their own folder with the anon key, skipping the app — enough to fill the
--    project's storage and break uploads for everyone. Now every write comes
--    from the server (service role), after its checks. The one exception is the
--    profile picture, a single fixed file that is overwritten. Reads and deletes
--    of your own files are unchanged. The bucket also refuses non-images and
--    anything over 15 MB, whoever writes.
-- ---------------------------------------------------------------------------
update storage.buckets
  set file_size_limit = 15728640,
      allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']
  where id = 'user-photos';

drop policy if exists "user_photos_insert_own" on storage.objects;
drop policy if exists "user_photos_update_own" on storage.objects;
drop policy if exists "user_photos_avatar_insert_own" on storage.objects;
drop policy if exists "user_photos_avatar_update_own" on storage.objects;

create policy "user_photos_avatar_insert_own" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'user-photos'
    and name = auth.uid()::text || '/avatar.jpg'
  );
create policy "user_photos_avatar_update_own" on storage.objects
  for update to authenticated using (
    bucket_id = 'user-photos'
    and name = auth.uid()::text || '/avatar.jpg'
  );

-- ---------------------------------------------------------------------------
-- 2. Garments: rows are written by the server only.
--    Before, a user could insert garment rows or flip a garment back to
--    'pending' with the anon key, then call analyze again — an AI call every
--    time, forever. The app only ever reads and deletes its garments.
-- ---------------------------------------------------------------------------
drop policy if exists "garments_insert_own" on public.garments;
drop policy if exists "garments_update_own" on public.garments;
revoke insert, update on public.garments from anon, authenticated;

alter table public.garments add column if not exists analyzing_at timestamptz;
alter table public.garments add column if not exists analyze_attempts integer not null default 0;

-- The analysis claim, as the service role, for one user's garment. pending ->
-- analyzing; or, with p_reclaim, re-taking a row stranded in 'analyzing' only
-- after longer than any live call can run (the route's limit is 60s). Three
-- attempts per garment, then it is rejected rather than retried forever.
create or replace function public.claim_garment_analysis(
  p_user_id    uuid,
  p_garment_id uuid,
  p_reclaim    boolean
) returns table (id uuid, photo_path text)
language plpgsql
security definer
set search_path = public
as $$
begin
  return query
  update public.garments g
     set status = 'analyzing',
         analyzing_at = now(),
         analyze_attempts = g.analyze_attempts + 1
   where g.id = p_garment_id
     and g.user_id = p_user_id
     and g.analyze_attempts < 3
     and (
       g.status = 'pending'
       or (p_reclaim
           and g.status = 'analyzing'
           and (g.analyzing_at is null or g.analyzing_at < now() - interval '75 seconds'))
     )
  returning g.id, g.photo_path;

  if not found then
    update public.garments g
       set status = 'rejected',
           reject_reason = 'Couldn''t read that one. Try another photo.'
     where g.id = p_garment_id
       and g.user_id = p_user_id
       and g.status = 'pending'
       and g.analyze_attempts >= 3;
  end if;
end;
$$;

revoke all on function public.claim_garment_analysis(uuid, uuid, boolean) from public;
grant execute on function public.claim_garment_analysis(uuid, uuid, boolean) to service_role;

-- ---------------------------------------------------------------------------
-- 3. Upload attempts: one row per garment upload attempt, written by the server
--    before the moderation gate. Deleting a piece frees its slot, so the piece
--    cap alone never limited attempts. Capped in code: 40 for a free account,
--    for good; 300 per billing month on a paid one. Server-only.
-- ---------------------------------------------------------------------------
create table if not exists public.upload_ledger (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists upload_ledger_user_created_idx
  on public.upload_ledger (user_id, created_at);
alter table public.upload_ledger enable row level security;
revoke all on public.upload_ledger from anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. Events: a flood guard. The endpoint is open (guests track too), so the
--    server counts what one network wrote in the last 10 minutes. ip_hash is a
--    one-way hash, kept only for that; received_at is the server's clock (the
--    event's own time can be up to a week old).
-- ---------------------------------------------------------------------------
alter table public.events add column if not exists ip_hash text;
alter table public.events add column if not exists received_at timestamptz not null default now();
create index if not exists events_ip_received_idx on public.events (ip_hash, received_at);

-- ---------------------------------------------------------------------------
-- 5. Usage refunds are server-only. release_usage let a signed-in user give
--    themselves back a reserved slot. The hard caps (ledgers and triggers) still
--    held, but nothing on the client should touch the counters.
-- ---------------------------------------------------------------------------
revoke execute on function public.release_usage(text, timestamptz) from authenticated;
