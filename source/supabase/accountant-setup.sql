-- =====================================================================
-- أصيل — طلبات المحاسب (Dec 2026)، في الخادم نفسه لا في الشاشة فقط. آمن للتكرار.
-- ١ لا تاريخ في المستقبل (لكل المستخدمين). ٤ سجل جديد بلا صورة يحتاج سبباً أو سند صرف موقّعاً (إلا المرتبات).
-- ٥ إيداع أو دفع مباشر من المدير العام جديد يحتاج مصدر المال. ٦ الربع الضريبي المقفل لا يقبل إضافة ولا تعديل ولا حذف
-- بتاريخ داخله؛ الإقفال وإعادة الفتح لهشام وGM فقط، وإعادة الفتح بسبب مكتوب، وكل ذلك مسجّل.
-- السجلات القديمة لا تُمس: قاعدتا ٤ و٥ للسجلات المنشأة بعد 27 Dec 2026 20:00 (دبي).
-- يحتاج security-setup.sql وcustody-guard.sql وledger-setup.sql قبله.
-- =====================================================================

create table if not exists public.vat_locks (
  quarter   text primary key,
  p_from    text not null check (p_from ~ '^\d{4}-\d{2}-\d{2}$'),
  p_to      text not null check (p_to ~ '^\d{4}-\d{2}-\d{2}$'),
  locked_by text,
  locked_at timestamptz not null default now()
);
create table if not exists public.vat_lock_log (
  id      bigserial primary key,
  quarter text not null,
  action  text not null check (action in ('lock', 'reopen')),
  by_name text,
  reason  text,
  at      timestamptz not null default now()
);
alter table public.vat_locks enable row level security;
alter table public.vat_lock_log enable row level security;
revoke all on public.vat_locks, public.vat_lock_log from anon, authenticated;   -- only through the functions below

create or replace function public.acct_today() returns text
language sql stable as $fn$ select to_char(now() at time zone 'Asia/Dubai', 'YYYY-MM-DD') $fn$;
create or replace function public.acct_locked(d text) returns boolean
language sql stable security definer set search_path = public as $fn$
  select coalesce(d, '') ~ '^\d{4}-\d{2}-\d{2}$' and exists (select 1 from public.vat_locks where d between p_from and p_to)
$fn$;
revoke all on function public.acct_locked(text) from public, anon;
grant execute on function public.acct_locked(text) to authenticated;   -- the rules below run as the user

create or replace function public.vat_locks_list() returns jsonb
language plpgsql stable security definer set search_path = public as $fn$
begin
  if public.my_role() is distinct from 'admin' then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('key', quarter, 'from', p_from, 'to', p_to, 'by', locked_by, 'at', locked_at) order by p_from)
                   from public.vat_locks), '[]'::jsonb);
end $fn$;
create or replace function public.lock_vat_quarter(p_key text, p_from text, p_to text) returns void
language plpgsql security definer set search_path = public as $fn$
begin
  if not public.is_cu_editor() then raise exception 'not allowed: only Hesham or GM lock a VAT quarter' using errcode = '42501'; end if;
  if p_from !~ '^\d{4}-\d{2}-\d{2}$' or p_to !~ '^\d{4}-\d{2}-\d{2}$' or p_from > p_to then raise exception 'bad quarter' using errcode = '22023'; end if;
  if p_to >= public.acct_today() then raise exception 'bad quarter: it has not ended yet' using errcode = '22023'; end if;
  insert into public.vat_locks (quarter, p_from, p_to, locked_by) values (p_key, p_from, p_to, public.my_name()) on conflict (quarter) do nothing;
  insert into public.vat_lock_log (quarter, action, by_name) values (p_key, 'lock', public.my_name());
end $fn$;
create or replace function public.reopen_vat_quarter(p_key text, p_reason text) returns void
language plpgsql security definer set search_path = public as $fn$
begin
  if not public.is_cu_editor() then raise exception 'not allowed: only Hesham or GM reopen a VAT quarter' using errcode = '42501'; end if;
  if length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'need: a written reason to reopen' using errcode = '22023'; end if;
  delete from public.vat_locks where quarter = p_key;
  if not found then raise exception 'not locked' using errcode = '22023'; end if;
  insert into public.vat_lock_log (quarter, action, by_name, reason) values (p_key, 'reopen', public.my_name(), btrim(p_reason));
end $fn$;
revoke all on function public.vat_locks_list(), public.lock_vat_quarter(text, text, text), public.reopen_vat_quarter(text, text) from public, anon;
grant execute on function public.vat_locks_list(), public.lock_vat_quarter(text, text, text), public.reopen_vat_quarter(text, text) to authenticated;

-- ---------- custody: dates, locked quarters, records without their document, where the money came from ----------
create or replace function public.custody_rules() returns trigger
language plpgsql set search_path = public as $fn$
declare k text; nd text; od text; keep text[] := array['v', 'v0', 'vForce', 'updatedAt', 'rev', 'notified'];
        rules_from bigint := 1798387200000; d jsonb;
begin
  if auth.uid() is null then return coalesce(new, old); end if;
  d := case when tg_op = 'DELETE' then old.data else new.data end;
  k := coalesce(d ->> 'kind', '');
  if k = 'close' then return coalesce(new, old); end if;
  if tg_op <> 'INSERT' then od := old.data ->> 'date'; end if;
  if tg_op <> 'DELETE' then nd := new.data ->> 'date'; end if;
  -- a locked VAT quarter: nothing dated inside it is added, changed or deleted (a review mark aside)
  if tg_op <> 'INSERT' and public.acct_locked(od)
     and (tg_op = 'DELETE' or (new.data - keep) is distinct from (old.data - keep)) then
    raise exception 'locked: the VAT quarter of % is locked', od using errcode = '42501';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  if public.acct_locked(nd) and (tg_op = 'INSERT' or nd is distinct from od) then
    raise exception 'locked: the VAT quarter of % is locked; record it in the open period', nd using errcode = '42501';
  end if;
  -- no date in the future, for anyone
  if coalesce(nd, '') ~ '^\d{4}-\d{2}-\d{2}$' and nd > public.acct_today() and (tg_op = 'INSERT' or nd is distinct from od) then
    raise exception 'bad date: % is in the future', nd using errcode = '22023';
  end if;
  -- records made after the rules started, once saved («ok»)
  if public.js_num(new.data -> 'createdAt') >= rules_from and public.js_truthy(new.data -> 'ok') then
    if k in ('', 'exp') and public.js_num(new.data -> 'amount') > 0 and coalesce(new.data ->> 'fileId', '') = ''
       and coalesce(new.data ->> 'cat', '') <> 'salary' and btrim(coalesce(new.data ->> 'noFileWhy', '')) = ''
       and not (btrim(coalesce(new.data -> 'vch' ->> 'name', '')) <> '' and coalesce(new.data -> 'vch' ->> 'sig', '') <> '') then
      raise exception 'need: a reason or a signed payment voucher for a record without its document' using errcode = '22023';
    end if;
    if public.js_num(new.data -> 'amount') > 0
       and (k = 'dep' or (k in ('', 'exp') and new.data ->> 'pay' = 'gm') or (k = 'spay' and new.data ->> 'method' = 'transfer'))
       and coalesce(new.data ->> 'src', '') not in ('owner', 'company', 'client', 'loan') then
      raise exception 'need: where the money came from (owner, company, client or loan)' using errcode = '22023';
    end if;
  end if;
  return new;
end $fn$;
drop trigger if exists custody_rules on public.custody;
-- named to run after custody_guard (which sets the server's createdAt) and before row_version_custody
create trigger custody_rules before insert or update or delete on public.custody for each row execute function public.custody_rules();

-- ---------- documents: no date in the future; nothing dated in a locked quarter ----------
create or replace function public.docs_rules() returns trigger
language plpgsql set search_path = public as $fn$
declare keep text[] := array['v', 'v0', 'vForce', 'updatedAt', 'stamp', 'sign', 'paidStamp', 'paidDate'];
        od text; nd text; ok_kind boolean;
begin
  if auth.uid() is null then return coalesce(new, old); end if;
  if tg_op <> 'INSERT' then od := case when old.data ->> 'kind' = 'rv' then old.data ->> 'date' else old.data ->> 'invoiceDate' end; end if;
  if tg_op <> 'DELETE' then nd := case when new.data ->> 'kind' = 'rv' then new.data ->> 'date' else new.data ->> 'invoiceDate' end; end if;
  ok_kind := coalesce((case when tg_op = 'DELETE' then old.data else new.data end) ->> 'kind', '') in ('tax', 'prog', 'cn');
  if ok_kind and tg_op <> 'INSERT' and public.acct_locked(od)
     and (tg_op = 'DELETE' or (new.data - keep) is distinct from (old.data - keep)) then
    raise exception 'locked: the VAT quarter of % is locked', od using errcode = '42501';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  if ok_kind and public.acct_locked(nd) and (tg_op = 'INSERT' or nd is distinct from od) then
    raise exception 'locked: the VAT quarter of % is locked', nd using errcode = '42501';
  end if;
  if coalesce(nd, '') ~ '^\d{4}-\d{2}-\d{2}$' and nd > public.acct_today() and (tg_op = 'INSERT' or nd is distinct from od) then
    raise exception 'bad date: % is in the future', nd using errcode = '22023';
  end if;
  return new;
end $fn$;
drop trigger if exists docs_rules on public.docs;
create trigger docs_rules before insert or update or delete on public.docs for each row execute function public.docs_rules();
