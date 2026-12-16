-- =====================================================================
-- أصيل — دفعة الأمان الثانية (ديسمبر 2026، بعد مراجعة الكود)
-- يُنفَّذ تلقائياً من GitHub بعد الملفات الأخرى، أو يدوياً: SQL Editor ← New query ← الصق ← Run. آمن للتكرار.
--  1) النسخ الاحتياطية: يقرؤها Hosham وGM فقط (فيها المرتبات).
--  2) الصور والملفات: الملفات المرتبطة بالعهدة والمالية والمستندات والمرتبات «خاصة»؛ يراها صاحبها ومن يرى حركتها
--     في العهدة والإدارة فقط. صور المواقع يراها الجميع كما هي. ولا يستبدل ملفاً موجوداً إلا الإدارة.
--  3) محاولات الدخول تُعدّ في قاعدة البيانات دفعة واحدة، فلا تتجاوز المحاولات المتزامنة الحد (5).
--  4) الحسابات التي لم تدخل منذ تغيير كلمة المرور (7 ديسمبر) ما زالت على الصيغة القديمة المعروفة: تُقفل مرة واحدة
--     ويظهر عليها في المستخدمين «يحتاج رمزاً جديداً»، فتعطيه الإدارة رمزاً جديداً.
-- يحتاج أن تكون الملفات السابقة قد نُفّذت (is_cu_editor من custody-guard.sql).
-- =====================================================================

-- ---------- 1) النسخ الاحتياطية ----------
drop policy if exists backups_read on public.backups;
create policy backups_read on public.backups for select to authenticated using (public.is_cu_editor());

-- ---------- 2) الملفات الخاصة ----------
create table if not exists public.media_private (name text primary key, at timestamptz not null default now());
alter table public.media_private enable row level security;
revoke all on public.media_private from anon, authenticated;

-- the file ids a row refers to (the app keeps them as "fileId" and "coverId", as the backup does)
create or replace function public.media_ids(j jsonb) returns setof text
language sql immutable set search_path = public as $fn$
  select distinct m[1] from regexp_matches(coalesce(j, '{}'::jsonb)::text, '"(?:fileId|coverId)": ?"([^"]+)"', 'g') as m
  where m[1] <> '__logo'
$fn$;

create or replace function public.media_mark() returns trigger
language plpgsql security definer set search_path = public as $fn$
begin
  insert into public.media_private (name) select public.media_ids(new.data) on conflict do nothing;
  return null;
end $fn$;
revoke all on function public.media_mark() from public, anon, authenticated;

do $do$
declare t text;
begin
  foreach t in array array['custody', 'site_fin', 'docs', 'payroll'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists media_mark on public.%I', t);
      execute format('create trigger media_mark after insert or update on public.%I for each row execute function public.media_mark()', t);
      execute format('insert into public.media_private (name) select public.media_ids(data) from public.%I on conflict do nothing', t);
    end if;
  end loop;
end $do$;

create or replace function public.media_is_private(p_name text) returns boolean
language sql stable security definer set search_path = public as $fn$
  select exists (select 1 from public.media_private where name = p_name)
$fn$;
revoke all on function public.media_is_private(text) from public, anon;
grant execute on function public.media_is_private(text) to authenticated;

drop policy if exists media_read on storage.objects;
drop policy if exists media_upload on storage.objects;
drop policy if exists media_update on storage.objects;
drop policy if exists media_delete on storage.objects;
-- read: the management; the one who uploaded it; anyone for a file that is not private (site photos); and an employee
-- for a file of a custody entry he can see (that check runs under his own custody rules)
create policy media_read on storage.objects for select to authenticated using (
  bucket_id = 'media' and public.my_role() is not null and (
    public.my_role() = 'admin'
    or owner_id = auth.uid()::text
    or not public.media_is_private(name)
    or exists (select 1 from public.custody c where position(objects.name in c.data::text) > 0)));
create policy media_upload on storage.objects for insert to authenticated with check (bucket_id = 'media' and public.my_role() is not null);
-- replacing a file that exists: the management only (an employee could otherwise swap a reviewed invoice's picture)
create policy media_update on storage.objects for update to authenticated using (bucket_id = 'media' and public.my_role() = 'admin');
create policy media_delete on storage.objects for delete to authenticated using (bucket_id = 'media' and public.my_role() = 'admin');

-- ---------- 3) محاولات الدخول ----------
-- Called by the accounts function (service key) only. login_begin counts the attempt BEFORE the PIN is checked, under a
-- row lock, so a hundred requests sent at once still get only 5 tries; login_end clears the count on success, locks the
-- account after the 5th wrong PIN, or gives the attempt back when the check itself failed (Auth busy or down).
create or replace function public.login_begin(p_id text, p_max int default 5, p_lock_ms bigint default 900000) returns jsonb
language plpgsql security definer set search_path = public as $fn$
declare d jsonb; f int; u bigint; t bigint := (extract(epoch from clock_timestamp()) * 1000)::bigint;
begin
  perform 1 from public.profiles where id = p_id for update;
  if not found then return jsonb_build_object('error', 'no user'); end if;
  d := coalesce((select data from public.profiles where id = p_id), '{}'::jsonb);
  if coalesce(d->>'pwReset', '') = 'true' then return jsonb_build_object('error', 'reset'); end if;
  u := case when d->>'lockUntil' ~ '^[0-9]+$' then (d->>'lockUntil')::bigint else 0 end;
  if u > t then return jsonb_build_object('locked', true, 'until', u); end if;
  f := case when d->>'fails' ~ '^[0-9]+$' then (d->>'fails')::int else 0 end;
  if f >= p_max then
    u := t + p_lock_ms;
    update public.profiles set data = (d - 'fails') || jsonb_build_object('lockUntil', u) where id = p_id;
    return jsonb_build_object('locked', true, 'until', u);
  end if;
  update public.profiles set data = (d - 'lockUntil') || jsonb_build_object('fails', f + 1) where id = p_id;
  return jsonb_build_object('n', f + 1);
end $fn$;

-- p_ok: true = right PIN, false = wrong PIN, null = the check could not be made (the attempt is given back)
create or replace function public.login_end(p_id text, p_ok boolean, p_max int default 5, p_lock_ms bigint default 900000) returns jsonb
language plpgsql security definer set search_path = public as $fn$
declare d jsonb; f int; u bigint; t bigint := (extract(epoch from clock_timestamp()) * 1000)::bigint;
begin
  perform 1 from public.profiles where id = p_id for update;
  d := coalesce((select data from public.profiles where id = p_id), '{}'::jsonb);
  f := case when d->>'fails' ~ '^[0-9]+$' then (d->>'fails')::int else 0 end;
  if p_ok then
    update public.profiles set data = d - 'fails' - 'lockUntil' || '{"pw3":true}'::jsonb where id = p_id;
    return '{}'::jsonb;
  end if;
  if p_ok is null then
    update public.profiles set data = (d - 'fails') || case when f > 1 then jsonb_build_object('fails', f - 1) else '{}'::jsonb end where id = p_id;
    return '{}'::jsonb;
  end if;
  if f >= p_max then
    u := t + p_lock_ms;
    update public.profiles set data = (d - 'fails') || jsonb_build_object('lockUntil', u) where id = p_id;
    return jsonb_build_object('locked', true, 'until', u);
  end if;
  return jsonb_build_object('left', p_max - f);
end $fn$;
-- the first sign-in of an account still in the old PIN list: the same counting before the PIN is checked
create or replace function public.legacy_claim_begin(p_id text, p_max int default 10) returns jsonb
language plpgsql security definer set search_path = public as $fn$
declare f int;
begin
  perform 1 from public.legacy_pins where id = p_id for update;
  if not found then return jsonb_build_object('error', 'no legacy'); end if;
  f := coalesce((select fails from public.legacy_pins where id = p_id), 0);
  if f >= p_max then return jsonb_build_object('locked', true); end if;
  update public.legacy_pins set fails = f + 1 where id = p_id;
  return jsonb_build_object('n', f + 1);
end $fn$;
revoke all on function public.legacy_claim_begin(text, int) from public, anon, authenticated;
grant execute on function public.legacy_claim_begin(text, int) to service_role;

revoke all on function public.login_begin(text, int, bigint), public.login_end(text, boolean, int, bigint) from public, anon, authenticated;
grant execute on function public.login_begin(text, int, bigint), public.login_end(text, boolean, int, bigint) to service_role;

-- ---------- 4) إنهاء صيغة كلمة المرور القديمة (مرة واحدة فقط) ----------
-- An account whose last sign-in is before the new password form went live (and whose password was not set since) may
-- still have the old, guessable Auth password. Its Auth password is replaced by a random one, and the account is marked:
-- it cannot sign in until the management gives it a new PIN (الإعدادات ← المستخدمون). Hosham's and GM's accounts are
-- left alone, so the management is never locked out. Runs once: a mark in app_secrets stops it running again.
do $do$
declare n int := 0; cut timestamptz := timestamptz '2026-12-08 00:00:00+04';
begin
  if exists (select 1 from public.app_secrets where id = 'pw_retired') then return; end if;
  create temp table _old on commit drop as
    select p.id, p.auth_id from public.profiles p join auth.users u on u.id = p.auth_id
    where greatest(u.last_sign_in_at, u.updated_at, '-infinity'::timestamptz) < cut
      and not exists (select 1 from public.cu_editors e where e.profile_id = p.id);
  update public.profiles p set data = coalesce(p.data, '{}'::jsonb) - 'fails' - 'lockUntil' || '{"pwReset":true}'::jsonb
    where p.id in (select id from _old);
  get diagnostics n = row_count;
  begin
    update auth.users set encrypted_password = extensions.crypt(gen_random_uuid()::text || gen_random_uuid()::text, extensions.gen_salt('bf'))
      where id in (select auth_id from _old);
  exception when others then
    raise warning 'old passwords could not be replaced (%); the accounts are still marked and cannot sign in through the app', sqlerrm;
  end;
  insert into public.app_secrets (id, value) values ('pw_retired', now()::text || ' · ' || n || ' accounts');
end $do$;

-- who holds the two special rights (Dec 2026 review): they are kept by account id, so if Hesham's or GM's account were
-- ever made again, the right would silently stay with the old one. The app shows a warning when either list is empty
-- or points to an account that no longer exists; the management only.
create or replace function public.roles_status() returns jsonb
language plpgsql stable security definer set search_path = public as $fn$
begin
  if public.my_role() is distinct from 'admin' then raise exception 'not allowed' using errcode = '42501'; end if;
  return jsonb_build_object(
    'editors', (select coalesce(jsonb_agg(p.name order by p.name), '[]'::jsonb) from public.cu_editors e join public.profiles p on p.id = e.profile_id),
    'editorsGone', (select count(*) from public.cu_editors e where not exists (select 1 from public.profiles p where p.id = e.profile_id)),
    'gm', (select coalesce(jsonb_agg(p.name), '[]'::jsonb) from public.gm_account g join public.profiles p on p.id = g.profile_id),
    'gmGone', (select count(*) from public.gm_account g where not exists (select 1 from public.profiles p where p.id = g.profile_id)));
end $fn$;
revoke all on function public.roles_status() from public, anon;
grant execute on function public.roles_status() to authenticated;

-- what has been run on this database (الإعدادات ← قاعدة البيانات); the copy in the last file run is the one kept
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
    'stability-setup', to_regclass('public.app_errors') is not null,
    'ledger-setup',    to_regprocedure('public.custody_balances()') is not null,
    'security2-setup', to_regprocedure('public.login_begin(text,integer,bigint)') is not null,
    'vo-setup',        to_regclass('public.vo_links') is not null,
    'perms-setup',     to_regclass('public.emp_docs') is not null)
$fn$;
revoke all on function public.schema_status() from public, anon;
grant execute on function public.schema_status() to authenticated;

-- النتيجة: الحسابات التي تحتاج رمزاً جديداً
select name as "يحتاج رمزاً جديداً" from public.profiles where coalesce(data->>'pwReset', '') = 'true' order by 1;
