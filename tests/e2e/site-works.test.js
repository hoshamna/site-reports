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
  // a second work: windows, the quotation asks 63,900.90 of the client (VAT included), 50 / 50, advance due at once
  await page.click('[data-act="addscope"]'); await page.waitForTimeout(200);
  await page.fill('[data-scp="1.name"]', "النوافذ والفريم الثابت");
  await page.fill('[data-scp="1.gross"]', "63900.90"); await page.waitForTimeout(500);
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

test("works: an amount typed in the quotation-number box (as first entered for Jebel Ali) becomes the work's value; a completed work's dues are due", async (t) => {
  const app = await openApp(); t.after(() => app.close());
  await app.login("هشام", "1234");
  await app.openSite("s1");
  await app.eval(() => { const s = __T.S.sites.s1;
    s.scopes = [
      { id: "w1", name: "Part One", quoteNo: "81,445.35", net: 0, vat: true, status: "done", pct: 0, sched: [
        { id: "a", name: "مقدما", pct: 20, trigger: "sign" }, { id: "b", name: "دفعة", pct: 70, trigger: "progress", at: 100 }, { id: "c", name: "دفعة", pct: 10, trigger: "handover" }] },
      { id: "w2", name: "Sliding and fixed", quoteNo: "63,900.90", net: 0, vat: true, status: "make", pct: 20, sched: [] }];
    s.payments = [{ id: "p1", amount: 68300, scope: "w1" }, { id: "p2", amount: 12000, scope: "w2" }];
    __T.S.tab = "money"; __T.render(); });
  const s = await app.eval(() => __T.S.sites.s1);
  assert.equal(s.scopes[0].gross, 81445.35, "moved to the value box"); assert.equal(s.scopes[0].quoteNo, "");
  assert.equal(await app.eval(() => __T.siteTotal(__T.S.sites.s1)), 145346.25);
  const c = await app.eval(() => __T.calc(__T.S.sites.s1));
  assert.equal(c.remaining, 145346.25 - 80300);
  const r = (await app.eval(() => __T.scopeCalc(__T.S.sites.s1))).rows[0];
  assert.equal(r.ms[1].due, true, "«at 100% progress» is due once the work is completed");
  assert.equal(Math.round((r.ms[1].left + r.ms[2].left) * 100) / 100, 13145.35, "what is still due on Part One, over its last two instalments");
  assert.deepEqual(app.errors, []);
});

test("extras: an approved extra adds to the value and is due in full; one awaiting approval does not; a payment can go on it", async (t) => {
  const app = await openApp(); t.after(() => app.close()); const { page } = app;
  await app.login("هشام", "1234");
  await app.openSite("s1");
  await app.eval(() => { __T.S.tab = "money"; __T.render(); });
  const before = await app.eval(() => __T.siteTotal(__T.S.sites.s1));
  const schedBefore = await app.eval(() => JSON.stringify(__T.schedule(__T.S.sites.s1)));
  await page.click('[data-act="addextra"]'); await page.waitForTimeout(200);
  await page.fill('[data-ex="0.desc"]', "نافذة إضافية"); await page.fill('[data-ex="0.gross"]', "2100"); await page.waitForTimeout(500);
  assert.equal(await app.eval(() => __T.siteTotal(__T.S.sites.s1)), before, "awaiting approval: not in the value");
  await page.selectOption('[data-ex="0.status"]', "ok"); await page.waitForTimeout(500);
  assert.equal(await app.eval(() => __T.siteTotal(__T.S.sites.s1)), before + 2100, "approved: in the value");
  const dues = await app.eval(() => __T.dueAlerts(__T.S.sites.s1));
  assert.ok(dues.some((d) => /نافذة إضافية/.test(d.name) && d.left === 2100), "due in full once approved");
  assert.equal(await app.eval(() => JSON.stringify(__T.schedule(__T.S.sites.s1))), schedBefore, "the contract's own schedule is unchanged");
  await app.eval(() => { const s = __T.S.sites.s1; s.payments.push({ id: "px", amount: 2100, date: "2026-12-15", method: "cash", scope: "x:" + s.extras[0].id }); __T.render(); });
  assert.ok(!(await app.eval(() => __T.dueAlerts(__T.S.sites.s1))).some((d) => /نافذة إضافية/.test(d.name)), "paid: no longer due");
  assert.equal(await app.eval(() => JSON.stringify(__T.schedule(__T.S.sites.s1))), schedBefore, "a payment on the extra does not count against the contract's schedule");
  assert.deepEqual(app.errors, []);
});

test("works: removing a work's «counted» tick takes its value out of the total and what is due; ticking it again brings it back", async (t) => {
  const app = await openApp(); t.after(() => app.close()); const { page } = app;
  await app.login("هشام", "1234");
  await app.openSite("s1");
  await app.eval(() => { const s = __T.S.sites.s1; s.scopes = [{ id: "a", name: "Windows", gross: 10500, status: "done", sched: [{ id: "m1", name: "all", pct: 100, trigger: "done" }] }, { id: "b", name: "Louvre", gross: 21000, status: "done", sched: [{ id: "m2", name: "all", pct: 100, trigger: "done" }] }]; s.payments = []; s.extras = []; __T.S.tab = "money"; __T.render(); });
  assert.equal(await app.eval(() => __T.siteTotal(__T.S.sites.s1)), 31500);
  assert.equal((await app.eval(() => __T.dueAlerts(__T.S.sites.s1))).length, 2);
  await page.uncheck('[data-scp="1.in"]'); await page.waitForTimeout(500);
  assert.equal(await app.eval(() => __T.S.sites.s1.scopes[1].out), true);
  assert.equal(await app.eval(() => __T.siteTotal(__T.S.sites.s1)), 10500, "unticked: out of the total");
  assert.deepEqual((await app.eval(() => __T.dueAlerts(__T.S.sites.s1))).map((d) => d.left), [10500], "unticked: nothing due on it");
  assert.equal(await page.locator(".entry.scope.out").count(), 1, "still shown");
  await page.check('[data-scp="1.in"]'); await page.waitForTimeout(500);
  assert.equal(await app.eval(() => __T.S.sites.s1.scopes[1].out), undefined);
  assert.equal(await app.eval(() => __T.siteTotal(__T.S.sites.s1)), 31500, "ticked again: back in");
  assert.deepEqual(app.errors, []);
});

test("retention and certificate: the held share comes off each instalment and is due after maintenance; the certificate is done less retention less received", async (t) => {
  const app = await openApp(); t.after(() => app.close()); const { page } = app;
  await app.login("هشام", "1234");
  await app.openSite("s1");
  await app.eval(() => { const s = __T.S.sites.s1; s.scopes = [{ id: "a", name: "Windows", gross: 10500, status: "done", sched: [{ id: "m1", name: "all", pct: 100, trigger: "done" }] }, { id: "b", name: "Louvre", gross: 21000, status: "make", pct: 50, sched: [] }]; s.payments = [{ id: "p1", amount: 3000, date: "2026-12-01", scope: "a" }]; s.extras = []; s.ipcs = []; __T.S.tab = "money"; __T.render(); });
  await page.fill("#f-retPct", "10"); await page.waitForTimeout(500);
  const ms = await app.eval(() => __T.scopeCalc(__T.S.sites.s1).rows[0].ms.map((m) => [m.trigger, m.amt, m.due, m.left]));
  assert.deepEqual(ms, [["done", 9450, true, 6450], ["ret", 1050, false, 1050]], "10% held back from the instalment, as one last instalment not yet due");
  assert.deepEqual((await app.eval(() => __T.dueAlerts(__T.S.sites.s1))).map((d) => d.left), [6450]);
  await page.fill("#f-handoverDate", "2020-01-10"); await page.waitForTimeout(500);
  assert.equal(await app.eval(() => __T.retEnd(__T.S.sites.s1)), "2021-01-10", "12 months by default");
  assert.deepEqual((await app.eval(() => __T.dueAlerts(__T.S.sites.s1))).map((d) => d.left), [6450, 1050], "after maintenance the retention is due");
  const I = await app.eval(() => __T.ipcCalc(__T.S.sites.s1));
  assert.deepEqual([I.cum, I.ret, I.recv, I.amount, I.vat, I.no], [21000, 2100, 3000, 15900, 757.14, 1], "done 10,500 + 50% of 21,000, less 10%, less 3,000");
  await page.fill("#f-retPct", "0"); await page.waitForTimeout(500);
  assert.equal(await app.eval(() => __T.scopeCalc(__T.S.sites.s1).rows[0].ms.length), 1, "no retention: the schedule is as before");
  assert.deepEqual(app.errors, []);
});
