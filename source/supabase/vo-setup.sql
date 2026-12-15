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
  return public.vo_get(p_token);
end $fn$;
revoke all on function public.vo_answer(text, boolean, text) from public;
grant execute on function public.vo_answer(text, boolean, text) to anon, authenticated;
