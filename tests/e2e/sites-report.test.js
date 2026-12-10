// The sites report every 15 days (Dec 2026): what each site's client paid and what was spent on it in a half-month.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { openApp } = require("../support/app");

const seed = () => { setTimeout(() => { const D = window.__mockDB();
  const t = new Date(); const half = t.getDate() <= 15 ? 1 : 16;
  const k = t.getFullYear() + "-" + String(t.getMonth() + 1).padStart(2, "0") + "-" + String(half).padStart(2, "0");
  window.__curDay = k;
  D.site_fin.s1.data.payments = [{ id: "p1", amount: 12000, date: k }, { id: "p0", amount: 10000, date: "2020-01-01" }];
  D.site_fin.s1.data.purchases = [{ id: "u1", amount: 3000, date: k }];
  D.site_fin.s1.data.labor = [{ id: "l1", mode: "calc", workers: 2, days: 2, rate: 100, date: k }]; }, 0); };

test("sites report: opened from the reports tab, this half-month shows each site's received and spent", async (t) => {
  const app = await openApp({ init: seed }); t.after(() => app.close()); const { page } = app;
  await app.login("هشام", "1234");
  await page.click('[data-act="navrep"]'); await page.waitForTimeout(300);
  await page.click('[data-act="srepopen"]'); await page.waitForTimeout(300);
  assert.match(await app.text(), /تقرير المواقع/);
  await page.click('[data-act="srepper"]:has-text("النصف الحالي")'); await page.waitForTimeout(300);
  const R = await app.eval(() => __T.siteReport(__T.S.srep.from, __T.S.srep.to));
  const s1 = R.sites.find((x) => x.id === "s1");
  assert.equal(s1.recvP, 12000); assert.equal(s1.spentP, 3400); assert.equal(s1.recvAll, 22000); assert.equal(s1.remaining, 85000 - 22000);
  assert.match(await app.text(), /12,000/); assert.match(await app.text(), /3,400/);
  assert.deepEqual(app.errors, []);
});

test("sites report: the notification's link opens the report for its period once signed in", async (t) => {
  const app = await openApp({ init: seed, query: "?open=srep&from=2020-01-01&to=2020-01-15" }); t.after(() => app.close());
  await app.login("هشام", "1234"); await app.page.waitForTimeout(400);
  assert.equal(await app.eval(() => __T.S.view), "srep");
  assert.deepEqual(await app.eval(() => __T.S.srep), { from: "2020-01-01", to: "2020-01-15" });
  assert.match(await app.text(), /10,000/, "the payment of that period");
});

test("sites report: an employee without full access never gets it", async (t) => {
  const app = await openApp({ init: seed, query: "?open=srep&from=2020-01-01&to=2020-01-15" }); t.after(() => app.close());
  await app.login("أحمد", "5678"); await app.setPin("2468"); await app.page.waitForTimeout(400);
  assert.notEqual(await app.eval(() => __T.S.view), "srep");
  assert.doesNotMatch(await app.text(), /تقرير المواقع/);
});
