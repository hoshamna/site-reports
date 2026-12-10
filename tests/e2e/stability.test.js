// Stability (stability-setup.sql): an outdated copy is asked to reload and cannot save; a save based on an older
// version of an entry is refused instead of writing over someone else's change; errors reach the log.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { openApp } = require("../support/app");

test("stability: an outdated copy shows the update bar and cannot save", async (t) => {
  const app = await openApp({ init: () => { setTimeout(() => { const D = window.__mockDB(); D.custody = {}; D.app_meta = { min_app_version: { id: "min_app_version", value: 9999999999 } }; }, 0); } });
  t.after(() => app.close()); const { page } = app;
  await app.login("هشام", "1234");
  await page.waitForSelector("#stalebar", { timeout: 10000 });
  assert.match(await page.textContent("#stalebar"), /حدّثه الآن/);
  await app.eval(() => { const x = { id: "z1", kind: "dep", amount: 5, date: "2026-12-07" }; __T.S.cu.z1 = x; __T.cuPut(x, true); });
  await page.waitForTimeout(500);
  assert.equal(await app.eval(() => !!window.__mockDB().custody.z1), false, "nothing saved by the outdated copy");
});

test("stability: a save based on an older version is refused, the latest one is shown", async (t) => {
  const app = await openApp({ init: () => { setTimeout(() => { window.__mockDB().custody = {}; }, 0); } });
  t.after(() => app.close()); const { page } = app;
  await app.login("هشام", "1234");
  await app.eval(() => { const x = { id: "c7", kind: "dep", amount: 100, date: "2026-12-07" }; __T.S.cu.c7 = x; __T.cuPut(x, true); });
  await page.waitForTimeout(400);
  // this phone saves twice quickly: its own saves never conflict
  await app.eval(() => { const x = __T.S.cu.c7; x.amount = 110; __T.cuPut(x, true); x.amount = 120; __T.cuPut(x, true); });
  await page.waitForTimeout(600);
  assert.equal(await app.eval(() => window.__mockDB().custody.c7.data.amount), 120);
  // another phone changes it on the server; this phone, still on its old copy, saves: refused, theirs shown
  await app.eval(() => { const r = window.__mockDB().custody.c7; r.data = { ...r.data, amount: 999, v: r.data.v + 1 }; });
  await app.eval(() => { const x = __T.S.cu.c7; x.amount = 130; __T.cuPut(x, true); });
  await page.waitForTimeout(800);
  assert.equal(await app.eval(() => window.__mockDB().custody.c7.data.amount), 999, "the other phone's change is kept");
  assert.equal(await app.eval(() => __T.S.cu.c7.amount), 999, "and shown here");
  assert.match(await app.toast(), /عدّل شخص آخر/);
});

test("stability: errors are logged and listed for Hesham", async (t) => {
  const app = await openApp(); t.after(() => app.close()); const { page } = app;
  await app.login("هشام", "1234");
  await page.evaluate(() => { setTimeout(() => { throw new Error("test boom"); }, 0); });
  await page.waitForTimeout(500);
  assert.equal(await app.eval(() => Object.values(window.__mockDB().app_errors || {}).filter((e) => /test boom/.test(e.msg)).length), 1);
  await page.click('[data-act="navset"]'); await page.waitForTimeout(300);
  await page.click('[data-act="erropen"]'); await page.waitForTimeout(500);
  assert.match(await app.text(), /test boom/);
});

test("ledger: the app's custody balances are compared with the server's; a steady difference is reported", async (t) => {
  const app = await openApp(); t.after(() => app.close()); const { page } = app;
  await app.login("هشام", "1234");
  await page.waitForFunction(() => __T.S.cuLoaded, null, { timeout: 10000 });
  await app.eval(() => __T.balCheck()); await page.waitForTimeout(300);
  assert.equal(await app.eval(() => __T.S.balChk && __T.S.balChk.ok), true, "same figures as the server");
  await app.eval(() => { window.__mockBal = { main: 1, holders: {} }; });
  await app.eval(() => __T.balCheck()); await page.waitForTimeout(200);
  await app.eval(() => __T.balCheck()); await page.waitForTimeout(400);  // the same difference twice: reported
  const c = await app.eval(() => __T.S.balChk);
  assert.equal(c.ok, false); assert.equal(c.diffs[0].h, "main"); assert.equal(c.diffs[0].srv, 1);
  assert.equal(await app.eval(() => Object.values(window.__mockDB().app_errors || {}).filter((e) => e.place === "balance").length), 1);
  await page.click('[data-act="navset"]'); await page.waitForTimeout(300);
  await page.click("details.panel summary:has-text('قاعدة البيانات')"); await page.waitForTimeout(200);
  assert.match(await app.text(), /فرق بين التطبيق والخادم/);
});

test("ledger: supplier balances are compared too; a supplier the server sees differently is reported", async (t) => {
  const app = await openApp({ init: () => { setTimeout(() => { const D = window.__mockDB();
    D.custody.sp1 = { id: "sp1", created_by: null, data: { id: "sp1", kind: "exp", pay: "credit", supplier: "MIH Trading LLC", amount: 1000, date: "2026-11-01", hv: 2 } }; }, 0); } });
  t.after(() => app.close()); const { page } = app;
  await app.login("هشام", "1234");
  await page.waitForFunction(() => __T.S.cuLoaded && __T.S.cu.sp1, null, { timeout: 10000 });
  await app.eval(() => { window.__mockLedger = { sup: { mih: 1000 } }; });
  await app.eval(() => __T.balCheck()); await page.waitForTimeout(400);
  assert.equal(await app.eval(() => __T.S.balChk && __T.S.balChk.ok), true, "same supplier balance as the server");
  await app.eval(() => { window.__mockLedger = { sup: { mih: 700 } }; });
  await app.eval(() => __T.balCheck()); await page.waitForTimeout(300);
  await app.eval(() => __T.balCheck()); await page.waitForTimeout(400);
  const c = await app.eval(() => __T.S.balChk);
  assert.equal(c.ok, false); assert.match(c.diffs[0].h, /MIH/); assert.equal(c.diffs[0].app, 1000); assert.equal(c.diffs[0].srv, 700);
});
