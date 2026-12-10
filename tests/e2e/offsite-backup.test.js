// The nightly backup kept outside Supabase: made by .github/backup/offsite_backup.py (encrypted), downloaded from GitHub
// as a ZIP, opened in the app with its password and restored.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("child_process");
const fs = require("fs"); const os = require("os"); const path = require("path");
const { openApp } = require("../support/app");

function makeZip(dir) {
  // the real encrypt() of the backup script, on a small snapshot, then zipped the way GitHub serves an artifact
  execFileSync("python3", ["-c", `
import sys, gzip, json, zipfile
sys.path.insert(0, ${JSON.stringify(path.resolve(__dirname, "../../.github/backup"))})
import offsite_backup as b
snap = {"app": "aseel", "version": 1, "at": "2026-12-07T01:00:00Z", "sites": {"s9": {"id": "s9", "name": "موقع الاختبار"}},
        "custody": {"k1": {"id": "k1", "kind": "dep", "amount": 777, "date": "2026-12-01"}}, "marks": {}, "docs": {}, "settings": {}}
enc = b.encrypt(gzip.compress(json.dumps(snap, ensure_ascii=False).encode()), "correct horse battery")
open(${JSON.stringify(path.join(dir, "b.aseelbk"))}, "wb").write(enc)
with zipfile.ZipFile(${JSON.stringify(path.join(dir, "aseel-backup-7.zip"))}, "w", zipfile.ZIP_DEFLATED) as z:
    z.write(${JSON.stringify(path.join(dir, "b.aseelbk"))}, "aseel-backup-2026-12-07.aseelbk")
`]);
  return path.join(dir, "aseel-backup-7.zip");
}

test("offsite backup: the encrypted file from GitHub opens with its password and can be restored", async (t) => {
  const zip = makeZip(fs.mkdtempSync(path.join(os.tmpdir(), "bk-")));
  const app = await openApp(); t.after(() => app.close()); const { page } = app;
  await app.login("هشام", "1234");
  await page.click('[data-act="navset"]'); await page.waitForTimeout(300);
  const pick = async () => { const [ch] = await Promise.all([page.waitForEvent("filechooser"), page.click('[data-act="bkpick"]')]); await ch.setFiles(zip); await page.waitForSelector("#bk-pw"); };
  await pick();
  await page.fill("#bk-pw", "wrong password"); await page.click('[data-act="bkdecrypt"]'); await page.waitForTimeout(1500);
  assert.match(await app.toast(), /غير صحيحة/);
  assert.equal(await app.eval(() => !!__T.S.restore), false);
  await page.fill("#bk-pw", "correct horse battery"); await page.click('[data-act="bkdecrypt"]');
  await page.waitForFunction(() => !!__T.S.restore, null, { timeout: 15000 });
  assert.equal(await app.eval(() => __T.S.restore.custody.k1.amount), 777);
  assert.match(await app.text(), /استعادة نسخة/);
  assert.deepEqual(app.errors, []);
});

test("pictures backup: the encrypted archive opens with restore_media.py and gives back every file; a wrong password fails", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "media-"));
  const B = path.resolve(__dirname, "../../.github/backup");
  // an archive made the way offsite_media.py makes it (tar of the files, then the same encryption, «ASEELMD1» header)
  execFileSync("python3", ["-c", `
import io, sys, tarfile
sys.path.insert(0, ${JSON.stringify(B)})
import offsite_backup as b
buf = io.BytesIO()
with tarfile.open(fileobj=buf, mode="w") as tar:
    for name, data in [("mkab12xyz", b"invoice-photo"), ("mkab13abc", b"receipt-pdf-page")]:
        i = tarfile.TarInfo(name); i.size = len(data); tar.addfile(i, io.BytesIO(data))
open(${JSON.stringify(path.join(dir, "m.aseelmd"))}, "wb").write(b"ASEELMD1" + b.encrypt(buf.getvalue(), "correct horse battery")[8:])
`]);
  const out = path.join(dir, "out");
  execFileSync("python3", [path.join(B, "restore_media.py"), path.join(dir, "m.aseelmd"), "correct horse battery", out]);
  assert.equal(fs.readFileSync(path.join(out, "mkab12xyz"), "utf8"), "invoice-photo");
  assert.equal(fs.readFileSync(path.join(out, "mkab13abc"), "utf8"), "receipt-pdf-page");
  assert.throws(() => execFileSync("python3", [path.join(B, "restore_media.py"), path.join(dir, "m.aseelmd"), "wrong", path.join(dir, "x")], { stdio: "pipe" }));
});
