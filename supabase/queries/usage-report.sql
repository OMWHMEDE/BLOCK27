-- BLOCK27 usage report. Paste into the Supabase SQL editor and run.
-- Change the dates on the first line of each query to the window you want.

-- 1. The funnel: how many devices reached each step (since launch).
with w as (select * from public.events where created_at >= '2026-12-01')
select name, count(distinct device_id) as people
from w
group by name
order by people desc;

-- 2. Where they stop: the furthest step each device reached, in app order.
with steps(name, n) as (values
  ('app_open',1),('intro_done',2),('guest_piece_added',3),('guest_outfit_ready',4),
  ('signup_done',5),('onboarding_done',6),('ai_consent',7),('piece_added',8),
  ('wardrobe_5',9),('generate_tapped',10),('outfits_ready',11),('outfit_opened',12),
  ('wore_it',13),('gap_opened',14),('shopping_started',15),('paywall_viewed',16)),
furthest as (
  select e.device_id, max(s.n) as n
  from public.events e join steps s on s.name = e.name
  where e.created_at >= '2026-12-01'
  group by e.device_id)
select s.name as stopped_at, count(*) as people
from furthest f join steps s on s.n = f.n
group by s.name, s.n order by s.n;

-- 3. Coming back: of the devices first seen each day, how many opened the app
--    again on day 1, day 7 and day 14.
with first_seen as (
  select device_id, min(created_at)::date as d0 from public.events group by device_id),
opens as (
  select distinct device_id, created_at::date as d from public.events where name = 'app_open')
select f.d0 as first_day, count(*) as new_people,
  count(*) filter (where exists (select 1 from opens o where o.device_id = f.device_id and o.d = f.d0 + 1)) as back_day_1,
  count(*) filter (where exists (select 1 from opens o where o.device_id = f.device_id and o.d = f.d0 + 7)) as back_day_7,
  count(*) filter (where exists (select 1 from opens o where o.device_id = f.device_id and o.d = f.d0 + 14)) as back_day_14
from first_seen f group by f.d0 order by f.d0;

-- 4. Time to first outfits: minutes from first open to first outfits_ready.
with t as (
  select device_id,
    min(created_at) filter (where name = 'app_open') as opened,
    min(created_at) filter (where name in ('outfits_ready','guest_outfit_ready')) as dressed
  from public.events group by device_id)
select percentile_cont(0.5) within group (order by extract(epoch from dressed - opened) / 60) as median_minutes,
       count(*) filter (where dressed is not null) as people_dressed
from t where dressed is not null;
