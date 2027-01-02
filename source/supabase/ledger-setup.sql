-- =====================================================================
-- أصيل — الحسابات المالية في الخادم (المرحلة ١، Dec 2026)
-- البنود: ١ أرصدة العُهد، ٢ أرصدة الموردين، ٣ مجاميع المرتبات لكل شهر، ٤ الضريبة لكل ربع.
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

-- the part of an invoice on credit paid at once: «paid», never below 0 nor above the invoice (paidNow in the app)
create or replace function public.paid_now(d jsonb) returns numeric
language sql immutable as $fn$
  select case when d ->> 'pay' = 'credit'
    then least(greatest(public.js_num(d -> 'paid'), 0), greatest(public.js_num(d -> 'amount'), 0)) else 0 end
$fn$;

-- a statement of account or a refused transaction (docType, Dec 2026) is no expense: it moves no money and owes nothing
create or replace function public.no_cost(d jsonb) returns boolean
language sql immutable as $fn$ select coalesce(d ->> 'docType', '') in ('stmt', 'rej') $fn$;
-- the accountant's threshold for a complete tax invoice (settings vatMin, 500 when not set)
create or replace function public.vat_min() returns numeric
language sql stable security definer set search_path = public as $fn$
  select coalesce((select case when btrim(coalesce(data ->> 'vatMin', '')) = '' then null else public.js_num(data -> 'vatMin') end
                     from public.settings where id = 'company'), 500)
$fn$;
-- tax-incomplete (taxGaps in the app): the threshold or more without its number, VAT, the supplier's 15-digit TRN or the
-- buyer, or with a net that does not add up with the VAT to the total; its VAT is not counted until complete
create or replace function public.vat_incomplete(d jsonb, m numeric) returns boolean
language sql immutable as $fn$
  select public.js_num(d -> 'amount') >= m and (
    btrim(coalesce(d ->> 'invNo', '')) = ''
    or not (d ? 'vat' and jsonb_typeof(d -> 'vat') <> 'null' and btrim(d ->> 'vat') <> '')
    or length(regexp_replace(coalesce(d ->> 'supTrn', ''), '[^0-9]', '', 'g')) <> 15
    or (btrim(coalesce(d ->> 'buyer', '')) = '' and regexp_replace(coalesce(d ->> 'buyerTrn', ''), '[^0-9]', '', 'g') = ''
        and coalesce(d ->> 'vatCo', '') <> 'yes')   -- «in the company's name: yes» stands for the buyer (Jan 2027)
    or ((d ? 'net' and jsonb_typeof(d -> 'net') <> 'null' and btrim(d ->> 'net') <> '')
        and abs(round((public.js_num(d -> 'net') + public.js_num(d -> 'vat') - public.js_num(d -> 'amount')) * 100)) > 5))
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
    from x where k in ('', 'exp') and coalesce(d ->> 'pay', '') not in ('credit', 'gm') and not public.no_cost(d)
  union all
  -- invoices on credit with a part paid at once (paidNow in the app): that part off the buyer's custody (Dec 2026)
  select case when person_on and coalesce(d ->> 'holder', '') not in ('', 'main') then d ->> 'holder' else 'main' end,
         -public.paid_now(d)
    from x where k in ('', 'exp') and d ->> 'pay' = 'credit' and public.paid_now(d) > 0 and not public.no_cost(d)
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

-- ===================== المرحلة ١، البند الثاني: أرصدة الموردين (آجل − ما دُفع لهم) =====================
-- The app groups a supplier's invoices and payments by a key made from its name (supKey / supCanon in
-- 08-custody-data.js); the same rules here, so both sides group alike.
create or replace function public.js_truthy(j jsonb) returns boolean
language sql immutable as $fn$
  select j is not null and j not in ('null'::jsonb, 'false'::jsonb, '0'::jsonb, '""'::jsonb)
$fn$;

create or replace function public.sup_key(t text) returns text
language sql immutable as $fn$
  select btrim(regexp_replace(
    regexp_replace(lower(coalesce(t, '')),
      'l\.?\s?l\.?\s?c\.?|ذ\.?\s?م\.?\s?م|\y(llc|co|est|trading|company|fze|fzc|fzco|group|general|building|materials?)\y|للتجارة|تجارة|مؤسسة|شركة',
      ' ', 'g'),
    '[^0-9a-zªµºß-öø-ÿء-ي٠-٩ٮ-ٯٱ-ۓەۥ-ۦۮ-ۼۿ]+', ' ', 'g'))
$fn$;

create or replace function public.sup_match(a text, b text) returns boolean
language sql immutable as $fn$
  with k as (select public.sup_key(a) as x, public.sup_key(b) as y)
  select x <> '' and y <> '' and (x = y or (length(y) >= 3 and position(y in x) > 0) or (length(x) >= 3 and position(x in y) > 0)) from k
$fn$;

-- the credit suppliers' list (settings cuCredit; the app's default when it was never set)
create or replace function public.credit_suppliers() returns text[]
language sql stable security definer set search_path = public as $fn$
  select coalesce((select array(select jsonb_array_elements_text(data -> 'cuCredit')) from public.settings
                   where id = 'company' and jsonb_typeof(data -> 'cuCredit') = 'array'), array['MIH', 'Dreamland'])
$fn$;

create or replace function public.sup_canon(name text, credit text[]) returns text
language sql immutable as $fn$
  select coalesce((select c from unnest(credit) with ordinality as u(c, i) where public.sup_match(name, c) order by i limit 1),
                  regexp_replace(coalesce(name, ''), '^\s+|\s+$', '', 'g'))
$fn$;

-- what is owed to each supplier: invoices on credit − payments to it; full-access users only
create or replace function public.supplier_balances() returns jsonb
language plpgsql stable security definer set search_path = public as $fn$
declare cr text[] := public.credit_suppliers(); out jsonb;
begin
  if public.my_role() is distinct from 'admin' then raise exception 'not allowed' using errcode = '42501'; end if;
  select coalesce(jsonb_object_agg(k, round(b, 2)), '{}'::jsonb) into out from (
    select coalesce(nullif(public.sup_key(c), ''), c) as k, sum(a) as b from (
      select public.sup_canon(data ->> 'supplier', cr) as c,
             case when coalesce(data ->> 'kind', '') = 'spay' then -public.js_num(data -> 'amount')
                  else public.js_num(data -> 'amount') - public.paid_now(data) end as a
      from public.custody
      where (coalesce(data ->> 'kind', '') in ('', 'exp') and data ->> 'pay' = 'credit' and not public.no_cost(data)) or data ->> 'kind' = 'spay') t
    group by 1) g;
  return out;
end $fn$;
revoke all on function public.supplier_balances() from public, anon;
grant execute on function public.supplier_balances() to authenticated;

-- ===================== البند الثالث: مجاميع المرتبات لكل شهر =====================
-- As payTotals(m) in 12b-payroll.js: each employee's net (paid: what was recorded; not paid: salary + allowances −
-- advances due − absence ± other), split bank / cash, minus the carried amount.
create or replace function public.adv_due(x jsonb, m text) returns numeric
language plpgsql immutable as $fn$
declare n int := greatest(1, coalesce(nullif(trunc(public.js_num(x -> 'salInstN')), 0), 1)::int);
        amt numeric := public.js_num(x -> 'amount'); per numeric; k text; i int := 0; g int := 0;
        skip text[] := coalesce((select array(select jsonb_array_elements_text(case when jsonb_typeof(x -> 'salSkip') = 'array' then x -> 'salSkip' else '[]'::jsonb end))), '{}');
        amts jsonb := case when jsonb_typeof(x -> 'salAmts') = 'array' and jsonb_array_length(x -> 'salAmts') > 0 then x -> 'salAmts' else null end;
begin
  -- an advance with its own list of instalments (whole dirhams, by monthly amount, or edited by hand)
  if amts is not null then n := jsonb_array_length(amts); end if;
  per := floor(amt / n * 100) / 100;
  k := coalesce(nullif(x ->> 'salMonth', ''), to_char(now() at time zone 'Asia/Dubai', 'YYYY-MM'));
  while i < n and g < 120 loop
    g := g + 1;
    if not (k = any(skip)) then
      if k = m then
        if amts is not null then return public.js_num(amts -> i); end if;
        return case when i = n - 1 then round(amt - per * (n - 1), 2) else per end;
      end if;
      i := i + 1;
    end if;
    k := to_char(to_date(k || '-01', 'YYYY-MM-DD') + interval '1 month', 'YYYY-MM');
  end loop;
  return 0;
end $fn$;

create or replace function public.nm_key(t text) returns text
language sql immutable as $fn$ select regexp_replace(lower(btrim(coalesce(t, ''))), '\s+', ' ', 'g') $fn$;

-- every salary line in the custody (a month's single entry is spread into its employees' lines), as salEntries()
create or replace function public.sal_lines() returns table (emp text, name text, d jsonb)
language sql stable security definer set search_path = public as $fn$
  select coalesce(r ->> 'salEmp', ''), r ->> 'supplier',
         r || jsonb_build_object('salMonth', c.data -> 'salMonth', 'pay', c.data -> 'pay',
                                 'salMode', coalesce(nullif(r -> 'salMode', 'null'::jsonb), c.data -> 'salBatch'))
    from public.custody c, jsonb_array_elements(c.data -> 'salRows') r
   where coalesce(c.data ->> 'kind', '') in ('', 'exp') and c.data ->> 'cat' = 'salary' and jsonb_typeof(c.data -> 'salRows') = 'array'
  union all
  select coalesce(c.data ->> 'salEmp', ''), c.data ->> 'supplier', c.data
    from public.custody c
   where coalesce(c.data ->> 'kind', '') in ('', 'exp') and c.data ->> 'cat' = 'salary' and jsonb_typeof(c.data -> 'salRows') is distinct from 'array'
$fn$;
revoke all on function public.sal_lines() from public, anon, authenticated;

create or replace function public.payroll_month_calc(m text) returns jsonb
language plpgsql stable security definer set search_path = public as $fn$
declare bank numeric := 0; cash numeric := 0; carry numeric; e record; p jsonb; dr jsonb; dd jsonb;
        base numeric; allow numeric; adv numeric; absd numeric; net numeric; mode text; ids text[];
begin
  dr := coalesce((select data from public.payroll where id = 'draft:' || m), '{}'::jsonb);
  ids := array(select data ->> 'id' from public.payroll where id like 'staff:%' and coalesce(data ->> 'id', '') <> '');
  for e in select data as s from public.payroll where id like 'staff:%' and coalesce(data ->> 'id', '') <> '' loop
    -- his lines: by id, or by name when the line's id is no longer in the staff list
    p := (select l.d from public.sal_lines() l where (l.emp = e.s ->> 'id' or (l.emp <> '' and not l.emp = any(ids) and public.nm_key(l.name) = public.nm_key(e.s ->> 'name')))
            and not public.js_truthy(l.d -> 'salAdv') and l.d ->> 'salMonth' = m limit 1);
    if (e.s -> 'active') = 'false'::jsonb and p is null then continue; end if;
    if p is not null then
      net := public.js_num(p -> 'amount');
      mode := coalesce(nullif(p ->> 'salMode', ''), case when p ->> 'pay' in ('gm', 'bank') then 'bank' else 'cash' end);
    else
      dd := coalesce(dr -> (e.s ->> 'id'), '{}'::jsonb);
      base := public.js_num(e.s -> 'salary'); allow := public.js_num(e.s -> 'allow');
      absd := case when dd ? 'absDed' and dd -> 'absDed' not in ('null'::jsonb, '""'::jsonb) then public.js_num(dd -> 'absDed')
                   else round((base + allow) / 30 * public.js_num(dd -> 'days')) end;
      adv := round(coalesce((select sum(public.adv_due(s2.d, m)) from public.sal_lines() s2
               where (s2.emp = e.s ->> 'id' or (s2.emp <> '' and not s2.emp = any(ids) and public.nm_key(s2.name) = public.nm_key(e.s ->> 'name')))
                 and public.js_truthy(s2.d -> 'salAdv')), 0), 2);
      net := round(base + allow - adv - absd + public.js_num(dd -> 'other'), 2);
      mode := case when e.s ->> 'mode' = 'bank' then 'bank' else 'cash' end;
    end if;
    if mode = 'bank' then bank := bank + net; else cash := cash + net; end if;
  end loop;
  -- the carried amount: as recorded when paid, else the month's draft, else the standing one
  carry := (select public.js_num(data -> 'salCarryAmt') from public.custody
             where coalesce(data ->> 'kind', '') in ('', 'exp') and data ->> 'cat' = 'salary' and jsonb_typeof(data -> 'salRows') = 'array'
               and data ->> 'salMonth' = m and data -> 'salCarryAmt' is not null and data -> 'salCarryAmt' <> 'null'::jsonb limit 1);
  if carry is null then
    carry := (select public.js_num(data -> 'amount') from public.custody where data ->> 'kind' = 'dep' and public.js_truthy(data -> 'salCarry') and data ->> 'salMonth' = m limit 1);
  end if;
  if carry is null then
    carry := public.js_num(case when dr -> '_carry' ? 'amount' and dr -> '_carry' -> 'amount' <> 'null'::jsonb then dr -> '_carry' -> 'amount'
                               else (select data -> 'amount' from public.payroll where id = 'carry') end);
  end if;
  bank := round(bank, 2); cash := round(cash, 2);
  return jsonb_build_object('bank', bank, 'cash', cash, 'all', round(bank + cash, 2), 'carry', round(carry, 2), 'total', round(bank + cash - carry, 2));
end $fn$;
revoke all on function public.payroll_month_calc(text) from public, anon, authenticated;

create or replace function public.payroll_month(m text) returns jsonb
language plpgsql security definer set search_path = public as $fn$
begin
  if not public.is_cu_editor() then raise exception 'not allowed' using errcode = '42501'; end if;
  if m !~ '^\d{4}-\d{2}$' then raise exception 'bad month'; end if;
  return public.payroll_month_calc(m);
end $fn$;
revoke all on function public.payroll_month(text) from public, anon;
grant execute on function public.payroll_month(text) to authenticated;

-- GM's approval also keeps the server's own total of the sheet beside the app's (srvTotal), so a difference shows
create or replace function public.approve_payroll(p_month text, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = public as $fn$
declare d jsonb;
begin
  if not public.is_gm() then raise exception 'only the general manager can approve the payroll' using errcode = '42501'; end if;
  if p_month !~ '^\d{4}-\d{2}$' then raise exception 'bad month'; end if;
  d := coalesce(p_data, '{}'::jsonb) - 'by' - 'at' - 'date' - 'srvTotal'
       || jsonb_build_object('by', public.my_name(), 'at', (extract(epoch from now()) * 1000)::bigint,
                             'date', to_char(now() at time zone 'Asia/Dubai', 'YYYY-MM-DD'),
                             'srvTotal', public.payroll_month_calc(p_month) -> 'total');
  insert into public.pay_approvals (id, data, updated_at) values (p_month, d, now())
    on conflict (id) do update set data = excluded.data, updated_at = now();
  return d;
end $fn$;
revoke all on function public.approve_payroll(text, jsonb) from public, anon;
grant execute on function public.approve_payroll(text, jsonb) to authenticated;

-- ===================== البند الرابع: ضريبة القيمة المضافة لكل ربع =====================
-- As vatData(P) in 11b-vat.js. Sales: issued tax/progress invoices (documents), and older invoices kept on site
-- payments. Purchases: custody invoices made out to the company, by invoice date, without fuel, salaries and
-- government services.
create or replace function public.vat_quarter(p_from text, p_to text) returns jsonb
language plpgsql stable security definer set search_path = public as $fn$
declare v_s jsonb; v_p jsonb;
begin
  if public.my_role() is distinct from 'admin' then raise exception 'not allowed' using errcode = '42501'; end if;
  with docs as (
    select round(coalesce((select sum(public.js_num(l -> 'amount')) from jsonb_array_elements(case when jsonb_typeof(data -> 'lines') = 'array' then data -> 'lines' else '[]' end) l), 0), 2) as sub,
           public.js_num(data -> 'vat') as rate,
           case when data ->> 'kind' = 'cn' then -1 else 1 end as sg   -- a credit note takes its amount off (Dec 2026)
      from public.docs
     where coalesce(data ->> 'kind', '') <> 'rv' and data ->> 'status' = 'issued' and coalesce(data ->> 'invoiceDate', '') between p_from and p_to),
  dsales as (select sg * sub as net, sg * round(sub * rate / 100, 2) as vat, sg * round(sub + round(sub * rate / 100, 2), 2) as gross from docs where round(sub * rate / 100, 2) <> 0),
  pays as (
    select p -> 'invoice' as v, p ->> 'date' as pd
      from public.site_fin f, jsonb_array_elements(case when jsonb_typeof(f.data -> 'payments') = 'array' then f.data -> 'payments' else '[]' end) p
     where public.js_truthy(p -> 'invoice') and not public.js_truthy(p -> 'invoice' -> 'docId')),
  psales as (
    select round(public.js_num(v -> 'gross'), 2) as g, public.js_num(v -> 'rate') as rate
      from pays where (case when coalesce(v ->> 'date', '') ~ '^\d{4}-\d{2}-\d{2}$' then v ->> 'date' else coalesce(pd, '') end) between p_from and p_to),
  psales2 as (select round(g / (1 + rate / 100), 2) as net, g from psales),
  allsales as (select net, vat, gross from dsales union all select net, round(g - net, 2), g from psales2)
  select jsonb_build_object('sNet', round(coalesce(sum(net), 0), 2), 'sVat', round(coalesce(sum(vat), 0), 2), 'sGross', round(coalesce(sum(gross), 0), 2)) into v_s from allsales;

  with x as (
    select data as d, public.js_num(data -> 'amount') as gross,
           coalesce(data ->> 'supplier', '') || ' ' || coalesce(data ->> 'desc', '') as t,
           case when coalesce(data ->> 'date', '') ~ '^\d{4}-\d{2}-\d{2}$' then data ->> 'date'
                else to_char(to_timestamp(coalesce(nullif(public.js_num(data -> 'createdAt'), 0), extract(epoch from now()) * 1000) / 1000) at time zone 'Asia/Dubai', 'YYYY-MM-DD') end as dt
      from public.custody where coalesce(data ->> 'kind', '') in ('', 'exp')),
  pur as (
    select gross, public.js_num(d -> 'vat') as vat   -- an invoice without its VAT counts 0, as in the app
      from x
     where dt between p_from and p_to
       and not (coalesce(d ->> 'cat', '') = 'fuel' or (coalesce(d ->> 'cat', '') = '' and t ~* 'fuel|petrol|diesel|gasoline|adnoc|enoc|eppco|emarat|بترول|ديزل|بنزين|وقود|محطة'))
       and coalesce(d ->> 'cat', '') <> 'salary'
       and not (coalesce(d ->> 'cat', '') = 'gov' or t ~* 'إقامة|اقامة|الإقامة|residen|visa|فيزا|تأشير|تاشير|بطاقة عمل|بطاقة العمل|labou?r card|work permit|تصريح عمل|tasheel|تسهيل|amer|آمر|emirates id|الهوية|هوية|immigration|الجنسية|mohre|وزارة الموارد')
       and d ->> 'vatCo' = 'yes'
       and not public.no_cost(d)
       and not public.vat_incomplete(d, public.vat_min()))
  select jsonb_build_object('pNet', round(coalesce(sum(round(gross - vat, 2)), 0), 2), 'pVat', round(coalesce(sum(vat), 0), 2), 'pGross', round(coalesce(sum(gross), 0), 2)) into v_p from pur;
  return v_s || v_p;
end $fn$;
revoke all on function public.vat_quarter(text, text) from public, anon;
grant execute on function public.vat_quarter(text, text) to authenticated;

-- ===================== تقرير المواقع كل ١٥ يوماً (Dec 2026) =====================
-- For each site: what the client paid and what was spent in the period, and since the start up to its end (entries
-- without a date count only there); spent = purchases (with custody invoices put on the site) + labour + other costs,
-- as costs() in 03-calc.js. Sites listed: every one not finished («منتهي»), and a finished one with movement in the period.
-- Same rules as siteReport() in 15c-sites-report.js.
create or replace function public.js_arr(j jsonb) returns jsonb
language sql immutable as $fn$ select case when jsonb_typeof(j) = 'array' then j else '[]'::jsonb end $fn$;

-- a work's total, as scopeMoney() in 03-calc.js: what the quotation asks of the client (gross) when given; else the
-- value before VAT plus 5% (unless «vat» is false); else an amount typed in the quotation-number box
create or replace function public.scope_total(w jsonb) returns numeric
language sql immutable as $fn$
  select case
    when coalesce(btrim(w ->> 'gross'), '') <> '' then round(public.js_num(w -> 'gross'), 2)
    when coalesce(btrim(w ->> 'net'), '') <> '' and public.js_num(w -> 'net') <> 0 then
      round(public.js_num(w -> 'net'), 2)
      + case when w -> 'vat' = 'false'::jsonb then 0
             else round(round(public.js_num(w -> 'net'), 2) * coalesce(nullif(public.js_num(w -> 'rate'), 0), 5) / 100, 2) end
    when coalesce(w ->> 'quoteNo', '') ~ '^\s*[0-9٠-٩][0-9٠-٩,٬.٫\s]*$' and public.js_num(w -> 'quoteNo') > 0 then round(public.js_num(w -> 'quoteNo'), 2)
    else 0 end
$fn$;

create or replace function public.sites_report_calc(p_from text, p_to text) returns jsonb
language sql stable security definer set search_path = public as $fn$
  with s as (
    select si.id, coalesce(si.data ->> 'name', '') as name, coalesce(si.data ->> 'status', '') as status, coalesce(f.data, '{}'::jsonb) as fin
      from public.sites si left join public.site_fin f on f.id = si.id),
  mv as (
    select s.id, 'in' as k, public.js_num(p -> 'amount') as a, coalesce(p ->> 'date', '') as d
      from s, jsonb_array_elements(public.js_arr(s.fin -> 'payments')) p
     where coalesce(p ->> 'chqSt', '') <> 'bnc'   -- a returned cheque was never received
    union all
    select s.id, 'out', public.js_num(p -> 'amount'), coalesce(p ->> 'date', '')
      from s, jsonb_array_elements(public.js_arr(s.fin -> 'purchases')) p
    union all
    select s.id, 'out', case when l ->> 'mode' = 'amount' then public.js_num(l -> 'amount')
                             else public.js_num(l -> 'workers') * public.js_num(l -> 'days') * public.js_num(l -> 'rate') end, coalesce(l ->> 'date', '')
      from s, jsonb_array_elements(public.js_arr(s.fin -> 'labor')) l
    union all
    select s.id, 'out', public.js_num(o -> 'amount'), coalesce(o ->> 'date', '')
      from s, jsonb_array_elements(public.js_arr(s.fin -> 'otherCosts')) o),
  t as (
    select s.id, s.name, s.status,
           -- a site split into works (scopes): its value is the works' totals (net + 5% unless «vat» is false), as siteTotal()
           case when jsonb_array_length(public.js_arr(s.fin -> 'scopes')) > 0
                then (select coalesce(sum(public.scope_total(w)), 0) from jsonb_array_elements(public.js_arr(s.fin -> 'scopes')) w
                      where coalesce(w ->> 'out', '') <> 'true')  -- a work with its «counted» tick removed stays out
                else public.js_num(s.fin -> 'total') end
           -- plus the extras the client approved (status not «wait»), at the amount asked of the client
           + coalesce((select sum(round(public.js_num(x -> 'gross'), 2)) from jsonb_array_elements(public.js_arr(s.fin -> 'extras')) x
                       where coalesce(x ->> 'status', '') <> 'wait'), 0) as total,
           coalesce(sum(mv.a) filter (where mv.k = 'in' and mv.d between p_from and p_to), 0) as recv_p,
           coalesce(sum(mv.a) filter (where mv.k = 'out' and mv.d between p_from and p_to), 0) as spent_p,
           coalesce(sum(mv.a) filter (where mv.k = 'in' and not (mv.d ~ '^\d{4}-\d{2}-\d{2}$' and mv.d > p_to)), 0) as recv_all,
           coalesce(sum(mv.a) filter (where mv.k = 'out' and not (mv.d ~ '^\d{4}-\d{2}-\d{2}$' and mv.d > p_to)), 0) as spent_all
      from s left join mv on mv.id = s.id
     group by s.id, s.name, s.status, s.fin),
  r as (select * from t where status <> 'منتهي' or recv_p <> 0 or spent_p <> 0)
  select jsonb_build_object('from', p_from, 'to', p_to,
    'recvP', round(coalesce((select sum(recv_p) from r), 0), 2), 'spentP', round(coalesce((select sum(spent_p) from r), 0), 2),
    'sites', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'total', round(total, 2),
                'recvP', round(recv_p, 2), 'spentP', round(spent_p, 2), 'recvAll', round(recv_all, 2), 'spentAll', round(spent_all, 2),
                'remaining', round(total - recv_all, 2), 'profit', round(total - spent_all, 2))
              order by recv_p + spent_p desc, name, id) from r), '[]'::jsonb))
$fn$;
revoke all on function public.sites_report_calc(text, text) from public, anon, authenticated;
grant execute on function public.sites_report_calc(text, text) to service_role;

create or replace function public.sites_report(p_from text, p_to text) returns jsonb
language plpgsql stable security definer set search_path = public as $fn$
begin
  if public.my_role() is distinct from 'admin' then raise exception 'not allowed' using errcode = '42501'; end if;
  return public.sites_report_calc(p_from, p_to);
end $fn$;
revoke all on function public.sites_report(text, text) from public, anon;
grant execute on function public.sites_report(text, text) to authenticated;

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
