-- =====================================================================
-- أصيل — الاستقرار (Dec 2026)
-- ١) نسخة التطبيق: لا يقبل الخادم حفظاً من نسخة أقدم من الحد الأدنى (app_meta.min_app_version)،
--    فلا يكتب جوال لم يُحدَّث ببيانات بقواعد قديمة. الحد الأدنى يضعه النشر التلقائي من ملف min-app-version.txt.
-- ٢) سجل أخطاء التطبيق: كل جوال يسجّل ما يحدث له من أخطاء، ويقرؤها Hosham وGM.
-- ٣) لا كتابة فوق تعديل شخص آخر: لكل حركة عهدة ومستند رقم نسخة (v). الحفظ يرسل الرقم الذي بدأ منه (v0)؛
--    إن كان أحد غيره قد حفظ بعده، يُرفض الحفظ بدل أن يمحو تعديله.
-- آمن للتكرار. يحتاج security-setup.sql وcustody-guard.sql قبله.
-- =====================================================================

-- ---------- ١) نسخة التطبيق ----------
create table if not exists public.app_meta (id text primary key, value bigint not null);
alter table public.app_meta enable row level security;
drop policy if exists app_meta_read on public.app_meta;
create policy app_meta_read on public.app_meta for select to anon, authenticated using (true);
revoke insert, update, delete, truncate on public.app_meta from anon, authenticated;
grant select on public.app_meta to anon, authenticated;
insert into public.app_meta (id, value) values ('min_app_version', 0) on conflict (id) do nothing;

create or replace function public.app_version_guard() returns trigger
language plpgsql security definer set search_path = public as $fn$
declare need bigint; have bigint;
begin
  if auth.uid() is null then return new; end if;            -- the server itself (setup files, scheduled jobs)
  need := coalesce((select value from public.app_meta where id = 'min_app_version'), 0);
  if need <= 0 then return new; end if;
  have := case when (new.data->>'appv') ~ '^\d+$' then (new.data->>'appv')::bigint else 0 end;
  if have < need then
    raise exception 'stale app: version % is older than %; reload the app', have, need using errcode = '42501';
  end if;
  return new;
end $fn$;

do $do$
declare t text;
begin
  foreach t in array array['sites','site_fin','marks','custody','docs','settings','payroll'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists app_version_%1$s on public.%1$I', t);
      execute format('create trigger app_version_%1$s before insert or update on public.%1$I for each row execute function public.app_version_guard()', t);
    end if;
  end loop;
end $do$;

-- ---------- ٢) سجل أخطاء التطبيق ----------
create table if not exists public.app_errors (
  id    bigserial primary key,
  at    timestamptz not null default now(),
  uid   uuid default auth.uid(),
  name  text,
  appv  bigint,
  msg   text not null,
  stack text,
  place text,
  ua    text
);
create index if not exists app_errors_at on public.app_errors (at desc);
alter table public.app_errors enable row level security;
drop policy if exists app_errors_add on public.app_errors;
create policy app_errors_add on public.app_errors for insert to authenticated with check (uid = auth.uid());
drop policy if exists app_errors_read on public.app_errors;
create policy app_errors_read on public.app_errors for select to authenticated using (public.is_cu_editor());
revoke update, delete, truncate on public.app_errors from anon, authenticated;
grant select, insert on public.app_errors to authenticated;
grant usage on sequence public.app_errors_id_seq to authenticated;

-- each phone: at most 30 errors an hour (a loop of errors must not fill the table); older than 90 days removed
create or replace function public.app_errors_trim() returns trigger
language plpgsql security definer set search_path = public as $fn$
begin
  if (select count(*) from public.app_errors where uid = new.uid and at > now() - interval '1 hour') >= 30 then return null; end if;
  new.msg := left(new.msg, 500); new.stack := left(new.stack, 2000); new.place := left(new.place, 200); new.ua := left(new.ua, 200);
  new.name := public.my_name();
  delete from public.app_errors where at < now() - interval '90 days';
  return new;
end $fn$;
drop trigger if exists app_errors_trim on public.app_errors;
create trigger app_errors_trim before insert on public.app_errors for each row execute function public.app_errors_trim();

-- ---------- ٣) لا كتابة فوق تعديل شخص آخر ----------
create or replace function public.row_version_guard() returns trigger
language plpgsql security definer set search_path = public as $fn$
declare cur bigint; base bigint;
begin
  if tg_op = 'INSERT' then
    new.data := (new.data - 'v0') || jsonb_build_object('v', 1);
    return new;
  end if;
  cur := case when (old.data->>'v') ~ '^\d+$' then (old.data->>'v')::bigint else 0 end;
  -- «force»: a restore from a backup, which is meant to replace what is there
  if auth.uid() is not null and new.data ? 'v0' and new.data->>'v0' <> 'force' then
    base := case when (new.data->>'v0') ~ '^\d+$' then (new.data->>'v0')::bigint else 0 end;
    if base <> cur then
      raise exception 'conflict: changed by someone else (version % now, % sent)', cur, base using errcode = '40001';
    end if;
  end if;
  new.data := (new.data - 'v0') || jsonb_build_object('v', cur + 1);
  return new;
end $fn$;

do $do$
declare t text;
begin
  foreach t in array array['custody','docs'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists row_version_%1$s on public.%1$I', t);
      -- named so it runs after custody_guard (triggers of the same timing run in name order)
      execute format('create trigger row_version_%1$s before insert or update on public.%1$I for each row execute function public.row_version_guard()', t);
    end if;
  end loop;
end $do$;

-- ---------- what has been run on this database ----------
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
