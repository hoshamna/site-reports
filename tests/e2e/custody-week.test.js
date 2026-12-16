// Custody «الكل»: the last 7 days only, with the older entries one tap away; review tabs keep everything.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { openApp } = require("../support/app");
const day = (k) => new Date(Date.now() + 4 * 3600e3 + k * 864e5).toISOString().slice(0, 10);

test("custody: the last 7 days shown, older ones behind «عرض الأقدم»; the payroll tile is gone from custody", async (t) => {
  const app = await openApp(); t.after(() => app.close()); const { page } = app;
  await app.login("هشام", "1234");
  await page.waitForFunction(() => __T.S.cuLoaded, null, { timeout: 15000 });
  await app.eval((d) => {
    const S = __T.S;
    for (const x of [{ id: "w1", kind: "exp", amount: 100, date: d.a, supplier: "NEW-SHOP", pay: "cash", ok: true, hv: 2, by: "هشام", holder: "main", target: "gen", cat: "acc", createdAt: Date.now() }, { id: "w2", kind: "exp", amount: 50, date: d.b, supplier: "OLD-SHOP", pay: "cash", ok: true, hv: 2, by: "هشام", holder: "main", target: "gen", cat: "acc", createdAt: Date.now() - 5e3 }]) { S.cu[x.id] = x; __T.cuPut(x, true); }
    S.view = "cust"; __T.render();
  }, { a: day(-2), b: day(-20) });
  let txt = await app.text();
  assert.match(txt, /NEW-SHOP/); assert.doesNotMatch(txt, /OLD-SHOP/, "older than 7 days hidden");
  assert.match(txt, /آخر ٧ أيام/);
  assert.equal(await page.locator('[data-act="payopen"]').count(), 0, "payroll lives in the employees section now");
  await page.click('[data-act="cuold"]');
  txt = await app.text();
  assert.match(txt, /OLD-SHOP/);
  assert.deepEqual(app.errors, []);
});
