#!/usr/bin/env python3
"""Nightly backup kept OUTSIDE Supabase (Dec 2026): a full snapshot of the data, compressed and encrypted, saved as a
GitHub Actions artifact for 90 days. The repository is public, so the file is encrypted (AES-256-GCM, key from the
BACKUP_PASSWORD secret by PBKDF2-SHA256, 310,000 rounds); without the password it is unreadable.

File format (.aseelbk): b"ASEELBK1" | salt (16) | iv (12) | AES-GCM ciphertext of the gzipped JSON, tag at the end.
The app opens it: Settings → النسخ الاحتياطي → استعادة من ملف (asks for the password).
Needs SUPABASE_ACCESS_TOKEN and BACKUP_PASSWORD."""
import gzip, json, os, sys, datetime, urllib.request, urllib.error
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC
from cryptography.hazmat.primitives import hashes

REF = os.environ.get("SUPABASE_PROJECT_REF", "stbwyyhttjzfhdwsnrws")
TOKEN = os.environ.get("SUPABASE_ACCESS_TOKEN", "").strip()
PASSWORD = os.environ.get("BACKUP_PASSWORD", "")
OUT = sys.argv[1] if len(sys.argv) > 1 else "backup-out"

SNAPSHOT = """select jsonb_build_object(
  'app', 'aseel', 'version', 1, 'at', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'by', 'نسخة خارجية',
  'sites',   coalesce((select jsonb_object_agg(s.id, coalesce(s.data,'{}'::jsonb) || coalesce(f.data,'{}'::jsonb))
                       from public.sites s left join public.site_fin f on f.id = s.id), '{}'::jsonb),
  'marks',   coalesce((select jsonb_object_agg(id, data) from public.marks), '{}'::jsonb),
  'custody', coalesce((select jsonb_object_agg(id, data) from public.custody), '{}'::jsonb),
  'docs',    coalesce((select jsonb_object_agg(id, data) from public.docs), '{}'::jsonb),
  'payroll', coalesce((select jsonb_object_agg(id, data) from public.payroll), '{}'::jsonb),
  'pay_approvals', coalesce((select jsonb_object_agg(id, data) from public.pay_approvals), '{}'::jsonb),
  'doc_counters', coalesce((select jsonb_object_agg(counter, last) from public.doc_counters), '{}'::jsonb),
  'profiles', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'role', role)) from public.profiles), '[]'::jsonb),
  'settings',coalesce((select data from public.settings where id = 'company'), '{}'::jsonb)) as snapshot"""


def query(sql):
    req = urllib.request.Request(f"https://api.supabase.com/v1/projects/{REF}/database/query",
                                 data=json.dumps({"query": sql}).encode(), method="POST",
                                 headers={"Authorization": f"Bearer {TOKEN}", "Content-Type": "application/json",
                                          "User-Agent": "aseel-backup"})
    try:
        with urllib.request.urlopen(req, timeout=300) as r:
            return json.loads(r.read().decode())
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"HTTP {e.code}: {e.read().decode()[:800]}") from None


def encrypt(raw: bytes, password: str) -> bytes:
    salt, iv = os.urandom(16), os.urandom(12)
    key = PBKDF2HMAC(algorithm=hashes.SHA256(), length=32, salt=salt, iterations=310_000).derive(password.encode())
    return b"ASEELBK1" + salt + iv + AESGCM(key).encrypt(iv, raw, None)


def main():
    if not TOKEN or len(PASSWORD) < 12:
        print("::error::Needs the SUPABASE_ACCESS_TOKEN secret and a BACKUP_PASSWORD secret of at least 12 characters.")
        return 1
    snap = query(SNAPSHOT)[0]["snapshot"]
    if isinstance(snap, str):
        snap = json.loads(snap)
    counts = {k: len(snap.get(k) or {}) for k in ("sites", "custody", "docs", "payroll")}
    # refused only when the snapshot holds nothing at all (Dec 2026 review: empty sites and custody alone, with documents
    # or payroll present, is still a backup worth keeping)
    if not any(counts.values()) and not (snap.get("settings") or {}):
        print("::error::The snapshot is empty; nothing saved.")
        return 1
    raw = gzip.compress(json.dumps(snap, ensure_ascii=False).encode("utf-8"), 9)
    os.makedirs(OUT, exist_ok=True)
    name = f"aseel-backup-{datetime.date.today().isoformat()}.aseelbk"
    with open(os.path.join(OUT, name), "wb") as f:
        f.write(encrypt(raw, PASSWORD))
    print(f"Saved {name}: {counts}, {len(raw)} bytes compressed.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
