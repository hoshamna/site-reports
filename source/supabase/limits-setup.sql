-- =====================================================================
-- أصيل — حدود الاستخدام لدالتي القراءة الذكية (read-doc) والإشعارات (push)
-- • لا يستعملهما إلا مستخدم له حساب في التطبيق (لا يكفي أي تسجيل في Supabase).
-- • حد لعدد الطلبات لكل مستخدم: القراءة 60 كل 10 دقائق و400 في اليوم، والإشعارات 30 كل 10 دقائق.
--   يحمي مفتاح Anthropic من الاستهلاك لو تسرّب دخول أحدهم.
-- يُنفَّذ مرة واحدة في Supabase: SQL Editor ← New query ← الصق ← Run. آمن للتكرار.
-- =====================================================================
create table if not exists public.api_usage (
  id   bigserial primary key,
  uid  uuid not null,
  kind text not null,
  at   timestamptz not null default now()
);
create index if not exists api_usage_k on public.api_usage (uid, kind, at desc);
alter table public.api_usage enable row level security;   -- no policies: only the function below touches it
revoke all on public.api_usage from anon, authenticated;

-- one use of p_kind by the signed-in user: true if allowed (and counted), false if over the limit or not an app user
create or replace function public.api_take(p_kind text) returns boolean
language plpgsql security definer set search_path = public as $fn$
declare u uuid := auth.uid(); n10 int; nday int; lim10 int; limday int;
begin
  if u is null or public.my_role() is null then return false; end if;
  lim10  := case p_kind when 'read' then 60 when 'push' then 30 else 20 end;
  limday := case p_kind when 'read' then 400 when 'push' then 300 else 100 end;
  select count(*) filter (where at > now() - interval '10 minutes'), count(*) into n10, nday
    from public.api_usage where uid = u and kind = p_kind and at > now() - interval '1 day';
  if n10 >= lim10 or nday >= limday then return false; end if;
  insert into public.api_usage (uid, kind) values (u, p_kind);
  delete from public.api_usage where uid = u and at < now() - interval '2 days';
  return true;
end $fn$;
revoke all on function public.api_take(text) from public, anon;
grant execute on function public.api_take(text) to authenticated;

-- ---------- what has been run on this database (the app shows it under الإعدادات ← قاعدة البيانات) ----------
-- the same function in each setup file: whichever ran last keeps it up to date
create or replace function public.schema_status() returns jsonb
language sql stable security definer set search_path = public as $fn$
  select jsonb_build_object(
    'security-setup',  to_regprocedure('public.my_role()') is not null,
    'backup-setup',    to_regclass('public.backups') is not null,
    'reminders-setup', to_regclass('public.app_secrets') is not null,
    'docs-setup',      to_regclass('public.docs') is not null,
    'custody-guard',   to_regprocedure('public.is_cu_editor()') is not null,
    'audit-setup',     to_regclass('public.audit_log') is not null,
    'payroll-setup',   to_regclass('public.payroll') is not null,
    'limits-setup',    to_regprocedure('public.api_take(text)') is not null,
    'stability-setup', to_regclass('public.app_errors') is not null)
$fn$;
revoke all on function public.schema_status() from public, anon;
grant execute on function public.schema_status() to authenticated;

-- the key that makes sign-in passwords unguessable (read only by the accounts function on the server); made once, never changed
create table if not exists public.app_secrets (id text primary key, value text not null);
alter table public.app_secrets enable row level security;
revoke all on public.app_secrets from anon, authenticated;
insert into public.app_secrets (id, value)
values ('pin_pepper', replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''))
on conflict (id) do nothing;
