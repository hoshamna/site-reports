// Part paid, the rest on credit (Dec 2026): an invoice on credit may carry «paid», paid at once from the buyer's custody.
// The custody loses only that part, the supplier is owed the rest; payments cover the oldest invoices first, and an
// invoice past its due date shows as late. The server computes the same (ledger-setup.sql, tests/sql/checks.sql).
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { openApp } = require("../support/app");

const seed = () => {
  setTimeout(() => { const D = window.__mockDB(); if (!D.__seeded) { D.custody = {}; D.__seeded = 1; } const c = (id, d) => { D.custody[id] = { id, created_by: null, data: { id, createdAt: Date.now() - 1e6, ...d } }; };
    c("dep", { kind: "dep", by: "هشام", amount: 10000, date: "2026-11-01" });
    c("x1", { kind: "xfer", hv: 2, dir: "out", to: "أحمد", by: "هشام", amount: 3000, date: "2026-11-02" });
    // bought by أحمد: 4,830, paid 2,000 from his custody, the rest on credit (due in 30 days)
    c("p1", { kind: "exp", hv: 2, by: "أحمد", holder: "أحمد", target: "gen", cat: "glass", pay: "credit", paid: 2000, supplier: "Glass Co", supTrn: "100123456700003", invNo: "1182", amount: 4830, date: "2026-12-20", ok: true });
    // an older one on credit with its own due date, already past
    c("p0", { kind: "exp", hv: 2, by: "هشام", holder: "main", target: "gen", cat: "glass", pay: "credit", supplier: "Glass Co", invNo: "1104", amount: 1000, due: "2026-12-10", date: "2026-11-25", ok: true });
    // a payment by the GM's transfer: off no custody
    c("sp", { kind: "spay", by: "هشام", supplier: "Glass Co", amount: 600, method: "transfer", date: "2026-12-21" });
    D.settings.company.data.cuHolders = ["أحمد"];
    D.settings.company.data.cuCredit = ["MIH", "Glass Co"];
  }, 0); };

test("part paid: off the buyer's custody; the rest owed; oldest invoices covered first; late shown", async (t) => {
  const app = await openApp({ init: seed }); t.after(() => app.close()); const { page } = app;
  await page.clock.setFixedTime(new Date("2026-12-27T10:00:00+04:00"));
  await app.login("هشام", "1234");
  const r = await app.eval(() => {
    const s = __T.cuSuppliers().find((x) => x.key === __T.supKey("Glass Co"));
    return { main: __T.holderBal("main"), emp: __T.holderBal("أحمد"), bal: s.bal, late: s.late,
      open: s.open.map((o) => [o.x.id, o.rest, o.due]), owed: __T.cuCalc().owed };
  });
  // main: 10000 − 3000 transfer; أحمد: 3000 − 2000 paid at once; supplier: 1000 + 4830 − 2000 − 600 = 3230
  assert.equal(r.main, 7000); assert.equal(r.emp, 1000);
  assert.equal(r.bal, 3230); assert.equal(r.owed, 3230);
  // 2,600 paid covers 1104 (1,000) first, then 1,600 of 1182 → 3,230 left on 1182, due 30 days after 20 Dec
  assert.deepEqual(r.open, [["p0", 0, "2026-12-10"], ["p1", 3230, "2027-01-19"]]);
  assert.equal(r.late, 0, "the late invoice is already paid");

  await page.click('[data-act="cuopen"]'); await page.waitForTimeout(300);
  await page.click('[data-act="cufilter"][data-k="sup"]'); await page.waitForTimeout(200);
  await page.click(`[data-act="cusup"]:has-text("Glass Co")`); await page.waitForTimeout(200);
  const txt = await app.text();
  assert.match(txt, /100123456700003/, "the supplier's TRN from its invoices");
  assert.match(txt, /مشتريات هذه السنة/);
  assert.match(txt, /أقرب استحقاق/);
  assert.match(txt, /مسدّدة/);
  assert.match(txt, /دُفع نقداً/);
  assert.match(txt, /تحويل مباشر من المدير العام/);
  assert.deepEqual(app.errors, []);
});

test("an unpaid invoice past due counts as late, on the supplier and in the custody summary", async (t) => {
  const app = await openApp({ init: seed }); t.after(() => app.close()); const { page } = app;
  await page.clock.setFixedTime(new Date("2027-01-25T10:00:00+04:00"));
  await app.login("هشام", "1234");
  const late = await app.eval(() => __T.cuSuppliers().find((x) => x.key === __T.supKey("Glass Co")).late);
  assert.equal(late, 3230);
  await page.click('[data-act="cuopen"]'); await page.waitForTimeout(300);
  assert.match(await app.text(), /منها متأخر/);
});

test("the invoice editor: who paid, the part paid now, the due date and what is left", async (t) => {
  const app = await openApp({ init: seed }); t.after(() => app.close()); const { page } = app;
  await page.clock.setFixedTime(new Date("2026-12-27T10:00:00+04:00"));
  await app.login("هشام", "1234");
  await app.eval(() => {
    const x = { id: "n1", kind: "exp", by: "هشام", target: "gen", cat: "glass", pay: "credit", supplier: "Glass Co", amount: 500, date: "2026-12-27", createdAt: Date.now() };
    __T.S.cu.n1 = x; __T.S.cuOld = true; __T.S.view = "cust"; __T.S.cuEdit = "n1"; __T.render();
  });
  await page.click('[data-act="cuopen"]').catch(() => {}); await page.waitForTimeout(300);
  await page.evaluate(() => { const b = document.querySelector('[data-act="cuedit"][data-id="n1"]'); b && b.click(); });
  await page.waitForTimeout(200);
  assert.equal(await page.locator("#cu-n1-paid").count(), 1, "the part paid now");
  assert.equal(await page.inputValue("#cu-n1-due"), "2027-01-26", "due 30 days after the invoice");
  await page.fill("#cu-n1-paid", "200");
  assert.match(await page.textContent("#cu-n1-rest"), /300/);
  assert.equal(await app.eval(() => __T.holderBal("main")), 7000 - 200);
  // more than the invoice is never saved
  await app.eval(() => { const x = __T.S.cu.n1; x.paid = 900; __T.cuPut(x, true); });
  assert.equal(await app.eval(() => __T.S.cu.n1.paid), 500);
  assert.deepEqual(app.errors, []);
});
