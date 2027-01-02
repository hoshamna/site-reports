-- Assertions on the database after security-setup.sql and backup-setup.sql. Any failure raises an error.
\set ON_ERROR_STOP 1
create or replace function pg_temp.expect(ok boolean, what text) returns void language plpgsql as $$
begin if not coalesce(ok, false) then raise exception 'FAILED: %', what; end if; raise notice 'ok: %', what; end $$;

-- migration
select pg_temp.expect((select data->>'total' from site_fin where id = 's1') = '85000', 'finance moved to site_fin');
select pg_temp.expect(not exists (select 1 from sites where data ?| array['total','payments','purchases']), 'no finance left in sites');
select pg_temp.expect((select data ? 'users' from settings where id = 'company') = false, 'users removed from settings');
select pg_temp.expect((select data->>'cuMainHolder' from settings where id = 'company') = 'u1', 'custody main holder kept');
select pg_temp.expect((select count(*) from legacy_pins) = 2, 'old PINs kept for first sign-in');
select pg_temp.expect(not exists (select 1 from settings where id = '_migrated'), 'old seed flag removed');
select pg_temp.expect((select public from storage.buckets where id = 'media') = false, 'images bucket is private');

-- accounts as the accounts function would create them
insert into profiles (id, auth_id, name, role) values
  ('u1', '11111111-1111-1111-1111-111111111111', 'هشام', 'admin'),
  ('u2', '22222222-2222-2222-2222-222222222222', 'أحمد', 'buyer'),
  ('u3', '33333333-3333-3333-3333-333333333333', 'محمد', 'eng');
delete from legacy_pins;
insert into cu_editors (profile_id) select id from profiles where name in ('هشام', 'GM') on conflict do nothing; -- as custody-guard.sql does once the accounts exist
create temp table r (k text, v text); grant all on r to anon, authenticated;

-- signed out
set role anon;
do $$ begin perform 1 from sites; insert into r values ('anon_sites', 'allowed'); exception when others then insert into r values ('anon_sites', 'denied'); end $$;
insert into r select 'anon_list', count(*)::text from login_list();
reset role;
select pg_temp.expect((select v from r where k = 'anon_sites') = 'denied', 'signed-out users cannot read sites');
select pg_temp.expect((select v from r where k = 'anon_list') = '3', 'sign-in list shows names');
select pg_temp.expect((select string_agg(parameter_name, ',' order by ordinal_position) from information_schema.parameters p join information_schema.routines r on r.specific_name = p.specific_name
  where r.routine_name = 'login_list' and p.parameter_mode = 'OUT') = 'id,name,role,legacy', 'sign-in list returns names and roles only, no PIN data');

-- buyer
set role authenticated; set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
insert into r select 'b_fin', count(*)::text from site_fin;
insert into r select 'b_cu', string_agg(id, ',' order by id) from custody;
insert into r select 'b_bk', count(*)::text from backups;
insert into custody (id, data) values ('c9', '{"kind":"exp","by":"أحمد","amount":5}');
do $$ begin insert into custody (id, data) values ('c10', '{"kind":"dep","amount":999}'); insert into r values ('b_dep', 'allowed'); exception when others then insert into r values ('b_dep', 'denied'); end $$;
update sites set data = '{}' where id = 's1';
do $$ begin perform public.make_backup('manual'); insert into r values ('b_mk', 'allowed'); exception when others then insert into r values ('b_mk', 'denied'); end $$;
do $$ begin insert into settings values ('company', '{}') on conflict (id) do update set data = '{}'; insert into r values ('b_set', 'allowed'); exception when others then insert into r values ('b_set', 'denied'); end $$;
reset role;
select pg_temp.expect((select v from r where k = 'b_fin') = '0', 'buyer cannot read finance');
select pg_temp.expect((select v from r where k = 'b_cu') = 'c2,c3', 'buyer sees only his own custody entries');
select pg_temp.expect((select created_by from custody where id = 'c9') = '22222222-2222-2222-2222-222222222222', 'buyer can add an invoice, stamped with his account');
select pg_temp.expect((select v from r where k = 'b_dep') = 'denied', 'buyer cannot record a deposit');
select pg_temp.expect((select data->>'name' from sites where id = 's1') = 'فيلا', 'buyer cannot change a site');
select pg_temp.expect((select v from r where k = 'b_bk') = '0' and (select v from r where k = 'b_mk') = 'denied', 'buyer cannot see or make backups');
select pg_temp.expect((select v from r where k = 'b_set') = 'denied', 'buyer cannot change company settings');

-- engineer
set role authenticated; set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
insert into r select 'e_fin', count(*)::text from site_fin;
update sites set data = data || '{"notes":"x"}' where id = 's1';
delete from sites where id = 's2';
reset role;
select pg_temp.expect((select v from r where k = 'e_fin') = '0', 'engineer cannot read finance');
select pg_temp.expect((select data->>'notes' from sites where id = 's1') = 'x', 'engineer can edit a site');
select pg_temp.expect(exists (select 1 from sites where id = 's2'), 'engineer cannot delete a site');

-- full access
set role authenticated; set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
insert into r select 'a_fin', count(*)::text from site_fin;
insert into r select 'a_cu', count(*)::text from custody;
select public.make_backup('manual');
reset role;
select pg_temp.expect((select v from r where k = 'a_fin') = '2' and (select v from r where k = 'a_cu') = '5', 'full access sees finance and all custody');
select pg_temp.expect((select (data->'sites'->'s1'->>'total') from backups order by id desc limit 1) = '85000', 'backup contains sites with their finance');

-- account without a profile (e.g. someone signing themselves up)
set role authenticated; set request.jwt.claim.sub = '44444444-4444-4444-4444-444444444444';
insert into r select 'x_sites', count(*)::text from sites;
reset role;
select pg_temp.expect((select v from r where k = 'x_sites') = '0', 'an account without a profile sees nothing');

-- backups keep the last 30 (run as the nightly job does: no signed-in user)
reset request.jwt.claim.sub;
do $$ begin for i in 1..35 loop perform public.make_backup('auto'); end loop; end $$;
select pg_temp.expect((select count(*) from backups where kind = 'auto') = 30, 'only the last 30 automatic backups are kept');

-- reminder key is readable by the server only
set role authenticated; set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
do $$ begin perform 1 from app_secrets; insert into r values ('sec', 'allowed'); exception when others then insert into r values ('sec', 'denied'); end $$;
reset role; reset request.jwt.claim.sub;
select pg_temp.expect((select v from r where k = 'sec') = 'denied', 'the reminder key is hidden even from full-access users');
select pg_temp.expect(length((select value from app_secrets where id = 'cron')) = 64, 'a random reminder key was created');

-- documents: numbering in the database, full access only, never deleted
select pg_temp.expect((select last from doc_counters where counter = 'rv') = 1022, 'receipt vouchers continue after 01022');
select pg_temp.expect((select last from doc_counters where counter = 'inv') = 437, 'invoices continue from the app''s last invoice number');
set role authenticated; set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
insert into r select 'rv1', public.next_doc_no('rv')::text;
insert into r select 'rv2', public.next_doc_no('rv')::text;
insert into r select 'inv1', public.next_doc_no('inv')::text;
insert into docs (id, data) values ('d1', '{"kind":"tax","counter":"inv","seq":500}');
insert into r select 'inv2', public.next_doc_no('inv')::text;
do $$ begin perform public.set_doc_counter('inv', 100); insert into r values ('lower', 'allowed'); exception when others then insert into r values ('lower', 'denied'); end $$;
do $$ begin delete from docs where id = 'd1'; if found then insert into r values ('del', 'allowed'); else insert into r values ('del', 'denied'); end if; exception when others then insert into r values ('del', 'denied'); end $$;
insert into r select 'a_docs', count(*)::text from docs;
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
do $$ begin perform public.next_doc_no('rv'); insert into r values ('b_no', 'allowed'); exception when others then insert into r values ('b_no', 'denied'); end $$;
insert into r select 'b_docs', count(*)::text from docs;
do $$ begin insert into docs (id, data) values ('d2', '{}'); insert into r values ('b_ins', 'allowed'); exception when others then insert into r values ('b_ins', 'denied'); end $$;
set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
insert into r select 'e_cnt', count(*)::text from doc_counters;
reset role; reset request.jwt.claim.sub;
select pg_temp.expect((select v from r where k = 'rv1') = '1023' and (select v from r where k = 'rv2') = '1024', 'each receipt voucher gets the next number');
select pg_temp.expect((select v from r where k = 'inv1') = '438', 'tax and progress invoices share the invoice counter');
select pg_temp.expect((select v from r where k = 'inv2') = '501', 'the counter never goes below a number already used');
select pg_temp.expect((select v from r where k = 'lower') = 'denied', 'the counter cannot be set below an issued number');
select pg_temp.expect((select v from r where k = 'del') = 'denied' and (select v from r where k = 'a_docs') = '1', 'issued documents cannot be deleted');
select pg_temp.expect((select v from r where k = 'b_no') = 'denied' and (select v from r where k = 'b_docs') = '0' and (select v from r where k = 'b_ins') = 'denied', 'a buyer cannot see, number or add documents');
select pg_temp.expect((select v from r where k = 'e_cnt') = '0', 'an engineer cannot see the counters');
-- issued invoices are locked (Dec 2026): only stamps, PAID, links and cancelling (with its reason); a credit-note counter
insert into docs (id, data) values ('d3', '{"kind":"tax","counter":"inv","seq":600,"no":"INV/2026/600","status":"issued","to":"A","lines":[{"desc":"x","amount":100}],"vat":5}'),
  ('d4', '{"kind":"rv","counter":"rv","seq":2000,"no":"02000","status":"issued","amount":50}');
set role authenticated; set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
do $$ begin update docs set data = jsonb_set(data, '{lines,0,amount}', '90') where id = 'd3'; insert into r values ('lk_amt', 'allowed'); exception when others then insert into r values ('lk_amt', 'denied'); end $$;
do $$ begin update docs set data = data || '{"to":"B"}' where id = 'd3'; insert into r values ('lk_to', 'allowed'); exception when others then insert into r values ('lk_to', 'denied'); end $$;
do $$ begin update docs set data = data || '{"paidStamp":true,"paidDate":"2026-12-01","stamp":true}' where id = 'd3'; insert into r values ('lk_paid', 'allowed'); exception when others then insert into r values ('lk_paid', 'denied'); end $$;
do $$ begin update docs set data = data || '{"status":"void","voidReason":"by mistake"}' where id = 'd3'; insert into r values ('lk_void', 'allowed'); exception when others then insert into r values ('lk_void', 'denied'); end $$;
do $$ begin update docs set data = data || '{"status":"issued"}' where id = 'd3'; insert into r values ('lk_back', 'allowed'); exception when others then insert into r values ('lk_back', 'denied'); end $$;
do $$ begin update docs set data = data || '{"amount":60}' where id = 'd4'; insert into r values ('lk_rv', 'allowed'); exception when others then insert into r values ('lk_rv', 'denied'); end $$;
insert into r select 'cn1', public.next_doc_no('cn')::text;
reset role; reset request.jwt.claim.sub;
select pg_temp.expect((select v from r where k = 'lk_amt') = 'denied' and (select v from r where k = 'lk_to') = 'denied', 'an issued invoice''s amounts and client cannot change');
select pg_temp.expect((select v from r where k = 'lk_paid') = 'allowed' and (select v from r where k = 'lk_void') = 'allowed', 'an issued invoice may take the PAID stamp, and be cancelled');
select pg_temp.expect((select v from r where k = 'lk_back') = 'denied', 'a cancelled invoice stays cancelled');
select pg_temp.expect((select v from r where k = 'lk_rv') = 'allowed', 'a receipt voucher is not locked');
select pg_temp.expect((select v from r where k = 'cn1') = '1', 'credit notes have their own numbers from 1');
delete from docs where id in ('d3', 'd4');
do $$ begin perform public.make_backup('auto'); end $$;
select pg_temp.expect((select data->'docs' ? 'd1' from backups order by id desc limit 1), 'the daily backup includes the documents');

-- custody guard: only Hesham and GM edit, delete or review invoices; others complete theirs until «✓ حفظ» or 24 hours
insert into profiles (id, auth_id, name, role) values ('u4', '44444444-4444-4444-4444-444444444444', 'سالم', 'admin') on conflict do nothing;
update settings set data = data || '{"cuHolders":["أحمد"]}' where id = 'company';
create or replace function pg_temp.now_ms() returns bigint language sql as $f$ select (extract(epoch from now()) * 1000)::bigint $f$;
set role authenticated; set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
insert into custody (id, data) values ('g1', jsonb_build_object('kind','exp','by','محمد','holder','main','hv',2,'hvm',1,'rev',jsonb_build_object('by','me'),'amount',50,'createdAt',pg_temp.now_ms()));
update custody set data = data || '{"holder":"main","rev":{"by":"me"},"amount":60}' where id = 'g1';
insert into custody (id, data) values ('g4', jsonb_build_object('kind','exp','amount',9,'createdAt',pg_temp.now_ms()));
do $$ begin delete from custody where id = 'g4'; insert into r values ('g_del_own', case when found then 'allowed' else 'none' end); exception when others then insert into r values ('g_del_own', 'denied'); end $$;
insert into custody (id, data) values ('g5', jsonb_build_object('kind','exp','amount',9,'createdAt',pg_temp.now_ms() + 30::bigint*86400000));
insert into r select 'g_future', (data->>'createdAt')::bigint <= pg_temp.now_ms() + 1000 from custody where id = 'g5';
do $$ begin update custody set data = data || jsonb_build_object('amount',1,'createdAt',pg_temp.now_ms() + 30::bigint*86400000) where id = 'g5'; end $$;
insert into r select 'g_future2', (data->>'createdAt')::bigint <= pg_temp.now_ms() + 1000 from custody where id = 'g5';
reset role;
set request.jwt.claim.sub = '';
update custody set data = data || jsonb_build_object('createdAt', pg_temp.now_ms() - 2*86400000) where id = 'g5';   -- two days pass
set role authenticated; set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
do $$ begin update custody set data = data || '{"amount":1}' where id = 'g5'; insert into r values ('g_old', 'allowed'); exception when others then insert into r values ('g_old', 'denied'); end $$;
do $$ begin insert into custody (id, data) values ('g6', '{"kind":"exp","amount":-300}'); insert into r values ('g_neg', 'allowed'); exception when others then insert into r values ('g_neg', 'denied'); end $$;
do $$ begin insert into custody (id, data) values ('g7', '{"kind":"exp","amount":"300"}'); insert into r values ('g_txt', 'allowed'); exception when others then insert into r values ('g_txt', 'denied'); end $$;
do $$ begin insert into custody (id, data) values ('g8', '{"kind":"exp","amount":30,"vat":-2}'); insert into r values ('g_vat', 'allowed'); exception when others then insert into r values ('g_vat', 'denied'); end $$;
do $$ begin insert into custody (id, data) values ('g8b', '{"kind":"exp","amount":30,"vat":300}'); insert into r values ('g_vat2', 'allowed'); exception when others then insert into r values ('g_vat2', 'denied'); end $$;
do $$ begin insert into custody (id, data) values ('g8c', '{"kind":"exp","amount":30,"pay":"credit","paid":40}'); insert into r values ('g_paid', 'allowed'); exception when others then insert into r values ('g_paid', 'denied'); end $$;
do $$ begin insert into custody (id, data) values ('g8d', '{"kind":"exp","amount":30,"pay":"credit","paid":-1}'); insert into r values ('g_paidn', 'allowed'); exception when others then insert into r values ('g_paidn', 'denied'); end $$;
do $$ begin insert into custody (id, data) values ('g8e', '{"kind":"exp","amount":30,"pay":"credit","paid":10}'); insert into r values ('g_paidok', 'allowed'); exception when others then insert into r values ('g_paidok', 'denied'); end $$;
insert into custody (id, data) values ('g9', '{"kind":"exp","amount":0}');
do $$ begin update custody set data = data || '{"amount":-60}' where id = 'g9'; insert into r values ('g_negu', 'allowed'); exception when others then insert into r values ('g_negu', 'denied'); end $$;
reset role;
select pg_temp.expect((select v from r where k = 'g_future') = 'true' and (select v from r where k = 'g_future2') = 'true', 'an invoice''s time is the server''s, not a later date sent by the phone');
select pg_temp.expect((select v from r where k = 'g_neg') = 'denied' and (select v from r where k = 'g_negu') = 'denied', 'an employee cannot record a negative invoice amount');
select pg_temp.expect((select v from r where k = 'g_txt') = 'denied' and (select v from r where k = 'g_vat') = 'denied', 'an invoice amount must be a number, its VAT not negative');
select pg_temp.expect((select v from r where k = 'g_vat2') = 'denied', 'an invoice''s VAT cannot be more than its total');
select pg_temp.expect((select v from r where k = 'g_paid') = 'denied' and (select v from r where k = 'g_paidn') = 'denied' and (select v from r where k = 'g_paidok') = 'allowed', 'the part paid at once on a credit invoice: not negative, not more than the invoice');
select pg_temp.expect(exists (select 1 from custody where id = 'g9'), 'an invoice with no amount yet (still being read) is accepted');
select pg_temp.expect((select data->>'holder' from custody where id = 'g1') = 'أحمد', 'an employee who holds custody: his invoice goes to his own custody, whatever the app sent');
select pg_temp.expect((select data->>'by' from custody where id = 'g1') = 'أحمد', 'an invoice is recorded in the name of who uploaded it');
select pg_temp.expect(not (select data ? 'rev' from custody where id = 'g1') and not (select data ? 'hvm' from custody where id = 'g1'), 'an employee cannot mark his invoice reviewed');
select pg_temp.expect((select (data->>'amount')::int from custody where id = 'g1') = 60, 'an employee can complete his invoice before saving it');
select pg_temp.expect((select v from r where k = 'g_del_own') = 'denied' and exists (select 1 from custody where id = 'g4'), 'an employee cannot delete even his own invoice');
select pg_temp.expect((select v from r where k = 'g_old') = 'denied', 'an unsaved invoice locks itself after 24 hours');
set role authenticated; set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
update custody set data = data || '{"ok":true,"amount":61,"fileId":"pic-g1"}' where id = 'g1';
do $$ begin update custody set data = data || '{"amount":999}' where id = 'g1'; insert into r values ('g_upd', 'allowed'); exception when others then insert into r values ('g_upd', 'denied'); end $$;
reset role;
select pg_temp.expect((select (data->>'amount')::int from custody where id = 'g1') = 61 and (select v from r where k = 'g_upd') = 'denied', 'after «✓ حفظ» the employee can no longer change it');
-- another full-access user who is not Hesham or GM
set role authenticated; set request.jwt.claim.sub = '44444444-4444-4444-4444-444444444444';
do $$ begin update custody set data = data || '{"amount":5}' where id = 'g1'; insert into r values ('s_upd', 'allowed'); exception when others then insert into r values ('s_upd', 'denied'); end $$;
do $$ begin update custody set data = data || '{"rev":{"by":"سالم"}}' where id = 'g4'; insert into r values ('s_rev', 'allowed'); exception when others then insert into r values ('s_rev', 'denied'); end $$;
do $$ begin delete from custody where id = 'g1'; insert into r values ('s_del', 'allowed'); exception when others then insert into r values ('s_del', 'denied'); end $$;
insert into custody (id, data) values ('s_dep', '{"kind":"dep","amount":500}');
update custody set data = data || '{"amount":600}' where id = 's_dep';
reset role;
select pg_temp.expect((select v from r where k = 's_upd') = 'denied' and (select v from r where k = 's_rev') = 'denied' and (select v from r where k = 's_del') = 'denied', 'another full-access user cannot change, review or delete invoices');
select pg_temp.expect((select (data->>'amount')::int from custody where id = 's_dep') = 600, 'deposits stay as before for full-access users');
-- Hesham
set role authenticated; set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
update custody set data = data || '{"rev":{"by":"هشام"},"holder":"main","hvm":1,"amount":62}' where id = 'g1';
delete from custody where id = 'g4';
reset role;
select pg_temp.expect((select data->>'holder' from custody where id = 'g1') = 'main' and (select data ? 'rev' from custody where id = 'g1') and (select (data->>'amount')::int from custody where id = 'g1') = 62, 'Hesham can review, edit and choose the custody of any invoice');
select pg_temp.expect(not exists (select 1 from custody where id = 'g4'), 'Hesham can delete an invoice');
set role authenticated; set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
insert into custody (id, data) values ('g3', jsonb_build_object('kind','exp','holder','محمد','amount',7,'createdAt',pg_temp.now_ms()));
reset role;
select pg_temp.expect((select data->>'holder' from custody where id = 'g3') = 'main', 'an employee without custody: his invoice stays on the main custody');

-- audit log: every change recorded by the server, readable only by Hesham and GM, never changeable
select pg_temp.expect((select actor_name from audit_log where tbl = 'custody' and row_id = 'g1' and op = 'update' order by id desc limit 1) = 'هشام', 'audit: Hesham''s edit of an invoice is recorded with his name');
select pg_temp.expect((select (old->>'amount')::numeric from audit_log where tbl = 'custody' and row_id = 'g1' and op = 'update' order by id desc limit 1) is not null
  and (select (new->>'amount')::int from audit_log where tbl = 'custody' and row_id = 'g1' and op = 'update' order by id desc limit 1) = 62, 'audit: before and after kept');
select pg_temp.expect(exists (select 1 from audit_log where tbl = 'custody' and row_id = 'g4' and op = 'delete' and old is not null), 'audit: a deleted invoice is kept in the log');
insert into r select 'a_n0', count(*)::text from audit_log where tbl = 'custody' and row_id = 'g1';
set role authenticated; set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
update custody set data = data || jsonb_build_object('updatedAt', 123) where id = 'g1';
update settings set data = data || '{"payCarry":{"emp":"u1","amount":4000}}' where id = 'company';
insert into r select 'a_h', count(*)::text from audit_of('custody', 'g1');
do $$ begin delete from audit_log; insert into r values ('a_del', (select count(*)::text from audit_log)); exception when others then insert into r values ('a_del', 'denied'); end $$;
reset role;
select pg_temp.expect((select count(*) from audit_log where tbl = 'custody' and row_id = 'g1')::text = (select v from r where k = 'a_n0'), 'audit: a save that only stamps updatedAt adds no line');
select pg_temp.expect((select new from audit_log where tbl = 'settings' order by id desc limit 1) = '{"payCarry":{"emp":"u1","amount":4000}}'::jsonb, 'audit: settings keep only the keys that changed');
select pg_temp.expect((select v::int from r where k = 'a_h') >= 2, 'audit: Hesham reads an invoice''s history');
select pg_temp.expect((select v from r where k = 'a_del') <> '0', 'audit: nobody can empty the log');
set role authenticated; set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
insert into r select 'a_b', count(*)::text from audit_log;
reset role;
select pg_temp.expect((select v from r where k = 'a_b') = '0', 'audit: a buyer sees nothing of the log');

-- payroll in its own tables; GM alone approves
select pg_temp.expect((select data->>'name' from payroll where id = 'staff:e1') = 'A' and (select data->>'ord' from payroll where id = 'staff:e1') = '1', 'payroll: staff moved from the settings');
select pg_temp.expect((select (data->'e1'->>'other')::int from payroll where id = 'draft:2026-11') = -50 and (select (data->>'amount')::int from payroll where id = 'carry') = 4000, 'payroll: drafts and carried amount moved');
select pg_temp.expect((select data->>'by' from pay_approvals where id = '2026-10') = 'GM', 'payroll: approvals moved');
select pg_temp.expect(not ((select data from settings where id = 'company') ?| array['staff','payDraft','payAppr']), 'payroll: removed from the settings');
insert into profiles (id, auth_id, name, role) values ('u9', '99999999-9999-9999-9999-999999999999', 'GM', 'admin') on conflict do nothing;
insert into cu_editors (profile_id) values ('u9') on conflict do nothing;
insert into gm_account (profile_id) values ('u9') on conflict do nothing;   -- as payroll-setup.sql does once from the account named GM
insert into profiles (id, auth_id, name, role) values ('u10', 'aaaaaaaa-0000-0000-0000-000000000010', 'gm', 'admin') on conflict do nothing;
set role authenticated; set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000010';
do $$ begin perform approve_payroll('2026-09', '{"total":1}'); insert into r values ('p_fake', 'allowed'); exception when others then insert into r values ('p_fake', 'denied'); end $$;
reset role;
select pg_temp.expect((select v from r where k = 'p_fake') = 'denied', 'payroll: another account named «gm» cannot approve; GM is known by its account');
set role authenticated; set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
insert into payroll (id, data) values ('staff:e2', '{"id":"e2","name":"B"}');
do $$ begin perform approve_payroll('2026-11', '{"total":13350}'); insert into r values ('p_h', 'allowed'); exception when others then insert into r values ('p_h', 'denied'); end $$;
do $$ begin insert into pay_approvals (id, data) values ('2026-12', '{"by":"GM"}'); insert into r values ('p_hd', 'allowed'); exception when others then insert into r values ('p_hd', 'denied'); end $$;
reset role;
select pg_temp.expect(exists (select 1 from payroll where id = 'staff:e2'), 'payroll: Hesham adds an employee');
select pg_temp.expect((select v from r where k = 'p_h') = 'denied' and (select v from r where k = 'p_hd') = 'denied', 'payroll: Hesham cannot approve, not even by writing the table');
set role authenticated; set request.jwt.claim.sub = '99999999-9999-9999-9999-999999999999';
select approve_payroll('2026-11', '{"total":13350,"by":"someone else"}');
reset role;
select pg_temp.expect((select data->>'by' from pay_approvals where id = '2026-11') = 'GM' and (select (data->>'total')::int from pay_approvals where id = '2026-11') = 13350, 'payroll: GM approves; the server writes who approved');
set role authenticated; set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
insert into r select 'p_b', count(*)::text from payroll;
reset role;
select pg_temp.expect((select v from r where k = 'p_b') = '0', 'payroll: a buyer sees none of it');

-- usage limits for the reading and notification functions
set role authenticated; set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
do $$ declare ok int := 0; begin for i in 1..65 loop if api_take('read') then ok := ok + 1; end if; end loop; insert into r values ('l_read', ok::text); end $$;
insert into r values ('l_push', api_take('push')::text);
reset role;
select pg_temp.expect((select v from r where k = 'l_read') = '60', 'limits: 60 readings per 10 minutes, then refused');
select pg_temp.expect((select v from r where k = 'l_push') = 'true', 'limits: each kind counted apart');
set role authenticated; set request.jwt.claim.sub = '55555555-5555-5555-5555-555555555555';
insert into r values ('l_stranger', api_take('read')::text);
reset role;
select pg_temp.expect((select v from r where k = 'l_stranger') = 'false', 'limits: a sign-in without an app account gets nothing');

-- which setup files have run
select pg_temp.expect((select count(*) from jsonb_each(schema_status()) where value = 'true'::jsonb) = 13, 'status: all thirteen setup files are seen as run');

select pg_temp.expect((select length(value) from app_secrets where id = 'pin_pepper') = 64, 'sign-in key made once by limits-setup.sql');
set role authenticated; set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
do $$ begin perform 1 from app_secrets; insert into r values ('s_read', 'allowed'); exception when others then insert into r values ('s_read', 'denied'); end $$;
reset role;
select pg_temp.expect((select v from r where k = 's_read') = 'denied', 'sign-in key unreadable from the app, even for Hesham');

-- stability: outdated app copies cannot save; rows carry a version; errors are logged
update app_meta set value = 2026120701 where id = 'min_app_version';
set role authenticated; set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
do $$ begin insert into custody (id, data) values ('st1', '{"kind":"dep","amount":5}'); insert into r values ('st_old', 'allowed'); exception when others then insert into r values ('st_old', 'denied'); end $$;
insert into custody (id, data) values ('st2', '{"kind":"dep","amount":5,"appv":2026120701}');
update custody set data = data || '{"amount":6,"v0":1}' where id = 'st2';
do $$ begin update custody set data = data || '{"amount":7,"v0":1}' where id = 'st2'; insert into r values ('st_conf', 'allowed'); exception when others then insert into r values ('st_conf', 'denied'); end $$;
update custody set data = data || '{"amount":8,"v0":"force"}' where id = 'st2';
insert into app_errors (msg, stack, place) values ('boom', 'at x', 'cust');
insert into r select 'st_err', count(*)::text from app_errors;
reset role;
select pg_temp.expect((select v from r where k = 'st_old') = 'denied', 'stability: a save from an outdated app is refused');
select pg_temp.expect((select (data->>'v')::int from custody where id = 'st2') = 3 and not ((select data from custody where id = 'st2') ? 'v0'), 'stability: each save raises the row version');
select pg_temp.expect((select v from r where k = 'st_conf') = 'denied', 'stability: a save based on an older version is refused, not written over');
select pg_temp.expect((select (data->>'amount')::int from custody where id = 'st2') = 8, 'stability: a restore (force) still goes through');
select pg_temp.expect((select v from r where k = 'st_err') = '1' and (select name from app_errors limit 1) = 'هشام', 'stability: errors logged with the user''s name, read by Hesham');
set role authenticated; set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
insert into r select 'st_berr', count(*)::text from app_errors;
reset role;
select pg_temp.expect((select v from r where k = 'st_berr') = '0', 'stability: a buyer reads no errors');
update app_meta set value = 0 where id = 'min_app_version';

-- ledger: balances computed by the server, the same way as the app (delta / holderOf)
set request.jwt.claim.sub = '';   -- set up the rows as the server itself, not as the last signed-in test user
delete from custody;
insert into custody (id, data) values
  ('l1', '{"kind":"dep","amount":1000}'),
  ('l2', '{"kind":"exp","amount":"100.5 AED","pay":"cash"}'),          -- a text amount is read like parseFloat
  ('l3', '{"amount":50}'),                                              -- no kind: an invoice
  ('l4', '{"kind":"exp","amount":70,"pay":"credit"}'),                  -- on credit: not from the custody
  ('l5', '{"kind":"exp","amount":30,"pay":"gm"}'),                      -- paid by the GM directly
  ('l6', '{"kind":"exp","amount":40,"holder":"Ali","hv":2}'),           -- off Ali's custody
  ('l7', '{"kind":"exp","amount":20,"holder":"Ali"}'),                  -- older entry (no hv): stays on main
  ('l8', '{"kind":"xfer","amount":300,"to":"Ali","hv":2}'),             -- main → Ali
  ('l9', '{"kind":"xfer","amount":60,"to":"Ali","hv":2,"dir":"back"}'), -- Ali → main
  ('l10','{"kind":"xfer","amount":999,"to":"Ali"}'),                    -- old transfer: moves nothing
  ('l11','{"kind":"spay","amount":80,"method":"cash"}'),
  ('l12','{"kind":"spay","amount":500,"method":"cheque"}'),             -- cheque: not from the custody
  ('l13','{"kind":"close","amount":12345}'),
  ('l14','{"kind":"exp","amount":"abc"}'),                              -- unreadable amount: 0
  ('l15','{"kind":"dep","amount":"1,200.5"}'),                          -- thousands separator: 1200.5 (not 1)
  ('l16','{"kind":"dep","amount":"١٬٠٠٠"}'),                            -- Arabic digits and separator: 1000
  ('l17','{"kind":"exp","amount":90,"pay":"credit","paid":25,"holder":"Ali","hv":2}'), -- part paid from Ali's custody, the rest on credit
  ('l18','{"kind":"exp","amount":40,"pay":"credit","paid":"100"}');     -- part paid above the invoice: only the invoice (40) off main
set role authenticated; set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
insert into r values ('lg_h', custody_balances()::text);
reset role;
select pg_temp.expect((select (v::jsonb->>'main')::numeric from r where k = 'lg_h') = 1000 - 100.5 - 50 - 20 - 300 + 60 - 80 + 1200.5 + 1000 - 40, 'ledger: main custody balance as the app computes it');
select pg_temp.expect((select (v::jsonb->'holders'->>'Ali')::numeric from r where k = 'lg_h') = 300 - 60 - 40 - 25, 'ledger: an employee''s custody balance');
insert into profiles (id, auth_id, name, role) values ('u7', '77777777-7777-7777-7777-777777777777', 'Ali', 'buyer') on conflict do nothing;
set role authenticated; set request.jwt.claim.sub = '77777777-7777-7777-7777-777777777777';
insert into r values ('lg_ali', custody_balances()::text);
reset role;
select pg_temp.expect((select v::jsonb->'main' from r where k = 'lg_ali') = 'null'::jsonb and (select (v::jsonb->'holders'->>'Ali')::numeric from r where k = 'lg_ali') = 175, 'ledger: an employee sees only his own balance');

-- security, second batch (Dec 2026 review)
-- backups: only Hesham and GM (they hold the payroll)
set role authenticated; set request.jwt.claim.sub = '44444444-4444-4444-4444-444444444444';
insert into r select 'bk_s', count(*)::text from backups;
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
insert into r select 'bk_h', count(*)::text from backups;
reset role;
select pg_temp.expect((select v from r where k = 'bk_s') = '0' and (select v::int from r where k = 'bk_h') > 0, 'backups: readable by Hesham and GM only, not by another full-access account');

-- files: those of custody, finance, documents and payroll are private
set request.jwt.claim.sub = '';
insert into storage.objects (bucket_id, name, owner_id) values
  ('media', 'photo1', '11111111-1111-1111-1111-111111111111'),   -- a site photo
  ('media', 'inv1',   '11111111-1111-1111-1111-111111111111'),   -- an invoice in Ahmed's custody, uploaded by Hesham
  ('media', 'rcpt1',  '11111111-1111-1111-1111-111111111111'),   -- the bank receipt of the salaries
  ('media', 'own1',   '33333333-3333-3333-3333-333333333333');   -- a purchase invoice the engineer uploaded
insert into custody (id, data) values ('f1', '{"kind":"exp","by":"أحمد","amount":5,"fileId":"inv1"}');
insert into payroll (id, data) values ('ask:2026-12', '{"fileId":"rcpt1"}');
insert into site_fin (id, data) values ('s9', '{"purchases":[{"fileId":"own1"}]}') on conflict (id) do update set data = excluded.data;
update sites set data = data || '{"photos":[{"fileId":"photo1"}]}' where id = 's1';
set role authenticated; set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
insert into r select 'f_eng', string_agg(name, ',' order by name) from storage.objects;
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
insert into r select 'f_buy', string_agg(name, ',' order by name) from storage.objects;
with u as (update storage.objects set owner_id = owner_id where name = 'inv1' returning 1) insert into r select 'f_swap', count(*)::text from u;
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
insert into r select 'f_h', count(*)::text from storage.objects;
reset role;
select pg_temp.expect((select v from r where k = 'f_eng') = 'own1,photo1', 'files: an engineer sees site photos and his own uploads, not invoices or salary receipts');
select pg_temp.expect((select v from r where k = 'f_buy') = 'inv1,photo1', 'files: an employee sees the invoice of a custody entry that is his');
select pg_temp.expect((select v from r where k = 'f_swap') = '0', 'files: an employee cannot replace a file');
select pg_temp.expect((select v from r where k = 'f_h') = '4', 'files: Hesham sees them all');

-- sign-in attempts: counted before the PIN is checked, under a lock
set role authenticated; set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
do $$ begin perform login_begin('u2'); insert into r values ('lg_app', 'allowed'); exception when others then insert into r values ('lg_app', 'denied'); end $$;
reset role;
select pg_temp.expect((select v from r where k = 'lg_app') = 'denied', 'sign-in counter: not callable from the app');
do $$ declare j jsonb; tries int := 0; begin
  update profiles set data = coalesce(data, '{}'::jsonb) - 'fails' - 'lockUntil' where id = 'u3';
  for i in 1..8 loop j := login_begin('u3'); if j ? 'n' then tries := tries + 1; end if; end loop;   -- eight at once, none finished
  insert into r values ('lg_tries', tries::text), ('lg_locked', (login_begin('u3') ? 'until')::text);
end $$;
select pg_temp.expect((select v from r where k = 'lg_tries') = '5' and (select v from r where k = 'lg_locked') = 'true', 'sign-in counter: attempts sent together still get only 5 tries, then the account is locked');
do $$ declare j jsonb; begin
  update profiles set data = coalesce(data, '{}'::jsonb) - 'fails' - 'lockUntil' where id = 'u3';
  perform login_begin('u3'); perform login_end('u3', false);
  perform login_begin('u3'); perform login_end('u3', null);           -- Auth was down: not counted
  insert into r values ('lg_refund', (select data->>'fails' from profiles where id = 'u3'));
  perform login_begin('u3'); perform login_end('u3', true);
  insert into r values ('lg_ok', coalesce((select data->>'fails' from profiles where id = 'u3'), 'none') || ',' || (select data->>'pw3' from profiles where id = 'u3'));
end $$;
select pg_temp.expect((select v from r where k = 'lg_refund') = '1', 'sign-in counter: a check that could not be made is given back');
select pg_temp.expect((select v from r where k = 'lg_ok') = 'none,true', 'sign-in counter: cleared by the right PIN');

-- the old password form retired once: accounts not signed in since are locked until given a new PIN
insert into auth.users (id, encrypted_password, last_sign_in_at, updated_at) values
  ('22222222-2222-2222-2222-222222222222', 'old-hash', '2026-12-01', '2026-12-01'),   -- Ahmed: not since
  ('33333333-3333-3333-3333-333333333333', 'new-hash', '2026-12-09', '2026-12-09'),   -- Mohammed: signed in since
  ('11111111-1111-1111-1111-111111111111', 'old-hash', '2026-12-01', '2026-12-01')    -- Hesham: never touched
on conflict (id) do update set encrypted_password = excluded.encrypted_password, last_sign_in_at = excluded.last_sign_in_at, updated_at = excluded.updated_at;
delete from app_secrets where id = 'pw_retired';
\ir ../../source/supabase/security2-setup.sql
select pg_temp.expect((select data->>'pwReset' from profiles where id = 'u2') = 'true' and (select encrypted_password from auth.users where id = '22222222-2222-2222-2222-222222222222') like '$2%', 'old passwords: an account not signed in since is marked and its old password replaced');
select pg_temp.expect((select data ? 'pwReset' from profiles where id = 'u3') = false and (select encrypted_password from auth.users where id = '33333333-3333-3333-3333-333333333333') = 'new-hash', 'old passwords: an account signed in since is left alone');
select pg_temp.expect((select data ? 'pwReset' from profiles where id = 'u1') = false and (select encrypted_password from auth.users where id = '11111111-1111-1111-1111-111111111111') = 'old-hash', 'old passwords: Hesham''s and GM''s accounts are never locked out');
select pg_temp.expect((login_begin('u2'))->>'error' = 'reset', 'old passwords: the marked account is refused until it has a new PIN');
update profiles set data = data - 'pwReset' where id = 'u2';    -- the management gives a new PIN
update auth.users set encrypted_password = 'x', last_sign_in_at = '2026-11-01' where id = '22222222-2222-2222-2222-222222222222';
\ir ../../source/supabase/security2-setup.sql
select pg_temp.expect((select data ? 'pwReset' from profiles where id = 'u2') = false, 'old passwords: retired once only, a later run touches nobody');

-- phase 1, items 2–4: the server's supplier balances, payroll totals and VAT on the dataset the app is tested with
-- (fixtures/ledger.json; tests/e2e/ledger-crosscheck.test.js checks the app gives the same «expect»)
\set fx `cat ../fixtures/ledger.json`
set request.jwt.claim.sub = '';
create temp table fx as select :'fx'::jsonb as j; grant select on fx to authenticated;
delete from custody; delete from payroll; delete from docs; delete from site_fin; delete from sites;
insert into sites (id, data) select k, v from fx, jsonb_each(j -> 'sites') as e(k, v);
update settings set data = data || (select j -> 'settings' from fx) where id = 'company';
insert into custody (id, data) select k, v from fx, jsonb_each(j -> 'custody') as e(k, v);
insert into payroll (id, data) select k, v from fx, jsonb_each(j -> 'payroll') as e(k, v);
insert into docs (id, data) select k, v from fx, jsonb_each(j -> 'docs') as e(k, v);
insert into site_fin (id, data) select k, v from fx, jsonb_each(j -> 'site_fin') as e(k, v);
set role authenticated; set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
insert into r values ('x_sup', supplier_balances()::text), ('x_p10', payroll_month('2026-10')::text), ('x_p11', payroll_month('2026-11')::text),
  ('x_vat', vat_quarter('2026-10-01', '2026-12-31')::text),
  ('x_srep', (select sites_report(j -> 'srep' ->> 'from', j -> 'srep' ->> 'to')::text from fx));
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
do $$ begin perform supplier_balances(); insert into r values ('x_sup_b', 'allowed'); exception when others then insert into r values ('x_sup_b', 'denied'); end $$;
do $$ begin perform payroll_month('2026-11'); insert into r values ('x_pay_b', 'allowed'); exception when others then insert into r values ('x_pay_b', 'denied'); end $$;
set request.jwt.claim.sub = '99999999-9999-9999-9999-999999999999';
select approve_payroll('2026-11', '{"total":4296.67}');
reset role;
select pg_temp.expect((select v::jsonb from r where k = 'x_sup') = (select (select jsonb_object_agg(k, v) from jsonb_each(j -> 'expect' -> 'suppliers') e(k, v)) from fx),
  'ledger: supplier balances as the app computes them (names grouped alike, «1,200» read as 1200)');
select pg_temp.expect((select v::jsonb from r where k = 'x_p10') = (select j -> 'expect' -> 'payroll' -> '2026-10' from fx), 'ledger: a paid month''s payroll totals as the app''s');
select pg_temp.expect((select v::jsonb from r where k = 'x_p11') = (select j -> 'expect' -> 'payroll' -> '2026-11' from fx), 'ledger: an unpaid month''s payroll totals (advances due, absence, carried) as the app''s');
select pg_temp.expect((select v::jsonb from r where k = 'x_vat') = (select j -> 'expect' -> 'vat' from fx), 'ledger: a quarter''s VAT, sales and purchases, as the app''s');
select pg_temp.expect((select jsonb_build_object('recvP', v::jsonb -> 'recvP', 'spentP', v::jsonb -> 'spentP',
    'sites', (select jsonb_object_agg(x ->> 'id', x - 'id') from jsonb_array_elements(v::jsonb -> 'sites') x)) from r where k = 'x_srep')
  = (select j -> 'expect' -> 'srep' from fx), 'sites report: received and spent per site in the period and up to its end, as the app''s');
select pg_temp.expect((select v from r where k = 'x_sup_b') = 'denied' and (select v from r where k = 'x_pay_b') = 'denied', 'ledger: a buyer gets none of these');
select pg_temp.expect((select (data ->> 'srvTotal')::numeric from pay_approvals where id = '2026-11') = 4296.67, 'payroll: the approval keeps the server''s own total beside the app''s');

-- review of 11 Dec: the first sign-in of an old-list account is counted atomically; who holds the special rights
insert into legacy_pins (id, name, role, h, fails) values ('lp1', 'قديم', 'buyer', 'x', 0) on conflict (id) do update set fails = 0;
do $$ declare tries int := 0; j jsonb; begin
  for i in 1..15 loop j := legacy_claim_begin('lp1'); if j ? 'n' then tries := tries + 1; end if; end loop;
  insert into r values ('lc_tries', tries::text), ('lc_locked', (legacy_claim_begin('lp1') ? 'locked')::text);
end $$;
select pg_temp.expect((select v from r where k = 'lc_tries') = '10' and (select v from r where k = 'lc_locked') = 'true', 'first sign-in: attempts sent together still get only 10 tries');
set role authenticated; set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
insert into r values ('rs_ok', roles_status()::text);
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
do $$ begin perform roles_status(); insert into r values ('rs_b', 'allowed'); exception when others then insert into r values ('rs_b', 'denied'); end $$;
reset role;
insert into gm_account values ('nobody') on conflict do nothing;
set role authenticated; set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
insert into r values ('rs_gone', roles_status()::text);
reset role;
delete from gm_account where profile_id = 'nobody';
select pg_temp.expect((select v::jsonb -> 'editors' from r where k = 'rs_ok') ? 'هشام' and (select v::jsonb -> 'gm' from r where k = 'rs_ok') ? 'GM'
  and (select (v::jsonb ->> 'gmGone')::int from r where k = 'rs_ok') = 0, 'rights: who edits invoices and who approves the payroll, by account');
select pg_temp.expect((select (v::jsonb ->> 'gmGone')::int from r where k = 'rs_gone') = 1, 'rights: a right left with a deleted account is seen');
select pg_temp.expect((select v from r where k = 'rs_b') = 'denied', 'rights: a buyer cannot see who holds them');

-- client approval of an extra from a link
reset role; reset request.jwt.claim.sub;
insert into sites (id, data) values ('vo1', '{"name":"فيلا","client":"ACME LLC"}') on conflict (id) do update set data = excluded.data;
insert into site_fin (id, data) values ('vo1', '{"scopes":[{"id":"w1","name":"Windows"}],"extras":[{"id":"x1","desc":"باب إضافي","gross":"2,100","status":"wait","scope":"w1"},{"id":"x2","desc":"other","gross":50,"status":"wait"}]}')
  on conflict (id) do update set data = excluded.data;
set role authenticated; set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
do $$ begin perform vo_create('vo1', 'x1'); insert into r values ('vo_b', 'allowed'); exception when others then insert into r values ('vo_b', 'denied'); end $$;
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
insert into r select 'vo_tok', vo_create('vo1', 'x1');
insert into r select 'vo_tok2', vo_create('vo1', 'x1');
reset request.jwt.claim.sub; set role anon;
do $$ begin perform 1 from vo_links; insert into r values ('vo_anon_tbl', 'allowed'); exception when others then insert into r values ('vo_anon_tbl', 'denied'); end $$;
do $$ begin perform vo_create('vo1', 'x1'); insert into r values ('vo_anon_new', 'allowed'); exception when others then insert into r values ('vo_anon_new', 'denied'); end $$;
insert into r select 'vo_get', vo_get((select v from r where k = 'vo_tok'))::text;
insert into r select 'vo_bad', coalesce(vo_get(repeat('a', 64))::text, 'null');
do $$ begin perform vo_answer((select v from r where k = 'vo_tok'), true, ' '); insert into r values ('vo_noname', 'allowed'); exception when others then insert into r values ('vo_noname', 'denied'); end $$;
insert into r select 'vo_ans', vo_answer((select v from r where k = 'vo_tok'), true, 'Ali Hassan')::text;
insert into r select 'vo_again', vo_answer((select v from r where k = 'vo_tok'), false, 'Someone Else')::text;
reset role;
select pg_temp.expect((select v from r where k = 'vo_b') = 'denied', 'extras link: only admins make one');
select pg_temp.expect((select v from r where k = 'vo_tok') = (select v from r where k = 'vo_tok2') and length((select v from r where k = 'vo_tok')) = 64, 'extras link: a long token, reused while unanswered');
select pg_temp.expect((select v from r where k = 'vo_anon_tbl') = 'denied' and (select v from r where k = 'vo_anon_new') = 'denied', 'extras link: the public cannot list links or make one');
select pg_temp.expect((select v::jsonb ->> 'desc' from r where k = 'vo_get') = 'باب إضافي' and (select (v::jsonb ->> 'gross')::numeric from r where k = 'vo_get') = 2100
  and (select v::jsonb ->> 'work' from r where k = 'vo_get') = 'Windows' and (select v::jsonb ->> 'client' from r where k = 'vo_get') = 'ACME LLC', 'extras link: the page gets the extra, its work and the client');
select pg_temp.expect((select v from r where k = 'vo_bad') = 'null', 'extras link: a wrong token gets nothing');
select pg_temp.expect((select v from r where k = 'vo_noname') = 'denied', 'extras link: a name is required');
select pg_temp.expect((select data -> 'extras' -> 0 ->> 'status' from site_fin where id = 'vo1') = 'ok' and (select data -> 'extras' -> 0 ->> 'clientBy' from site_fin where id = 'vo1') = 'Ali Hassan'
  and (select data -> 'extras' -> 1 ->> 'status' from site_fin where id = 'vo1') = 'wait', 'extras link: approval makes that extra approved, with the name; the other is untouched');
select pg_temp.expect((select v::jsonb ->> 'answer' from r where k = 'vo_again') = 'ok' and (select answered_by from vo_links where token = (select v from r where k = 'vo_tok')) = 'Ali Hassan'
  and (select amount from vo_links where token = (select v from r where k = 'vo_tok')) = 2100, 'extras link: answered once only, with the amount shown');

-- the consultant's review of a submittal from a link
reset role; reset request.jwt.claim.sub;
grant all on r to service_role;
update sites set data = data || '{"consultant":"Golden Square","subs":[{"id":"u1","code":"SD-01","title":"Windows","rev":1,"status":"sub","fileId":"f1","hist":[{"rev":0,"status":"rej","note":"fix","fileId":"f0"}]},{"id":"u2","code":"SD-02","rev":0}]}'::jsonb where id = 'vo1';
set role authenticated; set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
do $$ begin perform sub_create('vo1', 'u1'); insert into r values ('sub_b', 'allowed'); exception when others then insert into r values ('sub_b', 'denied'); end $$;
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
insert into r select 'sub_tok', sub_create('vo1', 'u1');
do $$ begin perform sub_get((select v from r where k = 'sub_tok')); insert into r values ('sub_get_user', 'allowed'); exception when others then insert into r values ('sub_get_user', 'denied'); end $$;
reset request.jwt.claim.sub; set role anon;
do $$ begin perform sub_get((select v from r where k = 'sub_tok')); insert into r values ('sub_get_anon', 'allowed'); exception when others then insert into r values ('sub_get_anon', 'denied'); end $$;
do $$ begin perform sub_answer((select v from r where k = 'sub_tok'), 'A', '', 'X Y', ''); insert into r values ('sub_ans_anon', 'allowed'); exception when others then insert into r values ('sub_ans_anon', 'denied'); end $$;
set role service_role;
insert into r select 'sub_get', sub_get((select v from r where k = 'sub_tok'))::text;
do $$ begin perform sub_answer((select v from r where k = 'sub_tok'), 'E', '', 'Omar', ''); insert into r values ('sub_badcode', 'allowed'); exception when others then insert into r values ('sub_badcode', 'denied'); end $$;
insert into r select 'sub_ans', sub_answer((select v from r where k = 'sub_tok'), 'B', 'use 80mm', 'Eng. Omar', 'subfile1')::text;
insert into r select 'sub_again', sub_answer((select v from r where k = 'sub_tok'), 'A', '', 'Other', '')::text;
reset role;
select pg_temp.expect((select v from r where k = 'sub_b') = 'denied', 'submittal link: a buyer cannot make one');
select pg_temp.expect((select v from r where k = 'sub_get_user') = 'denied' and (select v from r where k = 'sub_get_anon') = 'denied' and (select v from r where k = 'sub_ans_anon') = 'denied',
  'submittal link: read and answered only through the server function');
select pg_temp.expect((select v::jsonb ->> 'title' from r where k = 'sub_get') = 'Windows' and (select v::jsonb ->> 'rev' from r where k = 'sub_get') = '1'
  and (select v::jsonb ->> 'fileId' from r where k = 'sub_get') = 'f1' and (select v::jsonb -> 'hist' -> 0 ->> 'note' from r where k = 'sub_get') = 'fix', 'submittal link: the drawing, its revision and earlier comments');
select pg_temp.expect((select v from r where k = 'sub_badcode') = 'denied', 'submittal link: only codes A to D');
select pg_temp.expect((select x ->> 'status' from sites s, jsonb_array_elements(s.data -> 'subs') x where s.id = 'vo1' and x ->> 'id' = 'u1') = 'okc'
  and (select x ->> 'reviewer' from sites s, jsonb_array_elements(s.data -> 'subs') x where s.id = 'vo1' and x ->> 'id' = 'u1') = 'Eng. Omar'
  and (select x ->> 'replyFileId' from sites s, jsonb_array_elements(s.data -> 'subs') x where s.id = 'vo1' and x ->> 'id' = 'u1') = 'subfile1'
  and (select x ->> 'status' from sites s, jsonb_array_elements(s.data -> 'subs') x where s.id = 'vo1' and x ->> 'id' = 'u2') is null,
  'submittal link: B makes it «approved with comments», with the reviewer and his file; the other untouched');
select pg_temp.expect((select v::jsonb ->> 'answer' from r where k = 'sub_again') = 'B', 'submittal link: answered once only');

-- rights given person by person: employee documents and payroll
reset role; reset request.jwt.claim.sub;
grant all on r to service_role;
insert into emp_docs (id, data) values ('e1', '{"name":"Ali","docs":{"res":{"label":"الإقامة","exp":"2000-01-01","fileId":"pic1"},"pass":{"label":"الجواز","exp":"2099-01-01"}}}') on conflict (id) do update set data = excluded.data;
set role authenticated; set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
insert into r select 'pd_eng0', count(*)::text from emp_docs;
insert into r select 'pp_eng0', count(*)::text from payroll;
reset role; update profiles set data = data || '{"permDocs":true}'::jsonb where id = 'u3';
set role authenticated; set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
insert into r select 'pd_eng1', count(*)::text from emp_docs;
insert into r select 'pp_eng1', count(*)::text from payroll;
reset role; update profiles set data = data || '{"permPay":true}'::jsonb where id = 'u3';
set role authenticated; set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
insert into r select 'pp_eng2', count(*)::text from payroll;
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
insert into r select 'pd_hes', count(*)::text from emp_docs;
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
insert into r select 'pd_buy', count(*)::text from emp_docs;
reset request.jwt.claim.sub; set role service_role;
insert into r select 'dx', docs_expiring()::text;
insert into r select 'dids', string_agg(x, ',' order by x) from docs_alert_ids() x;
select docs_mark_notified(jsonb_build_array(jsonb_build_object('id', (select v::jsonb -> 0 ->> 'id' from r where k = 'dx'), 'doc', 'res', 'exp', (select v::jsonb -> 0 ->> 'exp' from r where k = 'dx'))));
select docs_mark_notified(jsonb_build_array(jsonb_build_object('id', (select v::jsonb -> 0 ->> 'id' from r where k = 'dx'), 'doc', 'res', 'exp', (select v::jsonb -> 0 ->> 'exp' from r where k = 'dx'))));
insert into r select 'dx2', docs_expiring()::text;
reset role;
set role authenticated; set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
do $$ begin perform 1 from docs_notified; insert into r values ('dn_auth', 'open'); exception when insufficient_privilege then insert into r values ('dn_auth', 'closed'); end $$;
reset role; reset request.jwt.claim.sub;
select pg_temp.expect((select v from r where k = 'pd_eng0') = '0' and (select v from r where k = 'pp_eng0') = '0', 'rights: an engineer without them sees no documents and no payroll');
select pg_temp.expect((select v from r where k = 'pd_eng1') = '1' and (select v from r where k = 'pp_eng1') = '0', 'rights: the documents right alone shows documents, not payroll');
select pg_temp.expect((select v from r where k = 'pp_eng2')::int = (select count(*) from payroll), 'rights: with the payroll right he sees the payroll');
select pg_temp.expect((select v from r where k = 'pd_hes') = '1' and (select v from r where k = 'pd_buy') = '0', 'rights: Hesham always; a buyer without the right never');
select pg_temp.expect(jsonb_array_length((select v::jsonb from r where k = 'dx')) = 1 and (select v::jsonb -> 0 ->> 'doc' from r where k = 'dx') = 'res', 'documents: only the one ending within 30 days (or ended) is reported');
select pg_temp.expect((select v::jsonb -> 0 ->> 'label' from r where k = 'dx') = 'الإقامة', 'documents: the notice names the document in Arabic (الإقامة, not res)');
select pg_temp.expect((select v from r where k = 'dids') like '%u1%' and (select v from r where k = 'dids') like '%u3%' and (select v from r where k = 'dids') not like '%u2%', 'documents: the notice goes to Hesham, GM and those with the right');

-- an advance's own list of instalments (whole dirhams, by monthly amount, edited by hand) is what the sheet deducts
do $$ begin
  assert public.adv_due('{"amount":1000,"salInstN":4,"salMonth":"2027-01","salAmts":[200,266,266,268]}'::jsonb, '2027-02') = 266, 'salAmts instalment';
  assert public.adv_due('{"amount":1000,"salInstN":4,"salMonth":"2027-01","salAmts":[200,266,266,268],"salSkip":["2027-02"]}'::jsonb, '2027-05') = 268, 'salAmts with a postponed month';
  assert public.adv_due('{"amount":100,"salInstN":3,"salMonth":"2027-01"}'::jsonb, '2027-03') = 33.34, 'older advances keep their equal parts';
end $$;

select pg_temp.expect((select v::jsonb -> 0 ->> 'seen' from r where k = 'dx') = 'false', 'documents: a document never notified is marked unseen (first notice due)');
select pg_temp.expect((select v::jsonb -> 0 ->> 'seen' from r where k = 'dx2') = 'true', 'documents: once notified it is seen (marking twice is harmless)');
select pg_temp.expect((select v from r where k = 'dn_auth') = 'closed', 'documents: the notice record is closed to the app (server only)');

-- ===================== the accountant's rules (accountant-setup.sql, Dec 2026) =====================
set request.jwt.claim.sub = '';
delete from custody; delete from docs where id like 'ac%'; delete from vat_locks;
insert into custody (id, data) values
  ('ac_old', '{"kind":"exp","amount":100,"date":"2026-10-15","supplier":"Old","ok":true}'),            -- inside the quarter to lock
  ('ac_old2', '{"kind":"exp","amount":40,"date":"2026-10-20","createdAt":1000,"ok":true}');           -- an old record without image: left alone
set role authenticated;
-- Hesham (editor) and a buyer: no future date for anyone
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
do $$ begin insert into custody (id, data) values ('ac_f1', jsonb_build_object('kind','exp','amount',5,'date', to_char((now() at time zone 'Asia/Dubai') + interval '2 days','YYYY-MM-DD'))); insert into r values ('ac_fut_h','allowed'); exception when others then insert into r values ('ac_fut_h','denied'); end $$;
do $$ begin insert into custody (id, data) values ('ac_f2', jsonb_build_object('kind','dep','amount',5,'date', to_char((now() at time zone 'Asia/Dubai') + interval '1 day','YYYY-MM-DD'))); insert into r values ('ac_fut_dep','allowed'); exception when others then insert into r values ('ac_fut_dep','denied'); end $$;
do $$ begin insert into custody (id, data) values ('ac_t', jsonb_build_object('kind','exp','amount',5,'date', public.acct_today(),'fileId','f1')); insert into r values ('ac_today','allowed'); exception when others then insert into r values ('ac_today','denied'); end $$;
-- a record without its document, saved: a reason or a signed voucher (salaries apart); older records are left alone
do $$ begin insert into custody (id, data) values ('ac_n1', jsonb_build_object('kind','exp','amount',50,'date',public.acct_today(),'createdAt',1798387300000,'ok',true)); insert into r values ('ac_nofile','allowed'); exception when others then insert into r values ('ac_nofile','denied'); end $$;
do $$ begin insert into custody (id, data) values ('ac_n2', jsonb_build_object('kind','exp','amount',50,'date',public.acct_today(),'createdAt',1798387300000,'ok',true,'noFileWhy','daily labour')); insert into r values ('ac_why','allowed'); exception when others then insert into r values ('ac_why','denied'); end $$;
do $$ begin insert into custody (id, data) values ('ac_n3', jsonb_build_object('kind','exp','amount',50,'date',public.acct_today(),'createdAt',1798387300000,'ok',true,'vch',jsonb_build_object('name','Ali','sig','data:image/png;base64,x'))); insert into r values ('ac_vch','allowed'); exception when others then insert into r values ('ac_vch','denied'); end $$;
do $$ begin insert into custody (id, data) values ('ac_n4', jsonb_build_object('kind','exp','amount',50,'date',public.acct_today(),'createdAt',1798387300000,'ok',true,'vch',jsonb_build_object('name','Ali'))); insert into r values ('ac_vch_nosig','allowed'); exception when others then insert into r values ('ac_vch_nosig','denied'); end $$;
do $$ begin insert into custody (id, data) values ('ac_n5', jsonb_build_object('kind','exp','amount',50,'cat','salary','date',public.acct_today(),'createdAt',1798387300000,'ok',true)); insert into r values ('ac_salary','allowed'); exception when others then insert into r values ('ac_salary','denied'); end $$;
do $$ begin update custody set data = data || '{"desc":"x"}' where id = 'ac_old2'; insert into r values ('ac_oldrec','allowed'); exception when others then insert into r values ('ac_oldrec','denied'); end $$;
-- where the money came from: deposits, the GM's direct payments, supplier payments by transfer
do $$ begin insert into custody (id, data) values ('ac_d1', jsonb_build_object('kind','dep','amount',500,'date',public.acct_today(),'createdAt',1798387300000,'ok',true,'fileId','f')); insert into r values ('ac_dep_nosrc','allowed'); exception when others then insert into r values ('ac_dep_nosrc','denied'); end $$;
do $$ begin insert into custody (id, data) values ('ac_d2', jsonb_build_object('kind','dep','amount',500,'date',public.acct_today(),'createdAt',1798387300000,'ok',true,'fileId','f','src','owner')); insert into r values ('ac_dep_src','allowed'); exception when others then insert into r values ('ac_dep_src','denied'); end $$;
do $$ begin insert into custody (id, data) values ('ac_g1', jsonb_build_object('kind','exp','pay','gm','amount',500,'date',public.acct_today(),'createdAt',1798387300000,'ok',true,'fileId','f')); insert into r values ('ac_gm_nosrc','allowed'); exception when others then insert into r values ('ac_gm_nosrc','denied'); end $$;
do $$ begin insert into custody (id, data) values ('ac_s1', jsonb_build_object('kind','spay','method','transfer','amount',500,'date',public.acct_today(),'createdAt',1798387300000,'ok',true,'src','loan')); insert into r values ('ac_spay_src','allowed'); exception when others then insert into r values ('ac_spay_src','denied'); end $$;
-- locking a quarter: Hesham and GM only, once it has ended; then nothing dated inside it changes
set request.jwt.claim.sub = '44444444-4444-4444-4444-444444444444';
do $$ begin perform lock_vat_quarter('2026-Q4x', '2026-10-01', '2026-10-31'); insert into r values ('ac_lock_salem','allowed'); exception when others then insert into r values ('ac_lock_salem','denied'); end $$;
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
do $$ begin perform lock_vat_quarter('2099-Q1', '2099-01-01', '2099-03-31'); insert into r values ('ac_lock_open','allowed'); exception when others then insert into r values ('ac_lock_open','denied'); end $$;
select lock_vat_quarter('2026-Q4x', '2026-10-01', '2026-10-31');
insert into r select 'ac_list', vat_locks_list()::text;
do $$ begin insert into custody (id, data) values ('ac_l1', '{"kind":"exp","amount":10,"date":"2026-10-10","fileId":"f"}'); insert into r values ('ac_lk_ins','allowed'); exception when others then insert into r values ('ac_lk_ins','denied'); end $$;
do $$ begin update custody set data = data || '{"amount":99}' where id = 'ac_old'; insert into r values ('ac_lk_upd','allowed'); exception when others then insert into r values ('ac_lk_upd','denied'); end $$;
do $$ begin update custody set data = data || '{"date":"2026-11-15"}' where id = 'ac_old'; insert into r values ('ac_lk_move','allowed'); exception when others then insert into r values ('ac_lk_move','denied'); end $$;
do $$ begin update custody set data = data || '{"rev":{"by":"GM"}}' where id = 'ac_old'; insert into r values ('ac_lk_rev','allowed'); exception when others then insert into r values ('ac_lk_rev','denied'); end $$;
do $$ begin delete from custody where id = 'ac_old'; insert into r values ('ac_lk_del', case when found then 'allowed' else 'none' end); exception when others then insert into r values ('ac_lk_del','denied'); end $$;
do $$ begin insert into custody (id, data) values ('ac_late', jsonb_build_object('kind','exp','amount',10,'date',public.acct_today(),'origDate','2026-10-10','lateRev',true,'fileId','f')); insert into r values ('ac_lk_late','allowed'); exception when others then insert into r values ('ac_lk_late','denied'); end $$;
-- documents: no future date; nothing dated in the locked quarter
do $$ begin insert into docs (id, data) values ('ac_doc1', jsonb_build_object('kind','tax','status','new','invoiceDate',to_char((now() at time zone 'Asia/Dubai') + interval '3 days','YYYY-MM-DD'))); insert into r values ('ac_doc_fut','allowed'); exception when others then insert into r values ('ac_doc_fut','denied'); end $$;
do $$ begin insert into docs (id, data) values ('ac_doc2', '{"kind":"cn","status":"issued","no":"CN/2026/009","invoiceDate":"2026-10-12"}'); insert into r values ('ac_doc_lk','allowed'); exception when others then insert into r values ('ac_doc_lk','denied'); end $$;
-- reopening: a written reason, kept with who reopened
do $$ begin perform reopen_vat_quarter('2026-Q4x', ''); insert into r values ('ac_reopen_noreason','allowed'); exception when others then insert into r values ('ac_reopen_noreason','denied'); end $$;
select reopen_vat_quarter('2026-Q4x', 'late supplier invoice');
do $$ begin update custody set data = data || '{"amount":99}' where id = 'ac_old'; insert into r values ('ac_after_reopen','allowed'); exception when others then insert into r values ('ac_after_reopen','denied'); end $$;
reset role; reset request.jwt.claim.sub;
select pg_temp.expect((select v from r where k = 'ac_fut_h') = 'denied' and (select v from r where k = 'ac_fut_dep') = 'denied' and (select v from r where k = 'ac_today') = 'allowed', 'accountant: no date in the future, even for Hesham; today is fine');
select pg_temp.expect((select v from r where k = 'ac_nofile') = 'denied' and (select v from r where k = 'ac_vch_nosig') = 'denied', 'accountant: a new record without its document needs a reason or a signed voucher');
select pg_temp.expect((select v from r where k = 'ac_why') = 'allowed' and (select v from r where k = 'ac_vch') = 'allowed' and (select v from r where k = 'ac_salary') = 'allowed' and (select v from r where k = 'ac_oldrec') = 'allowed', 'accountant: a reason, a signed voucher or a salary is enough; old records are left alone');
select pg_temp.expect((select v from r where k = 'ac_dep_nosrc') = 'denied' and (select v from r where k = 'ac_gm_nosrc') = 'denied' and (select v from r where k = 'ac_dep_src') = 'allowed' and (select v from r where k = 'ac_spay_src') = 'allowed', 'accountant: deposits and the GM''s direct payments say where the money came from');
select pg_temp.expect((select v from r where k = 'ac_lock_salem') = 'denied' and (select v from r where k = 'ac_lock_open') = 'denied', 'accountant: only Hesham or GM lock a quarter, and only once it has ended');
select pg_temp.expect((select v::jsonb -> 0 ->> 'by' from r where k = 'ac_list') = 'هشام', 'accountant: the lock keeps who locked it');
select pg_temp.expect((select v from r where k = 'ac_lk_ins') = 'denied' and (select v from r where k = 'ac_lk_upd') = 'denied' and (select v from r where k = 'ac_lk_move') = 'denied' and (select v from r where k = 'ac_lk_del') = 'denied', 'accountant: nothing dated in a locked quarter is added, changed, moved out or deleted');
select pg_temp.expect((select v from r where k = 'ac_lk_rev') = 'allowed' and (select v from r where k = 'ac_lk_late') = 'allowed', 'accountant: a review mark still allowed; a late invoice goes in the open period with its first date');
select pg_temp.expect((select v from r where k = 'ac_doc_fut') = 'denied' and (select v from r where k = 'ac_doc_lk') = 'denied', 'accountant: documents: no future date, none in a locked quarter');
select pg_temp.expect((select v from r where k = 'ac_reopen_noreason') = 'denied' and (select v from r where k = 'ac_after_reopen') = 'allowed', 'accountant: reopening needs a reason; then the quarter takes changes again');
select pg_temp.expect((select count(*) from vat_lock_log where quarter = '2026-Q4x' and action = 'reopen' and by_name = 'هشام' and reason = 'late supplier invoice') = 1, 'accountant: the reopening is logged with who and why');
-- tax-incomplete and not-an-expense as the server reads them
select pg_temp.expect(vat_incomplete('{"amount":600,"vat":28.57,"invNo":"1","supTrn":"100000000000003","buyer":"Aseel"}', 500) = false, 'accountant: a complete tax invoice');
select pg_temp.expect(vat_incomplete('{"amount":600,"vat":28.57,"supTrn":"100000000000003","buyer":"Aseel"}', 500) and vat_incomplete('{"amount":600,"invNo":"1","supTrn":"100000000000003","buyer":"Aseel"}', 500)
  and vat_incomplete('{"amount":600,"vat":28.57,"invNo":"1","supTrn":"1000","buyer":"Aseel"}', 500) and vat_incomplete('{"amount":600,"vat":28.57,"invNo":"1","supTrn":"100000000000003"}', 500), 'accountant: missing number, VAT, TRN or buyer makes it incomplete');
select pg_temp.expect(vat_incomplete('{"amount":600,"vat":28.57,"net":500,"invNo":"1","supTrn":"100000000000003","buyer":"Aseel"}', 500) and not vat_incomplete('{"amount":600,"vat":28.57,"net":571.43,"invNo":"1","supTrn":"100000000000003","buyer":"Aseel"}', 500), 'accountant: net + VAT must equal the total');
select pg_temp.expect(not vat_incomplete('{"amount":300}', 500), 'accountant: under the threshold it is not checked');
select pg_temp.expect(not vat_incomplete('{"amount":600,"vat":28.57,"invNo":"1","supTrn":"100000000000003","vatCo":"yes"}', 500), 'accountant: «in the company''s name: yes» stands for the buyer');
