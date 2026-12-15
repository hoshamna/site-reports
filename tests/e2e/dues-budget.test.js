// Cheques (PDC), what clients owe and for how long, budget against actual per work, transmittal letter, answers put back.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { openApp, libRoutes } = require("../support/app");
const day = (k) => new Date(Date.now() + 4 * 3600e3 + k * 864e5).toISOString().slice(0, 10);

test("cheques: a returned cheque is not received; post-dated ones are listed to deposit before their date", async (t) => {
  const app = await openApp(); t.after(() => app.close()); const { page } = app;
  await app.login("هشام", "1234");
  await app.eval((d) => { const s = __T.S.sites.s1; s.scopes = []; s.extras = []; s.schedule = []; s.total = 10000; s.payments = [
    { id: "c1", method: "cheque", amount: 3000, date: d.past, chequeNo: "111", bank: "FAB" },
    { id: "c2", method: "cheque", amount: 2000, date: d.soon, chequeNo: "222", bank: "ADCB" },
    { id: "c3", method: "cheque", amount: 1500, date: d.later, chequeNo: "333", bank: "ENBD" }]; __T.render(); }, { past: day(-5), soon: day(1), later: day(20) });
  assert.equal(await app.eval(() => __T.calc(__T.S.sites.s1).received), 6500);
  await app.openSite("s1");
  await app.eval(() => { __T.S.tab = "money"; __T.render(); });
  await page.selectOption('[data-p="0.chqSt"]', "bnc"); await page.waitForTimeout(500);
  assert.equal(await app.eval(() => __T.calc(__T.S.sites.s1).received), 3500, "returned: not received");
  assert.equal(await app.eval(() => __T.calc(__T.S.sites.s1).remaining), 6500);
  const C = await app.eval(() => __T.chequeList().map((c) => [c.p.id, c.st, c.toDeposit]));
  assert.deepEqual(C, [["c1", "bnc", false], ["c2", "held", true], ["c3", "held", false]]);
  await app.eval(() => { __T.S.view = "dues"; __T.render(); });
  const txt = await page.locator("#app").innerText();
  assert.match(txt, /للإيداع الآن/); assert.match(txt, /مرتجعة/); assert.match(txt, /222/);
  assert.deepEqual(app.errors, []);
});

test("dues: each site's due amount by age, from the day it was first seen due", async (t) => {
  const app = await openApp(); t.after(() => app.close()); const { page } = app;
  await app.login("هشام", "1234");
  await app.eval((d) => { const s = __T.S.sites.s1; s.scopes = [{ id: "a", name: "W", gross: 10000, status: "done", sched: [{ id: "m1", name: "x", pct: 40, trigger: "sign" }, { id: "m2", name: "y", pct: 60, trigger: "done" }] }]; s.payments = []; s.extras = [];
    s.dueSeen = { "a:m1": d.old }; __T.render(); }, { old: day(-75) });
  const R = await app.eval(() => { const r = __T.duesReport(); return { T: r.T, total: r.total, seen: __T.S.sites.s1.dueSeen }; });
  assert.deepEqual(R.T, [6000, 0, 4000, 0], "the new one today, the old one 75 days");
  assert.equal(R.total, 10000);
  assert.ok(R.seen["a:m2"], "first seen: stamped");
  await app.eval(() => { __T.S.view = "dues"; __T.render(); });
  await page.click('tr[data-act="duesgo"]');
  assert.equal(await app.eval(() => [__T.S.view, __T.S.tab].join()), "site,money");
  assert.deepEqual(app.errors, []);
});

test("budget: purchases and labour put on a work; over budget is shown", async (t) => {
  const app = await openApp(); t.after(() => app.close()); const { page } = app;
  await app.login("هشام", "1234");
  await app.openSite("s1");
  await app.eval(() => { const s = __T.S.sites.s1; s.scopes = [{ id: "a", name: "Part One", gross: 105000, status: "done", sched: [] }]; s.purchases = [{ id: "p1", amount: 34500, supplier: "Gulf Extrusions", date: "2026-12-10" }, { id: "p2", amount: 500, supplier: "Fuel" }];
    s.labor = [{ id: "l1", mode: "amount", amount: 9600, desc: "fitters" }]; s.purMap = {}; __T.S.tab = "profit"; __T.render(); });
  await page.fill('[data-bud="a.alu"]', "32000"); await page.fill('[data-bud="a.lab"]', "12000"); await page.evaluate(() => document.activeElement.blur()); await page.waitForTimeout(400);
  await page.selectOption('[data-pm="p1.bud"]', "alu"); await page.waitForTimeout(500);
  await page.selectOption('[data-pm="p1.scope"]', "a"); await page.waitForTimeout(500);
  await page.selectOption('[data-lw="l1"]', "a"); await page.waitForTimeout(500);
  const B = await app.eval(() => __T.budCalc(__T.S.sites.s1));
  const L = Object.fromEntries(B.rows[0].lines.map((x) => [x.k, [x.b, x.a]]));
  assert.deepEqual(L.alu, [32000, 34500]); assert.deepEqual(L.lab, [12000, 9600]);
  assert.equal(B.rows[0].profitB, 100000 - 44000);
  assert.equal(B.loosePur.length, 1, "the fuel invoice is not on a work");
  assert.match(await page.locator(".entry.bud").innerText(), /تجاوز الميزانية بـ 2,500/);
  assert.deepEqual(app.errors, []);
});

test("transmittal letter and answers from links put back", async (t) => {
  const app = await openApp({ routes: libRoutes }); t.after(() => app.close()); const { page } = app;
  await app.login("هشام", "1234");
  await app.openSite("s1");
  await app.eval(() => { const s = __T.S.sites.s1; s.consultant = "Golden Square"; s.subs = [{ id: "u1", code: "SD-02", title: "Handrail", rev: 1, kind: "sd", status: "sub" }];
    s.extras = [{ id: "e1", desc: "door", gross: 100, status: "wait" }]; __T.S.tab = "subs"; __T.render(); });
  await page.evaluate(() => { const r = document.getElementById("report"); new MutationObserver(() => { if (r.innerHTML.includes("TR-SD-02-R1")) window.__trn = r.innerText; }).observe(r, { childList: true, subtree: true }); });
  await page.click('[data-act="subtrn"]');
  await page.waitForFunction(() => window.__trn && !__T.S.busy, null, { timeout: 60000 });
  const trn = await page.evaluate(() => window.__trn);
  assert.match(trn, /Golden Square/); assert.match(trn, /Handrail/); assert.match(trn, /For approval/);
  await page.evaluate(() => { window.__vo.answers = async () => ({ vo: [{ site_id: "s1", extra_id: "e1", answer: "ok", answered_by: "Ali", answered_at: "2026-12-16T06:00:00Z" }],
    sub: [{ site_id: "s1", sub_id: "u1", rev: "1", code: "B", answered_by: "Omar", answered_at: "2026-12-16T06:00:00Z", note: "80mm", file_id: "f1" }] }); });
  await app.eval(() => __T.linkSync(true));
  const s = await app.eval(() => __T.S.sites.s1);
  assert.equal(s.extras[0].status, "ok"); assert.equal(s.extras[0].clientBy, "Ali"); assert.equal(s.extras[0].clientAt, "2026-12-16 10:00");
  assert.equal(s.subs[0].status, "okc"); assert.equal(s.subs[0].reviewer, "Omar"); assert.equal(s.subs[0].replyFileId, "f1");
  assert.deepEqual(app.errors, []);
});
