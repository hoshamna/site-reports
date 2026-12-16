// Work report: numbered, a glance page against the previous report, blockers, two versions, period photos, weighted progress.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { openApp, libRoutes } = require("../support/app");

test("progress by weight: unit sizes and stage shares; none written keeps the old count", async (t) => {
  const app = await openApp(); t.after(() => app.close());
  await app.login("هشام", "1234");
  const r = await app.eval(() => {
    const s = __T.S.sites.s1;
    s.items = [{ id: "a", name: "bath", qty: 10, fix: 10, glass: 10, sil: 10 }, { id: "b", name: "curtain wall", qty: 2, fix: 0, glass: 0, sil: 0 }];
    s.stW = null;
    const p0 = __T.calc(s).pct;
    s.items[0].w = 1; s.items[1].w = 20;
    const p1 = __T.calc(s).pct;
    s.items[1].fix = 2; s.stW = { fix: 50, glass: 30, sil: 20 };
    const p2 = __T.calc(s).pct;
    return [p0, p1, p2];
  });
  assert.deepEqual(r, [83, 20, 60], "equal: 30/36; by size: 10/50; with stage shares: (10 + 40×0.5)/50");
  assert.deepEqual(app.errors, []);
});

test("work report: glance with what was done since the last one, blockers, client copy without internal notes, numbered", async (t) => {
  const app = await openApp({ routes: libRoutes }); t.after(() => app.close()); const { page } = app;
  await app.login("هشام", "1234");
  await app.openSite("s1");
  await app.eval(() => {
    const s = __T.S.sites.s1;
    s.items = [{ id: "a", name: "W-A", qty: 10, fix: 6, glass: 2, sil: 0 }];
    s.stW = null;
    s.reps = [{ no: 1, date: "2026-12-01", pct: 10, st: { a: [3, 0, 0] } }];
    s.issues = [{ id: "i1", date: "2026-12-05", text: "openings not ready", ext: true, status: "open", action: "Ahmed to chase" }, { id: "i2", date: "2026-12-06", text: "cut wrong", status: "open", action: "factory fault" }];
    s.subs = [{ id: "u1", code: "SD-03", title: "Louvre", status: "sub", subDate: "2026-11-20" }];
    s.voiceNotes = [{ date: "2026-12-10", text: "internal talk about supplier" }];
    s.notes = "owner is slow to pay";
    s.repPlan = "Install north face"; s.repCrew = 6;
    __T.S.repSheet = true; __T.render();
  });
  const grab = async (sel) => {
    await page.evaluate(() => { window.__rep = null; const r = document.getElementById("report"); const o = new MutationObserver(() => { if (r.innerHTML.includes("لمحة")) { window.__rep = r.innerText; o.disconnect(); } }); o.observe(r, { childList: true, subtree: true }); });
    await page.click(sel);
    await page.waitForFunction(() => window.__rep && !__T.S.busy, null, { timeout: 60000 });
    return page.evaluate(() => window.__rep);
  };
  const cli = await grab('[data-act="pdf"][data-kind="work"][data-int="0"]');
  assert.match(cli, /تقرير الأعمال رقم\s*2/);
  assert.match(cli, /منذ التقرير\s*1/);
  assert.match(cli, /تثبيت الفريم:\s*3\s*×\s*W-A/, "3 more frames than report 1");
  assert.match(cli, /تركيب الزجاج:\s*2\s*×\s*W-A/);
  assert.match(cli, /Install north face/);
  assert.match(cli, /SD-03 Louvre — عند الاستشاري منذ/); assert.match(cli, /openings not ready/);
  assert.doesNotMatch(cli, /Ahmed to chase|factory fault|internal talk|owner is slow/, "client copy: nothing internal");
  const r1 = await app.eval(() => __T.S.sites.s1.reps.map((r) => [r.no, r.pct]));
  assert.deepEqual(r1.map((x) => x[0]), [1, 2]);
  const int = await grab('[data-act="pdf"][data-kind="work"][data-int="1"]');
  assert.match(int, /تقرير الأعمال رقم\s*2\s*\(داخلي\)/, "reissued the same day: same number");
  assert.match(int, /Ahmed to chase/); assert.match(int, /internal talk/); assert.match(int, /owner is slow/);
  assert.equal(await app.eval(() => __T.S.sites.s1.reps.length), 2);
  assert.deepEqual(app.errors, []);
});
