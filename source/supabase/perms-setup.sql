-- Rights given person by person (Dec 2026): «employee documents» and «payroll».
-- Hesham and GM (cu_editors) always hold both; anyone else holds a right only while it is ticked on his account
-- (profiles.data: permDocs / permPay), which only Hesham and GM can tick (the accounts function checks).
-- Needs custody-guard.sql (is_cu_editor), payroll-setup.sql and security2-setup.sql run before it.

create or replace function public.has_perm(p text) returns boolean
language sql stable security definer set search_path = public as $fn$
  select public.is_cu_editor() or exists (
    select 1 from public.profiles pr where pr.auth_id = auth.uid()
      and coalesce(pr.data ->> case p when 'docs' then 'permDocs' when 'pay' then 'permPay' else '-' end, '') = 'true')
$fn$;
revoke all on function public.has_perm(text) from public, anon;
grant execute on function public.has_perm(text) to authenticated;

-- payroll: Hesham, GM, and whoever holds the payroll right (approving stays GM's alone: approve_payroll)
drop policy if exists payroll_all on public.payroll;
create policy payroll_all on public.payroll for all to authenticated using (public.has_perm('pay')) with check (public.has_perm('pay'));
drop policy if exists pay_appr_read on public.pay_approvals;
create policy pay_appr_read on public.pay_approvals for select to authenticated using (public.has_perm('pay'));

-- employee documents: one row per person (name and job copied, so the right shows no salary)
create table if not exists public.emp_docs (
  id         text primary key,
  data       jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.emp_docs enable row level security;
drop policy if exists emp_docs_all on public.emp_docs;
create policy emp_docs_all on public.emp_docs for all to authenticated using (public.has_perm('docs')) with check (public.has_perm('docs'));
revoke all on public.emp_docs from anon;
grant select, insert, update, delete on public.emp_docs to authenticated;
do $do$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'emp_docs')
     and exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    execute 'alter publication supabase_realtime add table public.emp_docs';
  end if;
exception when others then null;
end $do$;

-- the documents' pictures are private: only those who hold the right (or the management) can open them
drop trigger if exists media_mark on public.emp_docs;
create trigger media_mark after insert or update on public.emp_docs for each row execute function public.media_mark();
insert into public.media_private (name) select public.media_ids(data) from public.emp_docs on conflict do nothing;

drop policy if exists media_read on storage.objects;
create policy media_read on storage.objects for select to authenticated using (
  bucket_id = 'media' and public.my_role() is not null and (
    public.my_role() = 'admin'
    or owner_id = auth.uid()::text
    or not public.media_is_private(name)
    or exists (select 1 from public.custody c where position(objects.name in c.data::text) > 0)
    or (public.has_perm('docs') and exists (select 1 from public.emp_docs d where position(objects.name in d.data::text) > 0))));

-- documents ending within 30 days, or ended: for the daily phone notice
-- which document (employee, document, end date) a notice was already sent about: a renewal (new end date) starts afresh
create table if not exists public.docs_notified (emp_id text not null, doc text not null, exp text not null, at timestamptz not null default now(), primary key (emp_id, doc, exp));
alter table public.docs_notified enable row level security;
revoke all on public.docs_notified from public, anon, authenticated;
grant all on public.docs_notified to service_role;
create or replace function public.docs_mark_notified(items jsonb) returns void
language sql security definer set search_path = public as $fn$
  insert into public.docs_notified (emp_id, doc, exp)
  select i ->> 'id', i ->> 'doc', i ->> 'exp' from jsonb_array_elements(case when jsonb_typeof(items) = 'array' then items else '[]'::jsonb end) i
  where coalesce(i ->> 'id', '') <> '' and coalesce(i ->> 'doc', '') <> '' and coalesce(i ->> 'exp', '') <> ''
  on conflict do nothing
$fn$;
revoke all on function public.docs_mark_notified(jsonb) from public, anon, authenticated;
grant execute on function public.docs_mark_notified(jsonb) to service_role;

create or replace function public.docs_expiring() returns jsonb
language sql stable security definer set search_path = public as $fn$
  select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'name', e.data ->> 'name', 'doc', k.key,
           'seen', exists (select 1 from public.docs_notified n where n.emp_id = e.id and n.doc = k.key and n.exp = k.value ->> 'exp'), 'label', coalesce(nullif(k.value ->> 'label', ''), case k.key when 'eid' then 'الهوية' when 'pass' then 'الجواز' when 'wp' then 'بطاقة العمل' when 'res' then 'الإقامة' else 'وثيقة' end),
           'exp', k.value ->> 'exp', 'days', (k.value ->> 'exp')::date - (now() at time zone 'Asia/Dubai')::date)
         order by (k.value ->> 'exp')::date), '[]'::jsonb)
  from public.emp_docs e, jsonb_each(case when jsonb_typeof(e.data -> 'docs') = 'object' then e.data -> 'docs' else '{}'::jsonb end) k
  where coalesce(e.data ->> 'active', 'true') <> 'false'
    and coalesce(k.value ->> 'exp', '') ~ '^\d{4}-\d{2}-\d{2}$'
    and (k.value ->> 'exp')::date - (now() at time zone 'Asia/Dubai')::date <= 30
$fn$;
revoke all on function public.docs_expiring() from public, anon, authenticated;
grant execute on function public.docs_expiring() to service_role;

-- who gets that notice: Hesham, GM and whoever holds the documents right
create or replace function public.docs_alert_ids() returns setof text
language sql stable security definer set search_path = public as $fn$
  select profile_id from public.cu_editors
  union
  select id from public.profiles where coalesce(data ->> 'permDocs', '') = 'true'
$fn$;
revoke all on function public.docs_alert_ids() from public, anon, authenticated;
grant execute on function public.docs_alert_ids() to service_role;

-- every day at 9 in the morning, UAE time (05:00 UTC); the push function decides whether today is a day to remind
do $do$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule('aseel-docs-expiry') where exists (select 1 from cron.job where jobname = 'aseel-docs-expiry');
    perform cron.schedule('aseel-docs-expiry', '0 5 * * *', $job$
      select net.http_post(
        url     := 'https://stbwyyhttjzfhdwsnrws.supabase.co/functions/v1/push',
        headers := '{"content-type":"application/json"}'::jsonb,
        body    := jsonb_build_object('action', 'docs-expiry', 'key', (select value from public.app_secrets where id = 'cron')))
    $job$);
  end if;
exception when others then null;
end $do$;
