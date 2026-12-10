-- =====================================================================
-- أصيل — الحسابات المالية في الخادم (المرحلة ١، Dec 2026)
-- البند الأول: أرصدة العُهد. الخادم يحسب رصيد العهدة الرئيسية وعهدة كل موظف بنفس قواعد التطبيق تماماً
-- (delta وholderOf في 08-custody-data.js). يقارن التطبيق رقمه برقم الخادم، ويسجّل أي فرق، إلى أن يصبح رقم الخادم المعتمد.
-- آمن للتكرار. يحتاج security-setup.sql قبله.
-- =====================================================================

-- a number the way the app reads one (n() in 03-calc.js): a JSON number, or the number a text starts with, else 0.
-- Thousands separators between digits («1,200», «1 200», «١٬٢٠٠») are dropped and Arabic-Indic digits read (Dec 2026).
create or replace function public.js_num(j jsonb) returns numeric
language sql immutable as $fn$
  select case jsonb_typeof(j)
    when 'number' then (j #>> '{}')::numeric
    when 'string' then coalesce(substring(
        regexp_replace(translate(j #>> '{}', '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹٫', '01234567890123456789.'), '([0-9])[,٬[:space:]](?=[0-9])', '\1', 'g')
        from '^\s*([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)')::numeric, 0)
    else 0 end
$fn$;

-- every movement's effect on each custody: main (العهدة الرئيسية) or an employee's, as the app's delta()
create or replace function public.custody_deltas() returns table (holder text, amount numeric)
language sql stable security definer set search_path = public as $fn$
  with x as (
    select data as d, public.js_num(data -> 'amount') as a,
           coalesce(data ->> 'kind', '') as k,
           (data -> 'hv') = '2'::jsonb as person_on
    from public.custody
    where coalesce(data ->> 'kind', '') <> 'close'
  )
  -- deposits: into the main custody
  select 'main', a from x where k = 'dep'
  union all
  -- invoices paid from a custody (not on credit, not paid by the general manager directly)
  select case when person_on and coalesce(d ->> 'holder', '') not in ('', 'main') then d ->> 'holder' else 'main' end, -a
    from x where k in ('', 'exp') and coalesce(d ->> 'pay', '') not in ('credit', 'gm')
  union all
  -- supplier payments in cash: out of the main custody
  select 'main', -a from x where k = 'spay' and d ->> 'method' = 'cash'
  union all
  -- transfers to an employee (only those made under the employee-custody system): out of main, into his; «back» reverses
  select 'main', case when coalesce(d ->> 'dir', '') <> 'back' then -a else a end
    from x where k = 'xfer' and person_on and coalesce(d ->> 'to', '') <> ''
  union all
  select d ->> 'to', case when coalesce(d ->> 'dir', '') <> 'back' then a else -a end
    from x where k = 'xfer' and person_on and coalesce(d ->> 'to', '') not in ('', 'main')
$fn$;
revoke all on function public.custody_deltas() from public, anon, authenticated;

-- the balances: full-access users get every custody; anyone else only his own
create or replace function public.custody_balances() returns jsonb
language plpgsql stable security definer set search_path = public as $fn$
declare r text := public.my_role(); me text := public.my_name(); out jsonb;
begin
  if r is null then raise exception 'not allowed' using errcode = '42501'; end if;
  select jsonb_build_object(
           'main', case when r = 'admin' then coalesce(round(sum(s) filter (where holder = 'main'), 2), 0) end,
           'holders', coalesce(jsonb_object_agg(holder, round(s, 2)) filter (where holder <> 'main' and (r = 'admin' or holder = me)), '{}'::jsonb))
    into out
    from (select holder, sum(amount) as s from public.custody_deltas() group by holder) t;
  return out;
end $fn$;
revoke all on function public.custody_balances() from public, anon;
grant execute on function public.custody_balances() to authenticated;

-- ---------- what has been run on this database (this file runs last, so its list is the one that stays) ----------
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
    'ledger-setup',    to_regprocedure('public.custody_balances()') is not null)
$fn$;
revoke all on function public.schema_status() from public, anon;
grant execute on function public.schema_status() to authenticated;
