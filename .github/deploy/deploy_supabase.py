#!/usr/bin/env python3
"""Deploys the database setup files and the Edge Functions to Supabase, after the tests passed (Dec 2026).

Replaces pasting SQL and code by hand in the Supabase dashboard. Needs one GitHub secret, SUPABASE_ACCESS_TOKEN
(Supabase → Account → Access Tokens). Without it the step says so and does nothing.

• SQL: the setup files run in a fixed order through the Management API. A record per file (its SHA-256) is kept in
  public._deploy_applied, so a file runs again only when it changed; when one runs, every file after it runs too,
  because later files build on earlier ones (payroll-setup.sql redefines make_backup from docs-setup.sql, for example).
  Every file is written to be safe to run again.
• Functions: each one whose source changed is deployed with the Supabase CLI, without JWT verification
  (each function checks the caller itself; push is also called by the database's scheduler with a key).
"""
import hashlib, json, os, shutil, subprocess, sys, tempfile, urllib.request, urllib.error

REF = os.environ.get("SUPABASE_PROJECT_REF", "stbwyyhttjzfhdwsnrws")
TOKEN = os.environ.get("SUPABASE_ACCESS_TOKEN", "").strip()
ROOT = os.path.join(os.path.dirname(__file__), "..", "..")
SB = os.path.join(ROOT, "source", "supabase")
SQL_ORDER = ["security-setup", "backup-setup", "reminders-setup", "docs-setup", "custody-guard",
             "audit-setup", "payroll-setup", "limits-setup", "stability-setup", "ledger-setup", "security2-setup", "vo-setup", "perms-setup", "accountant-setup"]
FUNCTIONS = ["accounts", "read-doc", "push", "sub-link"]
DRY = "--dry-run" in sys.argv


def query(sql):
    req = urllib.request.Request(f"https://api.supabase.com/v1/projects/{REF}/database/query",
                                 data=json.dumps({"query": sql}).encode(), method="POST",
                                 headers={"Authorization": f"Bearer {TOKEN}", "Content-Type": "application/json",
                                          "User-Agent": "aseel-deploy"})
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            body = r.read().decode() or "[]"
            return json.loads(body)
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"HTTP {e.code}: {e.read().decode()[:800]}") from None


def sha(path):
    return hashlib.sha256(open(path, "rb").read()).hexdigest()


def main():
    if not TOKEN:
        # a failure, not a notice: a green tick here would say the database was updated when it was not (Dec 2026 review)
        print("::error::SUPABASE_ACCESS_TOKEN is not set: the database and functions were NOT deployed.")
        return 1
    query("""create table if not exists public._deploy_applied (id text primary key, sha text not null, at timestamptz not null default now());
             alter table public._deploy_applied enable row level security;
             revoke all on public._deploy_applied from anon, authenticated;""")
    done = {r["id"]: r["sha"] for r in query("select id, sha from public._deploy_applied")}

    # ---- SQL, in order; from the first changed file on, everything runs ----
    rerun = False
    for name in SQL_ORDER:
        path = os.path.join(SB, name + ".sql")
        h = sha(path)
        if not rerun and done.get("sql:" + name) == h:
            print(f"= {name}.sql unchanged")
            continue
        rerun = True
        print(f"→ running {name}.sql")
        if not DRY:
            try:
                query(open(path, encoding="utf-8").read())   # results are not printed: the run logs of a public repository are public
            except RuntimeError as e:
                print(f"::error::{name}.sql failed: {e}")
                return 1
            query(f"insert into public._deploy_applied (id, sha) values ('sql:{name}', '{h}') "
                  f"on conflict (id) do update set sha = excluded.sha, at = now()")

    # ---- Edge Functions whose source changed ----
    for fn in FUNCTIONS:
        path = os.path.join(SB, fn + ".ts")
        h = sha(path)
        if done.get("fn:" + fn) == h:
            print(f"= function {fn} unchanged")
            continue
        print(f"→ deploying function {fn}")
        if DRY:
            continue
        work = tempfile.mkdtemp()
        os.makedirs(os.path.join(work, "supabase", "functions", fn))
        shutil.copy(path, os.path.join(work, "supabase", "functions", fn, "index.ts"))
        # the CLI from npm (no GitHub API call, so no rate limit), fetched only when a function has to be deployed
        r = subprocess.run(["npx", "--yes", "supabase@2", "functions", "deploy", fn, "--project-ref", REF, "--no-verify-jwt", "--use-api", "--yes",
                            "--workdir", work], env={**os.environ, "SUPABASE_ACCESS_TOKEN": TOKEN},
                           capture_output=True, text=True)
        print(r.stdout[-2000:], r.stderr[-2000:])
        if r.returncode != 0:
            print(f"::error::deploying {fn} failed")
            return 1
        query(f"insert into public._deploy_applied (id, sha) values ('fn:{fn}', '{h}') "
              f"on conflict (id) do update set sha = excluded.sha, at = now()")

    print("Supabase is up to date.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
