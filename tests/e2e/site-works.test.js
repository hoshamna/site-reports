// A site split into works (Dec 2026): each with its quotation, value, VAT, status and schedule; payments go to a work.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { openApp } = require("../support/app");

test("works: splitting a site keeps its value and payments, then each work has its own total, received and dues", async (t) => {
  const app = await openApp(); t.after(() => app.close()); const { page } = app;
  await app.login("هشام", "1234");
  await app.openSite("s1");
  await app.eval(() => { __T.S.tab = "money"; __T.render(); });
  const before = await app.eval(() => __T.calc(__T.S.sites.s1));
  await page.click('[data-act="addscope"]'); await page.waitForTimeout(200);
  let s = await app.eval(() => __T.S.sites.s1);
  assert.equal(s.scopes.length, 1, "the first work holds the whole contract");
  assert.ok(Math.abs((await app.eval(() => __T.siteTotal(__T.S.sites.s1))) - before.total) <= 0.01, "the site's value does not change");
  assert.ok(s.payments.every((p) => p.scope === s.scopes[0].id), "payments already recorded go to the first work");
  // a second work: windows, 60,858 + VAT, 50 / 50 schedule, advance due at once
  await page.click('[data-act="addscope"]'); await page.waitForTimeout(200);
  await page.fill('[data-scp="1.name"]', "النوافذ والفريم الثابت");
  await page.fill('[data-scp="1.net"]', "60858"); await page.waitForTimeout(500);
  await page.click('[data-act="smstpl"][data-i="1"][data-t="50,50"]'); await page.waitForTimeout(300);
  const C = await app.eval(() => __T.scopeCalc(__T.S.sites.s1));
  assert.equal(C.rows[1].total, 63900.9);
  assert.equal(C.rows[1].ms[0].amt, 31950.45); assert.equal(C.rows[1].ms[0].st, "due");
  assert.equal(await app.eval(() => __T.siteTotal(__T.S.sites.s1)), Math.round((C.rows[0].total + 63900.9) * 100) / 100);
  const dues = await app.eval(() => __T.dueAlerts(__T.S.sites.s1));
  assert.ok(dues.some((d) => /النوافذ/.test(d.name) && d.left === 31950.45), "the work's advance shows as due");
  assert.match(await app.text(), /النوافذ والفريم الثابت/);
  // a payment for the windows
  await app.eval(() => { const s = __T.S.sites.s1; s.payments.push({ id: "pw", amount: 31950.45, date: "2026-12-15", method: "transfer", scope: s.scopes[1].id }); __T.render(); });
  const C2 = await app.eval(() => __T.scopeCalc(__T.S.sites.s1));
  assert.equal(C2.rows[1].recv, 31950.45); assert.equal(C2.rows[1].ms[0].st, "paid");
  assert.equal(C2.looseSum, 0);
  assert.deepEqual(app.errors, []);
});

test("works: a payment without a work is shown as not assigned and still counts in the site's received", async (t) => {
  const app = await openApp(); t.after(() => app.close());
  await app.login("هشام", "1234");
  await app.openSite("s1");
  await app.eval(() => { const s = __T.S.sites.s1; s.scopes = [{ id: "w1", name: "A", net: 1000, vat: false, sched: [] }]; s.payments = [{ id: "a", amount: 300, scope: "w1" }, { id: "b", amount: 200 }]; __T.S.tab = "money"; __T.render(); });
  const C = await app.eval(() => __T.scopeCalc(__T.S.sites.s1));
  assert.equal(C.rows[0].recv, 300); assert.equal(C.looseSum, 200);
  assert.equal((await app.eval(() => __T.calc(__T.S.sites.s1))).received, 500);
  assert.match(await app.text(), /دفعات غير موزعة على عمل/);
});

test("works: the instalments add up to the work's total to the cent (the last one takes the rounding)", async (t) => {
  const app = await openApp(); t.after(() => app.close());
  await app.login("هشام", "1234");
  const C = await app.eval(() => __T.scopeCalc({ payments: [{ amount: 68300, scope: "w1" }], scopes: [{ id: "w1", net: 77567, status: "done", sched: [
    { id: "a", pct: 30, trigger: "sign" }, { id: "b", pct: 40, trigger: "sign" }, { id: "c", pct: 30, trigger: "handover" }] }] }));
  const r = C.rows[0];
  assert.equal(r.total, 81445.35);
  assert.equal(Math.round(r.ms.reduce((a, m) => a + m.amt, 0) * 100) / 100, 81445.35);
  assert.equal(r.ms[2].left, 13145.35, "what is due on handover is exactly the work's remaining amount");
});
