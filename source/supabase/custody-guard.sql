-- =====================================================================
-- أصيل — حماية بيانات العهدة داخل قاعدة البيانات
-- يُنفَّذ مرة واحدة: SQL Editor ← New query ← الصق ← Run   (آمن للتكرار)
-- الفواتير يعدّلها ويحذفها ويراجعها هشام وGM فقط (بحسابيهما، لا بالاسم).
-- غيرهما (أصحاب صلاحيات كاملة آخرون، والمهندس، ومسؤول المشتريات):
--   • يرفع فاتورته ويكملها حتى يضغط «✓ حفظ»، أو حتى تمر ٢٤ ساعة على رفعها (بساعة الخادم لا الجوال). بعدها تُقفل.
--   • المبلغ والضريبة أرقام، ولا تقبل قيمة سالبة.
--   • لا يحذف أي فاتورة، ولا يضع علامة المراجعة.
--   • «دُفعت من» تحددها قاعدة البيانات: عهدته إن كان ممن لهم عهدة، وإلا العهدة الرئيسية.
--   • الفاتورة تُسجَّل باسمه هو.
-- التوريدات وتحويلات العهدة كما هي: يسجّلها أصحاب الصلاحيات الكاملة. والخادم لا يتأثر.
-- =====================================================================

-- من يعدّل الفواتير: حسابا هشام وGM (يُضافان هنا مرة واحدة؛ تغيير الاسم لاحقاً لا يغيّر الصلاحية)
create table if not exists public.cu_editors (profile_id text primary key);
alter table public.cu_editors enable row level security;
revoke all on public.cu_editors from anon, authenticated;
insert into public.cu_editors (profile_id) select id from public.profiles where trim(name) in ('Hosham', 'هشام', 'GM') on conflict do nothing;

create or replace function public.is_cu_editor() returns boolean
language sql stable security definer set search_path = public as
$fn$ select exists (select 1 from public.cu_editors e join public.profiles p on p.id = e.profile_id where p.auth_id = auth.uid()) $fn$;
revoke all on function public.is_cu_editor() from public, anon;
grant execute on function public.is_cu_editor() to authenticated;

create or replace function public.custody_guard() returns trigger
language plpgsql set search_path = public as $fn$
declare r text; me text; holds boolean; k text; fresh boolean;
begin
  if auth.uid() is null then return coalesce(new, old); end if;
  if public.is_cu_editor() then return coalesce(new, old); end if;
  r := public.my_role();
  me := public.my_name();
  if tg_op = 'INSERT' then k := coalesce(new.data->>'kind', 'exp'); else k := coalesce(old.data->>'kind', 'exp'); end if;

  if k <> 'exp' then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    raise exception 'locked: only Hesham or GM can delete an invoice' using errcode = '42501';
  end if;

  -- the amount and VAT must be numbers, never negative (an empty amount is allowed while the invoice is still being read).
  -- Checked here because the app's own check can be bypassed (Dec 2026 review)
  if jsonb_typeof(new.data->'amount') is not null and jsonb_typeof(new.data->'amount') <> 'null'
     and (jsonb_typeof(new.data->'amount') <> 'number' or (new.data->>'amount')::numeric < 0) then
    raise exception 'bad amount: an invoice amount must be a number, not negative' using errcode = '22023';
  end if;
  if jsonb_typeof(new.data->'vat') = 'number' and (new.data->>'vat')::numeric < 0 then
    raise exception 'bad amount: VAT cannot be negative' using errcode = '22023';
  end if;
  -- the part paid at once on a credit invoice: a number, not negative, never more than the invoice
  if jsonb_typeof(new.data->'paid') is not null and jsonb_typeof(new.data->'paid') <> 'null'
     and (jsonb_typeof(new.data->'paid') <> 'number' or (new.data->>'paid')::numeric < 0
          or (jsonb_typeof(new.data->'amount') = 'number' and (new.data->>'amount')::numeric > 0
              and (new.data->>'paid')::numeric > (new.data->>'amount')::numeric)) then
    raise exception 'bad amount: the part paid must be a number, not negative, not more than the invoice' using errcode = '22023';
  end if;
  -- the VAT is part of the invoice's total, so it can never be more than it
  if jsonb_typeof(new.data->'vat') = 'number' and jsonb_typeof(new.data->'amount') = 'number'
     and (new.data->>'amount')::numeric > 0 and (new.data->>'vat')::numeric > (new.data->>'amount')::numeric then
    raise exception 'bad amount: VAT cannot be more than the invoice total' using errcode = '22023';
  end if;

  if tg_op = 'UPDATE' then
    fresh := (old.data->>'createdAt') ~ '^[0-9]+$'
      and (old.data->>'createdAt')::bigint > (extract(epoch from now()) * 1000)::bigint - 86400000;
    if old.created_by is distinct from auth.uid() or coalesce(old.data->>'ok', '') = 'true'
       or old.data ? 'rev' or not coalesce(fresh, false) then
      raise exception 'locked: only Hesham or GM can change a saved invoice' using errcode = '42501';
    end if;
    new.data := (new.data - 'rev' - 'holder' - 'hv' - 'hvm' - 'by' - 'createdAt')
      || jsonb_strip_nulls(jsonb_build_object('holder', old.data->'holder', 'hv', old.data->'hv', 'hvm', old.data->'hvm', 'by', old.data->'by',
                                              'createdAt', old.data->'createdAt'));
    return new;
  end if;

  holds := coalesce((select (s.data->'cuHolders') ? me from public.settings s where s.id = 'company'), false);
  -- the time the invoice was made comes from the server's clock, not the phone's: the 24-hour edit window is counted
  -- from it, so a phone set to a later date cannot keep an invoice open (Dec 2026 review)
  new.data := (new.data - 'rev' - 'hvm' - 'createdAt')
    || jsonb_build_object('by', me, 'holder', case when coalesce(holds, false) then me else 'main' end, 'hv', 2,
                          'createdAt', (extract(epoch from clock_timestamp()) * 1000)::bigint);
  return new;
end $fn$;

drop trigger if exists custody_guard on public.custody;
create trigger custody_guard before insert or update or delete on public.custody
  for each row execute function public.custody_guard();

-- فحص: يجب أن يظهر اسما هشام وGM
select p.name as "يعدّل الفواتير" from public.cu_editors e join public.profiles p on p.id = e.profile_id order by 1;
