# Watchman

Private guard for BLOCK27. It watches for abuse and runaway AI cost, alerts the
founder on Telegram, and locks only the accounts that look wrong.

## What it watches (every 5 minutes)

Account alerts (BLOCK / LEAVE IT buttons; no answer in 10 min = locked):

| Kind | Trigger (env override) |
|---|---|
| upload_burst | 20+ photo uploads in 10 min (`WATCH_UPLOADS_10M`) |
| job_burst | 12+ AI jobs in 10 min (`WATCH_JOBS_10M`) |
| rejected_photos | 4+ photos refused by moderation in 1 h (`WATCH_REJECTS_1H`) |
| user_spend | one account over $3 of AI in 24 h (`WATCH_USER_SPEND_24H`) |

Info alerts (message only, never pause the app):

| Kind | Trigger |
|---|---|
| spend_level | today's AI spend passes $15 / $30 / $50 (`WATCH_SPEND_LEVELS`) |
| signup_wave | 25+ new accounts in 10 min (`WATCH_SIGNUPS_10M`) |

Morning report at 08:00 UTC: yesterday's sign-ups, AI spend by call, top
accounts, alerts. `/status` in the bot chat gives today so far.

Owner accounts (`OWNER_UID`, `PAID_OVERRIDE_UIDS`) are never alerted or locked.

## Pulse (app health, same pass, same chat)

Messages only, each at most once per 3 hours:

| Kind | Trigger |
|---|---|
| pulse_jobs_<kind> | 3+ jobs of a kind failed and at least half of them, last 30 min (with the last error) |
| pulse_jobs_stuck | 3+ jobs queued/running for 15+ min |
| pulse_analysis_stuck | 3+ uploaded pieces not analyzed after 10 min |
| pulse_app_outfits / pulse_app_shopping | phones report 5+ failures, half or more, last hour |
| pulse_silence | 40+ app opens the day before, 0 in the last 3 h |

## How a lock works

A Supabase Auth ban (`ban_duration`). `authenticateRequest` also refuses a
banned user's still-valid token, so the lock bites on the next request. UNLOCK
(or LEAVE IT on a locked account) lifts it. Nothing is deleted.

## Spend

`ai_usage` gets one row per model or render call (`recordAi`, `recordRender`),
priced in `usage.ts`. The account comes from `withUser(...)`, set where a job
or request knows it.

## Setup

1. Vercel env: `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` (plus the existing
   `CRON_SECRET`). The webhook for the buttons sets itself on the first tick.
2. Supabase SQL: run migration `0038_watchman.sql`.
3. Supabase SQL: schedule the tick (pg_cron + pg_net), with the real secret:

```sql
create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.schedule('watchman', '*/5 * * * *', $$
  select net.http_get(
    url := 'https://block27.app/api/watchman/tick',
    headers := jsonb_build_object('Authorization', 'Bearer <CRON_SECRET>')
  );
$$);
```

Check it ran: `select status_code, content from net._http_response order by created desc limit 3;`
