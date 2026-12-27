#!/usr/bin/env bash
# Runs the Supabase setup scripts on a throwaway Postgres database and checks the rules.
# Needs a Postgres 15+ server; connection from the usual PG* variables (PGHOST, PGPORT, PGUSER, PGPASSWORD).
set -euo pipefail
cd "$(dirname "$0")"
SB=../../source/supabase
DB="aseel_test_$$"
psql -q -d postgres -c "create database $DB" >/dev/null
trap 'psql -q -d postgres -c "drop database if exists $DB" >/dev/null' EXIT
run() { PGOPTIONS='-c client_min_messages=warning' psql -q -v ON_ERROR_STOP=1 -d "$DB" "$@" >/dev/null; }
run -f supabase-stub.sql
run -f "$SB/security-setup.sql"
run -f "$SB/security-setup.sql"   # must be safe to run twice
grep -v 'pg_cron\|cron\.schedule' "$SB/backup-setup.sql" > "/tmp/backup-nocron-$$.sql"   # pg_cron is not in plain Postgres
run -f "/tmp/backup-nocron-$$.sql"; rm -f "/tmp/backup-nocron-$$.sql"
grep -v 'pg_net\|pg_cron\|cron\.\|net\.http_post\|^  \|^\$job\$' "$SB/reminders-setup.sql" > "/tmp/rem-$$.sql"; run -f "/tmp/rem-$$.sql"; rm -f "/tmp/rem-$$.sql"
update_settings() { psql -q -d "$DB" -c "update settings set data = data || '{\"invSeq\":437}' where id = 'company'" >/dev/null; }; update_settings
run -f "$SB/docs-setup.sql"
run -f "$SB/docs-setup.sql"   # must be safe to run twice
run -f "$SB/custody-guard.sql"
run -f "$SB/custody-guard.sql"   # must be safe to run twice
run -f "$SB/audit-setup.sql"
run -f "$SB/audit-setup.sql"   # must be safe to run twice
psql -q -d "$DB" -c "update settings set data = data || '{\"staff\":[{\"id\":\"e1\",\"name\":\"A\",\"salary\":1000}],\"payDraft\":{\"2026-11\":{\"e1\":{\"other\":-50}}},\"payCarry\":{\"emp\":\"e1\",\"amount\":4000},\"payAppr\":{\"2026-10\":{\"by\":\"GM\",\"paper\":true}}}' where id = 'company'" >/dev/null
run -f "$SB/payroll-setup.sql"
run -f "$SB/payroll-setup.sql"   # must be safe to run twice
run -f "$SB/limits-setup.sql"
run -f "$SB/limits-setup.sql"   # must be safe to run twice
run -f "$SB/stability-setup.sql"
run -f "$SB/stability-setup.sql"   # must be safe to run twice
run -f "$SB/ledger-setup.sql"
run -f "$SB/ledger-setup.sql"   # must be safe to run twice
run -f "$SB/security2-setup.sql"
run -f "$SB/security2-setup.sql"   # must be safe to run twice
run -f "$SB/vo-setup.sql"
run -f "$SB/vo-setup.sql"   # must be safe to run twice
run -f "$SB/perms-setup.sql"
run -f "$SB/perms-setup.sql"   # must be safe to run twice
run -f "$SB/accountant-setup.sql"
run -f "$SB/accountant-setup.sql"   # must be safe to run twice
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f checks.sql 2>&1 | sed -n -e 's/^.*NOTICE:  //p' -e 's/^.*ERROR:  /❌ /p'; [ "${PIPESTATUS[0]}" -eq 0 ] || exit 1
# instalments: the server's adv_due must give what the app's advSched gives, case by case (tests/fixtures/advance-schedule.json)
python3 -c '
import json,sys
c=json.load(open("../fixtures/advance-schedule.json"))
print("do $chk$ declare c jsonb; bad int := 0; begin")
print("for c in select * from jsonb_array_elements($fx$"+json.dumps(c)+"$fx$::jsonb) loop")
print("if public.adv_due(c->\x27x\x27, c->>\x27m\x27) is distinct from (c->>\x27due\x27)::numeric then bad := bad + 1; if bad <= 5 then raise notice \x27mismatch: % gives % (app %)\x27, c->\x27x\x27, public.adv_due(c->\x27x\x27, c->>\x27m\x27), c->>\x27due\x27; end if; end if;")
print("end loop; if bad > 0 then raise exception \x27instalments: % cases differ from the app\x27, bad; end if;")
print("raise notice \x27ok: instalments: the server matches the app on % cases\x27, jsonb_array_length($fx$"+json.dumps(c)+"$fx$::jsonb); end $chk$;")
' > "/tmp/advfx-$$.sql"
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f "/tmp/advfx-$$.sql" 2>&1 | sed -n -e 's/^.*NOTICE:  //p' -e 's/^.*ERROR:  /❌ /p'; st=${PIPESTATUS[0]}; rm -f "/tmp/advfx-$$.sql"; [ "$st" -eq 0 ] || exit 1
echo "SQL checks passed"
