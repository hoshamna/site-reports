-- =====================================================================
-- أصيل — سجل التعديلات (Audit log)
-- يسجّل الخادم تلقائياً كل إضافة أو تعديل أو حذف في العهدة والمستندات والإعدادات (ومنها المرتبات):
-- من فعلها، ومتى، والقيمة قبل وبعد. لا يستطيع أحد تعديل السجل أو حذفه من التطبيق.
-- يقرؤه Hosham وGM فقط.
-- يُنفَّذ مرة واحدة في Supabase: SQL Editor ← New query ← الصق ← Run. آمن للتكرار.
-- يحتاج أن يكون custody-guard.sql قد نُفّذ قبله (دالة is_cu_editor).
-- =====================================================================

create table if not exists public.audit_log (
  id         bigserial primary key,
  at         timestamptz not null default now(),
  tbl        text not null,            -- custody | docs | settings
  row_id     text not null,
  op         text not null,            -- insert | update | delete
  actor      uuid default auth.uid(),
  actor_name text,
  old        jsonb,                    -- before (for settings: only the keys that changed)
  new        jsonb                     -- after
);
create index if not exists audit_log_row on public.audit_log (tbl, row_id, at desc);
create index if not exists audit_log_at on public.audit_log (at desc);

alter table public.audit_log enable row level security;
drop policy if exists audit_read on public.audit_log;
create policy audit_read on public.audit_log for select to authenticated using (public.is_cu_editor());
-- no insert/update/delete policies: only the trigger below writes, and nobody can change or remove a line
revoke insert, update, delete, truncate on public.audit_log from anon, authenticated;
grant select on public.audit_log to authenticated;

-- the keys of a JSON object whose values differ between two versions (settings are one big document)
create or replace function public.audit_diff(a jsonb, b jsonb, out o jsonb, out n jsonb)
language sql immutable as $fn$
  select coalesce(jsonb_object_agg(k, a -> k) filter (where a ? k), '{}'::jsonb),
         coalesce(jsonb_object_agg(k, b -> k) filter (where b ? k), '{}'::jsonb)
  from (select k from jsonb_object_keys(coalesce(a, '{}'::jsonb)) k
        union select k from jsonb_object_keys(coalesce(b, '{}'::jsonb)) k) keys
  where (a -> k) is distinct from (b -> k)
$fn$;

create or replace function public.audit_row() returns trigger
language plpgsql security definer set search_path = public as $fn$
declare
  o jsonb := case when tg_op in ('UPDATE','DELETE') then old.data end;
  n jsonb := case when tg_op in ('INSERT','UPDATE') then new.data end;
  rid text := coalesce(case when tg_op = 'DELETE' then old.id else new.id end, '');
  who text;
begin
  if tg_op = 'UPDATE' and o is not distinct from n then return null; end if;
  -- an app save stamps updatedAt every time: a change of that alone is not worth a line
  -- the app stamps updatedAt, its version (appv) and the row's version (v) on every save: those alone are not worth a line
  if tg_op = 'UPDATE' and (o - 'updatedAt' - 'appv' - 'v') is not distinct from (n - 'updatedAt' - 'appv' - 'v') then return null; end if;
  if tg_table_name = 'settings' and tg_op = 'UPDATE' then
    -- (assignments, not «select … into»: the Supabase SQL editor misreads that form)
    o := (select x.o from public.audit_diff(old.data - 'updatedAt' - 'appv', new.data - 'updatedAt' - 'appv') x);
    n := (select x.n from public.audit_diff(old.data - 'updatedAt' - 'appv', new.data - 'updatedAt' - 'appv') x);
  end if;
  begin who := public.my_name(); exception when others then who := null; end;
  insert into public.audit_log (tbl, row_id, op, actor, actor_name, old, new)
  values (tg_table_name, rid, lower(tg_op), auth.uid(), who, o, n);
  return null;
end $fn$;
revoke all on function public.audit_row() from public, anon, authenticated;

do $do$
declare t text;
begin
  foreach t in array array['custody','docs','settings'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists audit_%1$s on public.%1$I', t);
      execute format('create trigger audit_%1$s after insert or update or delete on public.%1$I for each row execute function public.audit_row()', t);
    end if;
  end loop;
end $do$;

-- the history of one row, newest first (what the app shows under «🕘 السجل»)
create or replace function public.audit_of(p_tbl text, p_id text)
returns setof public.audit_log language sql stable security invoker set search_path = public as $fn$
  select * from public.audit_log where tbl = p_tbl and row_id = p_id order by at desc, id desc limit 200
$fn$;
revoke all on function public.audit_of(text, text) from public, anon;
grant execute on function public.audit_of(text, text) to authenticated;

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
