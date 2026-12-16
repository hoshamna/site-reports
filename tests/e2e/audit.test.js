// «🕘 السجل» on a custody entry: who changed what, before → after (from the server's audit log)
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { openApp } = require("../support/app");

test("audit: an entry's history shows who changed which field, before and after", async (t) => {
  const app = await openApp({ init: () => { setTimeout(() => { window.__mockDB().custody = {}; }, 0);
    window.__auditRows = [
      { id: 2, at: "2026-12-06T10:30:00Z", tbl: "custody", row_id: "x1", op: "update", actor_name: "Hosham", old: { amount: 9950, supplier: "رواتب الكاش", updatedAt: 1 }, new: { amount: 13350, supplier: "رواتب الكاش", updatedAt: 2 } },
      { id: 1, at: "2026-12-06T09:00:00Z", tbl: "custody", row_id: "x1", op: "insert", actor_name: "GM", old: null, new: { amount: 9950, supplier: "رواتب الكاش" } }]; } });
  t.after(() => app.close()); const { page } = app;
  await app.login("هشام", "1234");
  await app.eval(() => { const x = { id: "x1", kind: "exp", by: "هشام", holder: "main", hv: 2, target: "gen", cat: "misc", pay: "cash", supplier: "رواتب الكاش", amount: 13350, date: "2026-12-06", createdAt: Date.now() };
    __T.S.cu.x1 = x; __T.cuPut(x, true); __T.render(); });
  await app.eval(() => { __T.S.cuOld = true; }); await page.click('[data-act="cuopen"]'); await page.waitForTimeout(300);
  await page.click('[data-act="auditopen"][data-id="x1"]');
  await page.waitForSelector(".auditbox .audline", { timeout: 5000 });
  const txt = await page.textContent(".auditbox");
  assert.match(txt, /Hosham/); assert.match(txt, /عدّلها/); assert.match(txt, /9,950/); assert.match(txt, /13,350/); assert.match(txt, /GM/); assert.match(txt, /أنشأها/);
  assert.doesNotMatch(txt, /updatedAt/);
  assert.deepEqual(app.errors, []);
});

test("settings: the database panel shows which setup files have run", async (t) => {
  const app = await openApp({ init: () => { window.__noPayroll = true; } });
  t.after(() => app.close()); const { page } = app;
  await app.login("هشام", "1234");
  await page.click('[data-act="navset"]'); await page.waitForTimeout(400);
  await page.click("details.panel summary:has-text('قاعدة البيانات')"); await page.waitForTimeout(200);
  const txt = (await app.text());
  assert.match(txt, /سجل التعديلات audit-setup\.sql\s*✓/);
  assert.match(txt, /payroll-setup\.sql\s*⚠️ لم يُشغَّل/);
  assert.deepEqual(app.errors, []);
});

test("settings: a warning when no account holds the payroll-approval right, none when both rights are held", async (t) => {
  const app = await openApp({ init: () => { window.__mockRoles = { editors: ["هشام"], editorsGone: 0, gm: [], gmGone: 0 }; } });
  t.after(() => app.close()); const { page } = app;
  await app.login("هشام", "1234");
  await page.click('[data-act="navset"]'); await page.waitForTimeout(600);
  await app.eval(() => __T.render()); await page.waitForTimeout(200);
  await page.click("details.panel summary:has-text('قاعدة البيانات')"); await page.waitForTimeout(200);
  assert.match(await app.text(), /لا يوجد حساب مسجَّل لاعتماد المرتبات/);
  await app.eval(() => { __T.S.roles = { editors: ["هشام"], editorsGone: 0, gm: ["GM"], gmGone: 0 }; __T.render(); });
  await page.waitForTimeout(200);
  assert.doesNotMatch(await app.text(), /لا يوجد حساب مسجَّل/);
});
