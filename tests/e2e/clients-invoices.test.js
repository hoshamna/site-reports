// Customer side (Dec 2026): issued invoices are locked, corrected by a credit note (its own numbers, off the VAT of its
// quarter) or cancelled with a reason; a client list with TRN fills the invoice; each client's balance from its sites;
// an instalment of the agreed schedule is invoiced from the schedule.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { openApp, libRoutes } = require("../support/app");

const docs = (app) => app.eval(() => Object.values(window.__mockDB().docs || {}).map((r) => r.data).sort((a, b) => a.createdAt - b.createdAt));
async function newTax(app, to, amount) {
  const { page } = app;
  await page.click('[data-act="doctab"][data-k="tax"]'); await page.click('[data-act="docnew"]');
  await page.fill('[data-dx="to"]', to);
  await page.fill('[data-dl="0"][data-lf="desc"]', "First Payment");
  await page.fill('[data-dl="0"][data-lf="amount"]', String(amount));
  await Promise.all([page.waitForEvent("download"), page.click('[data-act="docissue"]')]);
}

test("an issued invoice is locked; a credit note takes off part of it, with its own number and the quarter's VAT", async (t) => {
  const app = await openApp({ routes: libRoutes }); t.after(() => app.close()); const { page } = app;
  await app.login("هشام", "1234");
  await page.click('.bnav [data-act="docsopen"]');
  await newTax(app, "Khalid Almazmi", 10000);
  // locked: no field to change, no «save changes», a credit note button
  assert.equal(await page.locator('[data-dx="to"]').count(), 0);
  assert.equal(await page.locator('[data-dl="0"]').count(), 0);
  assert.equal(await page.locator('[data-act="docsave"]').count(), 0);
  assert.match(await app.text(), /مقفلة/);
  // the stamps may still change
  await page.click('[data-dx="paidStamp"]');
  assert.equal(await page.locator('[data-act="docsave"]').count(), 1);
  await page.click('[data-act="docsave"]'); await page.waitForTimeout(200);
  assert.equal((await docs(app))[0].paidStamp, true);

  await page.click('[data-act="doccn"]');
  assert.match(await page.textContent("#docprev"), /CREDIT NOTE/);
  await page.fill('[data-dl="0"][data-lf="desc"]', "Discount on 2 windows");
  await page.fill('[data-dl="0"][data-lf="amount"]', "20000");
  await page.click('[data-act="docissue"]'); await page.waitForTimeout(200);
  assert.equal((await docs(app)).length, 1, "no reason: not issued");
  await page.fill('[data-dx="reason"]', "Agreed discount");
  await page.click('[data-act="docissue"]'); await page.waitForTimeout(200);
  assert.equal((await docs(app)).length, 1, "more than the invoice: not issued");
  await page.fill('[data-dl="0"][data-lf="amount"]', "1000");
  await Promise.all([page.waitForEvent("download"), page.click('[data-act="docissue"]')]);
  const all = await docs(app), y = new Date().getFullYear();
  assert.equal(all[1].kind, "cn"); assert.equal(all[1].no, `CN/${y}/001`); assert.equal(all[1].refNo, all[0].no);
  const prev = await page.textContent("#docprev");
  assert.match(prev, /Against Invoice/); assert.match(prev, /Agreed discount/); assert.match(prev, /1,050\.00/);
  // VAT of the quarter: 500 on the invoice, less 50 on the credit note
  const v = await app.eval(() => { const q = __T.vatQuarters(1)[0]; const d = __T.vatData(q); return [d.sNet, d.sVat, d.sGross]; });
  assert.deepEqual(v, [9000, 450, 9450]);
  // the invoice shows its credit note and what is left; a second credit note may take at most the rest
  await page.click(`[data-act="docopen"][data-id="${all[0].id}"]`);
  assert.match(await app.text(), /9,450\.00/);
  assert.deepEqual(app.errors, []);
});

test("clients: from the sites' names, TRN fills the invoice, balance from the site's payments", async (t) => {
  const app = await openApp({ routes: libRoutes }); t.after(() => app.close()); const { page } = app;
  await app.login("هشام", "1234");
  await app.eval(() => { const s = __T.S.sites.s1; s.client = "Khalid Almazmi"; s.location = "Al Barsha Villa"; __T.save(s); });
  await page.click('.bnav [data-act="docsopen"]');
  await page.click('[data-act="doctab"][data-k="cl"]');
  assert.match(await app.text(), /ليست في القائمة/);
  await page.click('[data-act="climport"]'); await page.waitForTimeout(700);
  const L = await app.eval(() => window.__mockDB().settings.company.data.clients);
  assert.equal(L.length, 1); assert.equal(L[0].name, "Khalid Almazmi");
  await page.click('[data-act="clopen"]');
  await page.fill(`[data-clf="${L[0].id}.trn"]`, "100 123 456 700 003"); await page.press(`[data-clf="${L[0].id}.trn"]`, "Tab"); await page.waitForTimeout(800);
  assert.equal(await app.eval(() => window.__mockDB().settings.company.data.clients[0].trn), "100123456700003");
  assert.match(await app.text(), /TRN ✓/);
  // a tax invoice from the site's payment (10,000 received): the client's name and TRN come from the list
  await app.openSite("s1");
  await app.eval(() => { __T.S.tab = "money"; __T.render(); });
  await page.click('[data-act="taxinv"][data-id="p1"]');
  assert.equal(await page.inputValue('[data-dx="toTrn"]'), "100123456700003");
  await page.click('[data-act="docissue"]'); await page.waitForTimeout(100); // an old payment date: confirmed with a second tap
  await Promise.all([page.waitForEvent("download"), page.click('[data-act="docissue"]')]);
  const k = await app.eval(() => { const c = __T.S.settings.clients[0]; const r = __T.clientCalc(c); return [r.contract, r.invoiced, r.received, r.owing, r.unbilled, r.rows.length]; });
  assert.deepEqual(k, [85000, 10000, 10000, 0, 75000, 1]);
  assert.deepEqual(app.errors, []);
});

test("an instalment due on the schedule is invoiced from it; its number then shows there", async (t) => {
  const app = await openApp({ routes: libRoutes }); t.after(() => app.close()); const { page } = app;
  await app.login("هشام", "1234");
  await app.eval(() => {
    const s = __T.S.sites.s1; s.client = "Khalid Almazmi"; s.total = 100000; s.payments = [];
    s.schedule = [{ id: "m1", name: "مقدم", pct: 40, trigger: "sign" }, { id: "m2", name: "تركيب", pct: 60, trigger: "handover" }];
    __T.save(s);
  });
  await app.openSite("s1");
  await app.eval(() => { __T.S.tab = "money"; __T.render(); });
  assert.equal(await page.locator('[data-act="msinv"]').count(), 1, "only the instalment already due");
  await page.click('[data-act="msinv"][data-id="m1"]');
  assert.match(await page.inputValue('[data-dl="0"][data-lf="desc"]'), /First Payment - 40% of 100,000\.00/);
  assert.equal(await page.inputValue('[data-dl="0"][data-lf="amount"]'), "38095.24");
  await Promise.all([page.waitForEvent("download"), page.click('[data-act="docissue"]')]);
  await page.click('[data-act="docback"]');
  assert.equal(await page.locator('[data-act="msinvopen"][data-id="m1"]').count(), 1);
  // a payment's new invoice warns while the instalment invoice is not received
  await app.eval(() => { const s = __T.S.sites.s1; s.payments = [{ id: "p9", amount: 40000, date: "2026-12-01" }]; __T.render(); });
  await app.eval(() => { const s = __T.S.sites.s1; s.payments = [{ id: "p9", amount: 10000, date: "2026-12-01" }]; __T.render(); });
  await page.click('[data-act="taxinv"][data-id="p9"]');
  assert.match(await app.text(), /فاتورة دفعة صادرة لم تُستلم كاملة/);
  assert.deepEqual(app.errors, []);
});
