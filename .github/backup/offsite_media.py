#!/usr/bin/env python3
"""Weekly offsite copy of the pictures and files (Dec 2026).

The nightly backup (offsite_backup.py) holds the data but not the pictures: invoices, receipts, site photos stay in
Supabase Storage. This copies every file of the «media» bucket into one tar archive, encrypted like the data backup
(AES-256-GCM, key from BACKUP_PASSWORD with PBKDF2-SHA256), kept as a GitHub artifact for 90 days. The repository is
public, so nothing readable leaves Supabase: only the encrypted file. To open it: restore_media.py <file> <password>.

Reading files needs the project's service key. It is taken at run time from the Management API with the same
SUPABASE_ACCESS_TOKEN (it needs read access to the project's API keys), or from a SUPABASE_SERVICE_KEY secret if set.
"""
import datetime, io, json, os, sys, tarfile, time, urllib.parse, urllib.request, urllib.error

sys.path.insert(0, os.path.dirname(__file__))
from offsite_backup import REF, TOKEN, PASSWORD, query, encrypt  # noqa: E402

OUT = sys.argv[1] if len(sys.argv) > 1 else "media-out"
URL = f"https://{REF}.supabase.co"
MAGIC = b"ASEELMD1"   # not «ASEELBK1»: the app opens data backups only


def service_key():
    k = os.environ.get("SUPABASE_SERVICE_KEY", "").strip()
    if k:
        return k
    req = urllib.request.Request(f"https://api.supabase.com/v1/projects/{REF}/api-keys?reveal=true",
                                 headers={"Authorization": f"Bearer {TOKEN}", "User-Agent": "aseel-backup"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            keys = json.loads(r.read().decode())
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"cannot read the project's API keys (HTTP {e.code}); give the access token read access "
                           f"to API keys, or add a SUPABASE_SERVICE_KEY secret") from None
    for k in keys:
        if k.get("name") == "service_role" and k.get("api_key"):
            return k["api_key"]
    for k in keys:
        if k.get("type") == "secret" and k.get("api_key"):
            return k["api_key"]
    raise RuntimeError("no service key found among the project's API keys")


def download(key, name):
    url = f"{URL}/storage/v1/object/media/{urllib.parse.quote(name)}"
    hdr = {"apikey": key, "User-Agent": "aseel-backup"}
    if not key.startswith("sb_"):
        hdr["Authorization"] = f"Bearer {key}"
    for attempt in range(4):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=hdr), timeout=120) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code in (400, 404):
                return None   # listed but gone meanwhile
            if attempt == 3:
                raise
        except urllib.error.URLError:
            if attempt == 3:
                raise
        time.sleep(2 * (attempt + 1))


def main():
    if not TOKEN or len(PASSWORD) < 12:
        print("::error::Needs the SUPABASE_ACCESS_TOKEN secret and a BACKUP_PASSWORD secret of at least 12 characters.")
        return 1
    rows = query("select name from storage.objects where bucket_id = 'media' order by name")
    names = [r["name"] for r in rows]
    if not names:
        print("::error::No files listed in the media bucket; nothing saved.")
        return 1
    try:
        key = service_key()
    except RuntimeError as e:
        print(f"::error::{e}")
        return 1
    buf = io.BytesIO()
    got = missing = 0
    with tarfile.open(fileobj=buf, mode="w") as tar:
        for name in names:
            data = download(key, name)
            if data is None:
                missing += 1
                continue
            info = tarfile.TarInfo(name)
            info.size = len(data)
            tar.addfile(info, io.BytesIO(data))
            got += 1
    raw = buf.getvalue()
    salt_iv_ct = encrypt(raw, PASSWORD)[len(b"ASEELBK1"):]
    os.makedirs(OUT, exist_ok=True)
    out = os.path.join(OUT, f"aseel-media-{datetime.date.today().isoformat()}.aseelmd")
    with open(out, "wb") as f:
        f.write(MAGIC + salt_iv_ct)
    print(f"Saved {os.path.basename(out)}: {got} files ({missing} gone meanwhile), {len(raw) // 1024} KB.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
