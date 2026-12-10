#!/usr/bin/env bash
# Restore test (Dec 2026): the backup just made is opened with its password and loaded into an empty database built from
# the setup files, then the server's own calculations run on it. Proves the backup can really be restored, not just that
# a file exists. Prints only counts (the run logs of a public repository are public).
# Usage: restore_check.sh <file.aseelbk>   (BACKUP_PASSWORD and the usual PG* variables in the environment)
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"; SB="$ROOT/source/supabase"; DB="restore_check"
WORK="$(mktemp -d)"; trap 'rm -rf "$WORK"' EXIT
python3 - "$1" "$WORK/snap.json" <<'PY'
import gzip, os, sys
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC
blob = open(sys.argv[1], "rb").read()
assert blob[:8] == b"ASEELBK1", "not an Aseel backup"
salt, iv, ct = blob[8:24], blob[24:36], blob[36:]
key = PBKDF2HMAC(algorithm=hashes.SHA256(), length=32, salt=salt, iterations=310_000).derive(os.environ["BACKUP_PASSWORD"].encode())
open(sys.argv[2], "wb").write(gzip.decompress(AESGCM(key).decrypt(iv, ct, None)))
PY
psql -q -d postgres -c "drop database if exists $DB" -c "create database $DB" >/dev/null
run() { PGOPTIONS='-c client_min_messages=warning' psql -q -v ON_ERROR_STOP=1 -d "$DB" "$@" >/dev/null; }
run -f "$ROOT/tests/sql/supabase-stub.sql"
for f in security-setup backup-setup reminders-setup docs-setup custody-guard audit-setup payroll-setup limits-setup stability-setup ledger-setup security2-setup; do
  # pg_cron and pg_net are not in plain Postgres: their lines are left out, as in tests/sql/run.sh
  case $f in
    backup-setup) grep -v 'pg_cron\|cron\.schedule' "$SB/$f.sql" > "$WORK/$f.sql"; run -f "$WORK/$f.sql" ;;
    reminders-setup) grep -v 'pg_net\|pg_cron\|cron\.\|net\.http_post\|^  \|^\$job\$' "$SB/$f.sql" > "$WORK/$f.sql"; run -f "$WORK/$f.sql" ;;
    *) run -f "$SB/$f.sql" ;;
  esac
done
cp "$WORK/snap.json" /tmp/restore-snap.json; chmod 644 /tmp/restore-snap.json
PGOPTIONS='-c client_min_messages=notice' psql -q -v ON_ERROR_STOP=1 -d "$DB" 2>&1 <<'SQL' | sed -n -e 's/^.*NOTICE:  \(restore.*\)/\1/p' -e 's/^.*ERROR:  /ERROR: /p'
\set snap `cat /tmp/restore-snap.json`
create temp table snap as select :'snap'::jsonb as j;
-- the sample rows of the test stand-in go; the backup comes in as the server would write it (no signed-in user)
delete from custody; delete from sites; delete from site_fin; delete from marks; delete from docs; delete from payroll; delete from pay_approvals;
insert into sites (id, data) select k, v - array['total','payments','purchases','labor','otherCosts','quotes','quoteNo','schedule'] from snap, jsonb_each(j -> 'sites') e(k, v);
insert into site_fin (id, data) select k, jsonb_strip_nulls(jsonb_build_object('total', v -> 'total', 'payments', v -> 'payments', 'purchases', v -> 'purchases',
  'labor', v -> 'labor', 'otherCosts', v -> 'otherCosts', 'quotes', v -> 'quotes', 'quoteNo', v -> 'quoteNo', 'schedule', v -> 'schedule')) from snap, jsonb_each(j -> 'sites') e(k, v);
insert into marks (id, data) select k, v from snap, jsonb_each(coalesce(j -> 'marks', '{}')) e(k, v);
insert into custody (id, data) select k, v || '{"v0":"force"}' from snap, jsonb_each(j -> 'custody') e(k, v);
insert into docs (id, data) select k, v || '{"v0":"force"}' from snap, jsonb_each(coalesce(j -> 'docs', '{}')) e(k, v);
insert into payroll (id, data) select k, v from snap, jsonb_each(coalesce(j -> 'payroll', '{}')) e(k, v);
insert into pay_approvals (id, data) select k, v from snap, jsonb_each(coalesce(j -> 'pay_approvals', '{}')) e(k, v);
update settings set data = (select j -> 'settings' from snap) where id = 'company';
do $$
declare s jsonb := (select j from snap); bad text := '';
begin
  if (select count(*) from sites) <> (select count(*) from jsonb_object_keys(s -> 'sites')) then bad := bad || ' sites'; end if;
  if (select count(*) from custody) <> (select count(*) from jsonb_object_keys(s -> 'custody')) then bad := bad || ' custody'; end if;
  if (select count(*) from docs) <> (select count(*) from jsonb_object_keys(coalesce(s -> 'docs', '{}'))) then bad := bad || ' docs'; end if;
  if (select count(*) from payroll) <> (select count(*) from jsonb_object_keys(coalesce(s -> 'payroll', '{}'))) then bad := bad || ' payroll'; end if;
  if bad <> '' then raise exception 'restore check: rows missing after restore:%', bad; end if;
  raise notice 'restored: % sites, % custody entries, % documents, % payroll rows',
    (select count(*) from sites), (select count(*) from custody), (select count(*) from docs), (select count(*) from payroll);
end $$;
-- the server's calculations run on the restored data (as a full-access account)
insert into profiles (id, auth_id, name, role) values ('restore-check', '00000000-0000-0000-0000-00000000c0de', 'restore check', 'admin') on conflict do nothing;
insert into cu_editors values ('restore-check') on conflict do nothing;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000c0de';
do $$ begin
  perform custody_balances(); perform supplier_balances();
  perform payroll_month(to_char(now() - interval '1 month', 'YYYY-MM'));
  perform vat_quarter(to_char(date_trunc('quarter', now()), 'YYYY-MM-DD'), to_char(date_trunc('quarter', now()) + interval '3 months' - interval '1 day', 'YYYY-MM-DD'));
  raise notice 'restore check passed: balances, suppliers, payroll and VAT computed on the restored data';
end $$;
SQL
rm -f /tmp/restore-snap.json
