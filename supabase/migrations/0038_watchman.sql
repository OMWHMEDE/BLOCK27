-- Watchman: the private guard that watches for abuse and runaway cost, alerts
-- the founder on Telegram, and locks only the accounts that look wrong.
--
-- ai_usage     one row per paid model or render call: who, what, what it cost.
--              The only place real AI spend is added up.
-- watch_alerts one row per thing Watchman raised. dedupe_key keeps the same
--              alert (same kind, same account, same day) from firing twice.
--
-- Both are server-only: RLS on, no grants, written with the service role.
-- Rows tied to an account go with the account (cascade). Idempotent.

create table if not exists public.ai_usage (
  id          bigint generated always as identity primary key,
  created_at  timestamptz not null default now(),
  user_id     uuid references auth.users (id) on delete cascade,
  call        text not null,
  model       text not null,
  input       integer not null default 0,
  output      integer not null default 0,
  cache_write integer not null default 0,
  cache_read  integer not null default 0,
  cost_usd    numeric(12, 6) not null default 0
);
create index if not exists ai_usage_created_idx on public.ai_usage (created_at);
create index if not exists ai_usage_user_created_idx on public.ai_usage (user_id, created_at);
alter table public.ai_usage enable row level security;
revoke all on public.ai_usage from anon, authenticated;

create table if not exists public.watch_alerts (
  id                  bigint generated always as identity primary key,
  created_at          timestamptz not null default now(),
  kind                text not null,
  user_id             uuid references auth.users (id) on delete cascade,
  detail              jsonb not null default '{}'::jsonb,
  dedupe_key          text not null unique,
  status              text not null default 'open'
                      check (status in ('open', 'blocked', 'left', 'auto_locked', 'unlocked', 'info')),
  telegram_message_id bigint,
  decided_at          timestamptz
);
create index if not exists watch_alerts_status_created_idx on public.watch_alerts (status, created_at);
alter table public.watch_alerts enable row level security;
revoke all on public.watch_alerts from anon, authenticated;

-- Watchman reads the sign-up rate from public.users; make that cheap.
create index if not exists users_created_idx on public.users (created_at);
