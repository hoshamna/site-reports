-- Client approval of an extra (variation) from a link: the client opens a page without signing in,
-- writes their name and approves or rejects. The link carries a long random token; only that token
-- reaches the extra, and only through the two functions below (the table itself is closed to anon).

create table if not exists public.vo_links (
  token       text primary key,
  site_id     text not null,
  extra_id    text not null,
  created_at  timestamptz not null default now(),
  created_by  uuid default auth.uid(),
  answer      text check (answer in ('ok', 'no')),
  answered_by text,
  answered_at timestamptz,
  amount      numeric
);
alter table public.vo_links enable row level security;
drop policy if exists vo_admin on public.vo_links;
create policy vo_admin on public.vo_links for all to authenticated
  using (public.my_role() = 'admin') with check (public.my_role() = 'admin');
revoke all on public.vo_links from anon;

-- one extra inside a site's money record
create or replace function public.vo_extra(p_site text, p_extra text) returns jsonb
language sql stable security definer set search_path = public as $fn$
  select x from public.site_fin f,
    jsonb_array_elements(case when jsonb_typeof(f.data -> 'extras') = 'array' then f.data -> 'extras' else '[]' end) x
  where f.id = p_site and x ->> 'id' = p_extra limit 1
$fn$;
revoke all on function public.vo_extra(text, text) from public, anon, authenticated;

-- the app (admins only) asks for a link; an open one for the same extra is reused
create or replace function public.vo_create(p_site text, p_extra text) returns text
language plpgsql security definer set search_path = public as $fn$
declare v_tok text;
begin
  if coalesce(public.my_role(), '') <> 'admin' then raise exception 'not allowed'; end if;
  if public.vo_extra(p_site, p_extra) is null then raise exception 'no such extra'; end if;
  select token into v_tok from public.vo_links where site_id = p_site and extra_id = p_extra and answer is null
    order by created_at desc limit 1;
  if v_tok is null then
    v_tok := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
    insert into public.vo_links (token, site_id, extra_id) values (v_tok, p_site, p_extra);
  end if;
  return v_tok;
end $fn$;
revoke all on function public.vo_create(text, text) from public, anon;
grant execute on function public.vo_create(text, text) to authenticated;

-- what the client's page shows: the site, the extra and whether it was already answered
create or replace function public.vo_get(p_token text) returns jsonb
language plpgsql stable security definer set search_path = public as $fn$
declare l public.vo_links; x jsonb; s jsonb; w text;
begin
  if p_token is null or length(p_token) < 40 then return null; end if;
  select * into l from public.vo_links where token = p_token;
  if not found then return null; end if;
  x := public.vo_extra(l.site_id, l.extra_id);
  if x is null then return jsonb_build_object('gone', true); end if;
  select data into s from public.sites where id = l.site_id;
  select sc ->> 'name' into w from public.site_fin f,
    jsonb_array_elements(case when jsonb_typeof(f.data -> 'scopes') = 'array' then f.data -> 'scopes' else '[]' end) sc
    where f.id = l.site_id and sc ->> 'id' = x ->> 'scope' limit 1;
  return jsonb_build_object(
    'site', coalesce(s ->> 'name', ''), 'client', coalesce(s ->> 'client', s ->> 'owner', ''),
    'desc', coalesce(x ->> 'desc', ''), 'gross', round(public.js_num(x -> 'gross'), 2),
    'vat', coalesce(x ->> 'vat', '') <> 'false', 'ref', coalesce(x ->> 'ref', ''), 'date', coalesce(x ->> 'date', ''),
    'work', coalesce(w, ''), 'answer', l.answer, 'by', l.answered_by,
    'at', to_char(l.answered_at at time zone 'Asia/Dubai', 'YYYY-MM-DD HH24:MI'));
end $fn$;
revoke all on function public.vo_get(text) from public;
grant execute on function public.vo_get(text) to anon, authenticated;

-- a phone notification to Hesham and GM when a link is answered (the push function checks the scheduler's key);
-- never stops the answer itself
create or replace function public.link_notify(p_title text, p_body text) returns void
language plpgsql security definer set search_path = public as $fn$
begin
  perform net.http_post(
    url     := 'https://stbwyyhttjzfhdwsnrws.supabase.co/functions/v1/push',
    headers := '{"content-type":"application/json"}'::jsonb,
    body    := jsonb_build_object('action', 'link-answer', 'key', (select value from public.app_secrets where id = 'cron'), 'title', p_title, 'body', p_body));
exception when others then null;
end $fn$;
revoke all on function public.link_notify(text, text) from public, anon, authenticated;

-- the client's answer: once only; an approval makes the extra «approved» in the site's money record
create or replace function public.vo_answer(p_token text, p_ok boolean, p_name text) returns jsonb
language plpgsql security definer set search_path = public as $fn$
declare l public.vo_links; v_name text := btrim(coalesce(p_name, '')); v_i int; v_at text;
begin
  if p_token is null or length(p_token) < 40 then return null; end if;
  select * into l from public.vo_links where token = p_token for update;
  if not found then return null; end if;
  if l.answer is not null then return public.vo_get(p_token); end if;
  if length(v_name) < 2 or length(v_name) > 80 then raise exception 'name required'; end if;
  if public.vo_extra(l.site_id, l.extra_id) is null then return jsonb_build_object('gone', true); end if;
  v_at := to_char(now() at time zone 'Asia/Dubai', 'YYYY-MM-DD HH24:MI');
  update public.vo_links set answer = case when p_ok then 'ok' else 'no' end, answered_by = v_name, answered_at = now(),
    amount = round(public.js_num(public.vo_extra(l.site_id, l.extra_id) -> 'gross'), 2)
    where token = p_token;
  select (e.ord - 1)::int into v_i from public.site_fin f,
    jsonb_array_elements(f.data -> 'extras') with ordinality e(x, ord)
    where f.id = l.site_id and e.x ->> 'id' = l.extra_id limit 1;
  update public.site_fin f set
    data = jsonb_set(f.data, array['extras', v_i::text],
      (f.data -> 'extras' -> v_i) || jsonb_build_object(
        'status', case when p_ok then 'ok' else coalesce(f.data -> 'extras' -> v_i ->> 'status', 'wait') end,
        'clientAns', case when p_ok then 'ok' else 'no' end, 'clientBy', v_name, 'clientAt', v_at)),
    updated_at = now()
    where f.id = l.site_id;
  perform public.link_notify(case when p_ok then '✓ اعتمد العميل إضافة' else '✕ رفض العميل إضافة' end,
    coalesce((select data ->> 'name' from public.sites where id = l.site_id), '') || ': ' || coalesce(public.vo_extra(l.site_id, l.extra_id) ->> 'desc', '') || ' — ' || v_name);
  return public.vo_get(p_token);
end $fn$;
revoke all on function public.vo_answer(text, boolean, text) from public;
grant execute on function public.vo_answer(text, boolean, text) to anon, authenticated;

-- ---------- the consultant's review of a submittal (shop drawing, sample) from a link ----------
-- The page calls the sub-link Edge Function only; these functions are for that function (service role)
-- and, for making a link, for admins and engineers.
create table if not exists public.sub_links (
  token       text primary key,
  site_id     text not null,
  sub_id      text not null,
  rev         text,
  created_at  timestamptz not null default now(),
  created_by  uuid default auth.uid(),
  code        text check (code in ('A', 'B', 'C', 'D')),
  answered_by text,
  answered_at timestamptz,
  note        text,
  file_id     text
);
alter table public.sub_links enable row level security;
drop policy if exists sub_staff on public.sub_links;
create policy sub_staff on public.sub_links for all to authenticated
  using (public.my_role() in ('admin', 'eng')) with check (public.my_role() in ('admin', 'eng'));
revoke all on public.sub_links from anon;

create or replace function public.sub_item(p_site text, p_sub text) returns jsonb
language sql stable security definer set search_path = public as $fn$
  select x from public.sites s,
    jsonb_array_elements(case when jsonb_typeof(s.data -> 'subs') = 'array' then s.data -> 'subs' else '[]' end) x
  where s.id = p_site and x ->> 'id' = p_sub limit 1
$fn$;
revoke all on function public.sub_item(text, text) from public, anon, authenticated;

create or replace function public.sub_create(p_site text, p_sub text) returns text
language plpgsql security definer set search_path = public as $fn$
declare v_tok text; v_rev text;
begin
  if coalesce(public.my_role(), '') not in ('admin', 'eng') then raise exception 'not allowed'; end if;
  v_rev := public.sub_item(p_site, p_sub) ->> 'rev';
  if public.sub_item(p_site, p_sub) is null then raise exception 'no such submittal'; end if;
  select token into v_tok from public.sub_links
    where site_id = p_site and sub_id = p_sub and coalesce(rev, '') = coalesce(v_rev, '') and code is null
    order by created_at desc limit 1;
  if v_tok is null then
    v_tok := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
    insert into public.sub_links (token, site_id, sub_id, rev) values (v_tok, p_site, p_sub, v_rev);
  end if;
  return v_tok;
end $fn$;
revoke all on function public.sub_create(text, text) from public, anon;
grant execute on function public.sub_create(text, text) to authenticated;

create or replace function public.sub_get(p_token text) returns jsonb
language plpgsql stable security definer set search_path = public as $fn$
declare l public.sub_links; x jsonb; s jsonb;
begin
  if p_token is null or length(p_token) < 40 then return null; end if;
  select * into l from public.sub_links where token = p_token;
  if not found then return null; end if;
  x := public.sub_item(l.site_id, l.sub_id);
  if x is null then return jsonb_build_object('gone', true); end if;
  select data into s from public.sites where id = l.site_id;
  return jsonb_build_object(
    'site', coalesce(s ->> 'name', ''), 'client', coalesce(s ->> 'client', s ->> 'owner', ''), 'consultant', coalesce(s ->> 'consultant', ''),
    'code', coalesce(x ->> 'code', ''), 'title', coalesce(x ->> 'title', ''), 'kind', coalesce(x ->> 'kind', ''),
    'rev', coalesce(l.rev, x ->> 'rev', ''), 'subDate', coalesce(x ->> 'subDate', ''), 'fileId', x ->> 'fileId',
    'stale', coalesce(x ->> 'rev', '') <> coalesce(l.rev, ''),
    'hist', coalesce((select jsonb_agg(jsonb_build_object('rev', h ->> 'rev', 'status', h ->> 'status', 'note', h ->> 'note', 'replyDate', h ->> 'replyDate', 'fileId', h ->> 'fileId'))
                      from jsonb_array_elements(case when jsonb_typeof(x -> 'hist') = 'array' then x -> 'hist' else '[]' end) h), '[]'),
    'answer', l.code, 'by', l.answered_by, 'note', l.note,
    'at', to_char(l.answered_at at time zone 'Asia/Dubai', 'YYYY-MM-DD HH24:MI'));
end $fn$;
revoke all on function public.sub_get(text) from public, anon, authenticated;
grant execute on function public.sub_get(text) to service_role;

-- the consultant's answer, once: A approved, B approved with comments, C revise and resubmit, D rejected
create or replace function public.sub_answer(p_token text, p_code text, p_note text, p_name text, p_file text) returns jsonb
language plpgsql security definer set search_path = public as $fn$
declare l public.sub_links; v_name text := btrim(coalesce(p_name, '')); v_note text := left(btrim(coalesce(p_note, '')), 2000); v_i int; v_day text;
begin
  if p_token is null or length(p_token) < 40 then return null; end if;
  select * into l from public.sub_links where token = p_token for update;
  if not found then return null; end if;
  if l.code is not null then return public.sub_get(p_token); end if;
  if p_code not in ('A', 'B', 'C', 'D') then raise exception 'code'; end if;
  if length(v_name) < 2 or length(v_name) > 80 then raise exception 'name required'; end if;
  if public.sub_item(l.site_id, l.sub_id) is null then return jsonb_build_object('gone', true); end if;
  if coalesce(public.sub_item(l.site_id, l.sub_id) ->> 'rev', '') <> coalesce(l.rev, '') then return public.sub_get(p_token); end if;
  v_day := to_char(now() at time zone 'Asia/Dubai', 'YYYY-MM-DD');
  update public.sub_links set code = p_code, answered_by = v_name, answered_at = now(), note = v_note, file_id = nullif(p_file, '')
    where token = p_token;
  select (e.ord - 1)::int into v_i from public.sites s, jsonb_array_elements(s.data -> 'subs') with ordinality e(x, ord)
    where s.id = l.site_id and e.x ->> 'id' = l.sub_id limit 1;
  update public.sites s set
    data = jsonb_set(s.data, array['subs', v_i::text],
      (s.data -> 'subs' -> v_i) || jsonb_build_object(
        'status', case p_code when 'A' then 'ok' when 'B' then 'okc' else 'rej' end,
        'revCode', p_code, 'replyDate', v_day, 'note', v_note, 'reviewer', v_name, 'replyFileId', coalesce(nullif(p_file, ''), ''),
        'viaLink', true)),
    updated_at = now()
    where s.id = l.site_id;
  perform public.link_notify('📐 رد الاستشاري: ' || p_code || ' — ' || case p_code when 'A' then 'معتمد' when 'B' then 'معتمد بملاحظات' when 'C' then 'أعد التقديم' else 'مرفوض' end,
    coalesce((select data ->> 'name' from public.sites where id = l.site_id), '') || ': ' || coalesce(public.sub_item(l.site_id, l.sub_id) ->> 'code', '') || ' ' || coalesce(public.sub_item(l.site_id, l.sub_id) ->> 'title', '') || ' — ' || v_name);
  return public.sub_get(p_token);
end $fn$;
revoke all on function public.sub_answer(text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.sub_answer(text, text, text, text, text) to service_role;
