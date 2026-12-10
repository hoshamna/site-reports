-- =====================================================================
-- أصيل — المرتبات في جداول مستقلة، واعتماد المدير العام من الخادم
-- • payroll: سطر لكل موظف (staff:<id>)، ولمسودة كل شهر (draft:<الشهر>)، وللمرحّل الثابت (carry)، ولتنبيه الاعتماد (ask:<الشهر>).
--   كل سطر يُحفظ وحده، فلا يمسح جهازٌ تعديلات جهاز آخر كما كان يحدث مع ملف الإعدادات المشترك.
--   يقرؤه ويكتبه Hosham وGM فقط.
-- • pay_approvals: اعتماد كل شهر. لا يكتبه أحد من التطبيق مباشرة؛ فقط الدالتان approve_payroll وunapprove_payroll،
--   ولا تقبلانه إلا من حساب المدير العام (GM).
-- • ينقل البيانات الموجودة الآن في الإعدادات (staff, payDraft, payCarry, payAsk, payAppr) ثم يحذفها منها.
-- يُنفَّذ مرة واحدة في Supabase: SQL Editor ← New query ← الصق ← Run. آمن للتكرار.
-- يحتاج أن يكون custody-guard.sql قد نُفّذ قبله (دالة is_cu_editor).
-- =====================================================================

create table if not exists public.payroll (
  id         text primary key,
  data       jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
create table if not exists public.pay_approvals (
  id         text primary key,             -- الشهر، مثل 2026-11
  data       jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.payroll enable row level security;
alter table public.pay_approvals enable row level security;
drop policy if exists payroll_all on public.payroll;
create policy payroll_all on public.payroll for all to authenticated using (public.is_cu_editor()) with check (public.is_cu_editor());
drop policy if exists pay_appr_read on public.pay_approvals;
create policy pay_appr_read on public.pay_approvals for select to authenticated using (public.is_cu_editor());
revoke all on public.payroll, public.pay_approvals from anon;
grant select, insert, update, delete on public.payroll to authenticated;
grant select on public.pay_approvals to authenticated;
revoke insert, update, delete, truncate on public.pay_approvals from authenticated;

-- the general manager's account, kept by its account id (Dec 2026 review: no longer by its name, so renaming another
-- account to «GM» gives it nothing). Filled once from the account named GM or «المدير العام»; a new GM account later
-- is added here by hand: insert into public.gm_account values ('<profile id>');
create table if not exists public.gm_account (profile_id text primary key);
alter table public.gm_account enable row level security;
revoke all on public.gm_account from anon, authenticated;
insert into public.gm_account (profile_id)
  select id from public.profiles where lower(trim(name)) in ('gm', 'المدير العام')
  and not exists (select 1 from public.gm_account)
on conflict do nothing;
create or replace function public.is_gm() returns boolean
language sql stable security definer set search_path = public as $fn$
  select exists (select 1 from public.gm_account g join public.profiles p on p.id = g.profile_id where p.auth_id = auth.uid())
$fn$;
revoke all on function public.is_gm() from public, anon;
grant execute on function public.is_gm() to authenticated;

-- GM approves a month: the app sends the sheet's total and fingerprint; the server adds who and when
create or replace function public.approve_payroll(p_month text, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = public as $fn$
declare d jsonb;
begin
  if not public.is_gm() then raise exception 'only the general manager can approve the payroll' using errcode = '42501'; end if;
  if p_month !~ '^\d{4}-\d{2}$' then raise exception 'bad month'; end if;
  d := coalesce(p_data, '{}'::jsonb) - 'by' - 'at' - 'date'
       || jsonb_build_object('by', public.my_name(), 'at', (extract(epoch from now()) * 1000)::bigint,
                             'date', to_char(now() at time zone 'Asia/Dubai', 'YYYY-MM-DD'));
  insert into public.pay_approvals (id, data, updated_at) values (p_month, d, now())
    on conflict (id) do update set data = excluded.data, updated_at = now();
  return d;
end $fn$;
create or replace function public.unapprove_payroll(p_month text) returns void
language plpgsql security definer set search_path = public as $fn$
begin
  if not public.is_gm() then raise exception 'only the general manager can cancel an approval' using errcode = '42501'; end if;
  delete from public.pay_approvals where id = p_month;
end $fn$;
revoke all on function public.approve_payroll(text, jsonb), public.unapprove_payroll(text) from public, anon;
grant execute on function public.approve_payroll(text, jsonb), public.unapprove_payroll(text) to authenticated;

-- realtime: both devices see each other's changes at once
do $do$ begin
  begin alter publication supabase_realtime add table public.payroll; exception when others then null; end;
  begin alter publication supabase_realtime add table public.pay_approvals; exception when others then null; end;
end $do$;

-- the audit log covers these tables too (when audit-setup.sql has been run)
do $do$ begin
  if to_regproc('public.audit_row') is not null then
    drop trigger if exists audit_payroll on public.payroll;
    create trigger audit_payroll after insert or update or delete on public.payroll for each row execute function public.audit_row();
    drop trigger if exists audit_pay_approvals on public.pay_approvals;
    create trigger audit_pay_approvals after insert or update or delete on public.pay_approvals for each row execute function public.audit_row();
  end if;
end $do$;

-- move what is in the settings today (once; the keys are then removed from the settings)
do $do$
declare s jsonb; e jsonb; i int := 0; k text; v jsonb;
begin
  s := (select data from public.settings where id = 'company');
  if s is null then return; end if;
  for e in select * from jsonb_array_elements(coalesce(s->'staff', '[]'::jsonb)) loop
    i := i + 1;
    if coalesce(e->>'id', '') <> '' then
      insert into public.payroll (id, data) values ('staff:' || (e->>'id'), e || jsonb_build_object('ord', i)) on conflict (id) do nothing;
    end if;
  end loop;
  for k, v in select * from jsonb_each(coalesce(s->'payDraft', '{}'::jsonb)) loop
    insert into public.payroll (id, data) values ('draft:' || k, v) on conflict (id) do nothing;
  end loop;
  if s ? 'payCarry' and jsonb_typeof(s->'payCarry') = 'object' then
    insert into public.payroll (id, data) values ('carry', s->'payCarry') on conflict (id) do nothing;
  end if;
  for k, v in select * from jsonb_each(coalesce(s->'payAsk', '{}'::jsonb)) loop
    insert into public.payroll (id, data) values ('ask:' || k, v) on conflict (id) do nothing;
  end loop;
  for k, v in select * from jsonb_each(coalesce(s->'payAppr', '{}'::jsonb)) loop
    insert into public.pay_approvals (id, data) values (k, v) on conflict (id) do nothing;
  end loop;
  update public.settings set data = data - 'staff' - 'payDraft' - 'payCarry' - 'payAsk' - 'payAppr' - 'payOctPaper'
   where id = 'company' and data ?| array['staff','payDraft','payCarry','payAsk','payAppr','payOctPaper'];
end $do$;

-- the daily backups include the payroll (the same function as in docs-setup.sql, plus two tables)
create or replace function public.make_backup(p_kind text default 'auto') returns bigint
language plpgsql security definer set search_path = public as $fn$
declare d jsonb; new_id bigint;
begin
  if auth.uid() is not null and public.my_role() is distinct from 'admin' then
    raise exception 'not allowed';
  end if;
  d := jsonb_build_object(
    'app', 'aseel', 'version', 1, 'at', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'by', 'نسخة تلقائية',
    'sites',   coalesce((select jsonb_object_agg(s.id, coalesce(s.data,'{}'::jsonb) || coalesce(f.data,'{}'::jsonb))
                         from public.sites s left join public.site_fin f on f.id = s.id), '{}'::jsonb),
    'marks',   coalesce((select jsonb_object_agg(id, data) from public.marks), '{}'::jsonb),
    'custody', coalesce((select jsonb_object_agg(id, data) from public.custody), '{}'::jsonb),
    'docs',    coalesce((select jsonb_object_agg(id, data) from public.docs), '{}'::jsonb),
    'payroll', coalesce((select jsonb_object_agg(id, data) from public.payroll), '{}'::jsonb),
    'pay_approvals', coalesce((select jsonb_object_agg(id, data) from public.pay_approvals), '{}'::jsonb),
    'settings',coalesce((select data from public.settings where id = 'company'), '{}'::jsonb));
  insert into public.backups (kind, size, data) values (p_kind, length(d::text), d) returning id into new_id;
  delete from public.backups where kind = 'auto' and id not in (select id from public.backups where kind = 'auto' order by at desc limit 30);
  return new_id;
end $fn$;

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
