-- 27 more app languages (35 in all). users.language accepts every code the
-- app and the brain support; keep this list in step with src/lib/lang.ts.
alter table public.users
  drop constraint if exists users_language_check;
alter table public.users
  add constraint users_language_check
  check (language in ('en','fr','ar','es','pt','de','ja','ko','it','nl','pl','sv','da','nb','fi','cs','sk','hu','ro','el','hr','sl','bg','ca','uk','ru','tr','zh-Hans','zh-Hant','id','ms','th','vi','hi','he'));
