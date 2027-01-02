// The accountant's requests (Dec 2026): dates, tax-complete invoices, the document's type, records without their document,
// where deposited money came from, locking a VAT quarter, and the Excel for the accountant. Old records are never changed:
// they are listed for review. The same rules run on the server (tests/sql/checks.sql, «the accountant's rules»).
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { openApp, libRoutes } = require("../support/app");

const NOW = new Date("2026-12-28T10:00:00+04:00");
const seed = () => {
  setTimeout(() => {
    const D = window.__mockDB();
    if (!D.__seeded) {
      D.custody = {};
      D.__seeded = 1;
    }
    const c = (id, d) => {
      D.custody[id] = { id, created_by: null, data: { id, createdAt: 1795000000000, ok: true, ...d } };
    };
    c("dep0", { kind: "dep", by: "هشام", amount: 10000, date: "2026-10-01" }); // an old deposit: no source
    c("e1", { kind: "exp", by: "هشام", target: "gen", pay: "cash", supplier: "Old Shop", amount: 120, date: "2026-10-20", fileId: "f1" });
    c("e2", { kind: "exp", by: "هشام", target: "gen", pay: "cash", supplier: "No Pic", amount: 80, date: "2026-11-20" }); // old, no image
    c("e3", {
      kind: "exp",
      by: "هشام",
      target: "gen",
      pay: "cash",
      supplier: "Glass LLC",
      amount: 1050,
      vat: 50,
      vatCo: "yes",
      date: "2026-11-21",
      fileId: "f3",
    }); // incomplete
    c("e4", { kind: "exp", by: "هشام", target: "gen", pay: "credit", supplier: "MIH", amount: 700, date: "2026-12-02", fileId: "f4" });
    D.settings.company.data.cuCredit = ["MIH"];
  }, 0);
};
async function start(t, opts = {}) {
  const app = await openApp({ routes: libRoutes, init: seed, ...opts });
  t.after(() => app.close());
  await app.page.clock.setFixedTime(NOW);
  await app.login("هشام", "1234");
  return app;
}
// a new manual entry in the custody page, filled and saved («✓ موافق»)
async function newEntry(app, f) {
  const { page } = app;
  await app.eval(() => {
    __T.S.view = "cust";
    __T.S.cuOld = true;
    __T.render();
  });
  await page.click('[data-act="cumanual"]');
  await page.waitForTimeout(150);
  const id = await app.eval(() => __T.S.cuEdit);
  await app.eval(
    ([id, f]) => {
      Object.assign(__T.S.cu[id], f);
      __T.render();
    },
    [id, f],
  );
  return id;
}
const toasts = (app) => app.page.$$eval(".toast", (els) => els.map((e) => e.textContent).join(" | "));
const save = (app, id) => app.page.click(`[data-act="cuok2"][data-id="${id}"]`).then(() => app.page.waitForTimeout(150));

test("1 dates: none in the future; older than 30 days confirmed; the list before 2 Nov 2026", async (t) => {
  const app = await start(t);
  const { page } = app;
  const id = await newEntry(app, { supplier: "Shop", amount: 50, date: "2026-12-30", noFileWhy: "x" });
  await save(app, id);
  assert.notEqual(await app.eval((id) => __T.S.cu[id].ok, id), true, "a future date is not saved");
  assert.match(await toasts(app), /التاريخ في المستقبل/);
  // typing a future date into the field puts the old one back
  await page.fill(`#cu-${id}-date`, "2027-01-05");
  await page.dispatchEvent(`#cu-${id}-date`, "input");
  assert.notEqual(await app.eval((id) => __T.S.cu[id].date, id), "2027-01-05");
  // 40 days old: the first press asks, the second saves and keeps the confirmation
  await app.eval((id) => {
    __T.S.cu[id].date = "2026-11-18";
    __T.render();
  }, id);
  await save(app, id);
  assert.notEqual(await app.eval((id) => __T.S.cu[id].ok, id), true);
  assert.match(await toasts(app), /أقدم من 30 يوماً/);
  await save(app, id);
  assert.deepEqual(await app.eval((id) => [__T.S.cu[id].ok, __T.S.cu[id].oldOk], id), [true, true]);
  const L = await app.eval(() => __T.acctLists().map(([k, l, a]) => [k, a.map((x) => x.id)]));
  assert.deepEqual(L.find((l) => l[0] === "d0")[1], ["dep0", "e1"], "dated before 2 Nov 2026");
  assert.deepEqual(app.errors, []);
});

test("2 tax-complete: 500 or more needs number, VAT, TRN and buyer, net + VAT = total; else its VAT is not counted", async (t) => {
  const app = await start(t);
  const r = await app.eval(() => {
    const x = __T.S.cu.e3,
      P = { from: "2026-10-01", to: "2026-12-31" };
    const a = { gaps: __T.taxGaps(x), inc: __T.vatData(P).inc.map((r) => r.id), pVat: __T.vatData(P).pVat };
    Object.assign(x, { invNo: "G-1", supTrn: "100222333400003", buyer: "Aseel Aluminium", net: 900 });
    const b = { gaps: __T.taxGaps(x) };
    x.net = 1000;
    const c = { gaps: __T.taxGaps(x), pVat: __T.vatData(P).pVat };
    x.invNo = "";
    __T.S.settings.vatMin = 2000;
    const d = { gaps: __T.taxGaps(x) };
    __T.S.settings.vatMin = 500; x.invNo = "G-1"; x.vatCo = ""; x.buyer = "";
    const e = { gaps: __T.taxGaps(x) };
    x.vatCo = "yes";
    return { a, b, c, d, e };
  });
  assert.deepEqual(r.a.gaps, ["رقم الفاتورة", "TRN المورد"], "«in the company's name: yes» stands for the buyer");
  assert.deepEqual(r.a.inc, ["e3"]);
  assert.equal(r.a.pVat, 0, "not counted while incomplete");
  assert.deepEqual(r.b.gaps, ["الصافي + الضريبة ≠ الإجمالي"]);
  assert.deepEqual(r.c.gaps, []);
  assert.equal(r.c.pVat, 50, "counted once complete");
  assert.deepEqual(r.d.gaps, [], "the threshold comes from the settings");
  assert.deepEqual(r.e.gaps, ["اسم المشتري"], "not marked in the company's name: the buyer's name is asked");
  await app.eval(() => {
    __T.S.settings.vatMin = 500;
    __T.S.cu.e3.invNo = "";
    __T.S.view = "cust";
    __T.S.cuOld = true;
    __T.render();
  });
  assert.match(await app.text(), /ناقصة ضريبياً/);
  assert.deepEqual(app.errors, []);
});

test("3 document type: a statement or a refused transaction is no expense; a payment of old invoices becomes a supplier payment", async (t) => {
  const app = await start(t);
  const r = await app.eval(() => {
    const before = { main: __T.holderBal("main"), mih: __T.cuSuppliers().find((s) => s.key === __T.supKey("MIH")).bal };
    __T.S.cu.e1.docType = "stmt";
    __T.S.cu.e4.docType = "rej";
    const after = {
      main: __T.holderBal("main"),
      mih: __T.cuSuppliers().find((s) => s.key === __T.supKey("MIH")).bal,
      cost: __T.isCost(__T.S.cu.e1),
    };
    __T.S.cu.e1.docType = "";
    __T.S.cu.e4.docType = "";
    return { before, after };
  });
  assert.deepEqual(r.before, { main: 10000 - 120 - 80 - 1050, mih: 700 });
  assert.deepEqual(r.after, { main: 10000 - 80 - 1050, mih: 0, cost: false });
  // converting: same amount, date and image; off the custody as before
  const { page } = app;
  await app.eval(() => {
    __T.S.view = "cust";
    __T.S.cuOld = true;
    __T.S.cuEdit = "e1";
    __T.render();
  });
  await page.click('[data-act="cutospay"][data-id="e1"]');
  await page.click('[data-act="cutospay"][data-id="e1"]');
  await page.waitForTimeout(200);
  const x = await app.eval(() => ({ ...__T.S.cu.e1, main: __T.holderBal("main") }));
  assert.equal(x.kind, "spay");
  assert.equal(x.method, "cash");
  assert.equal(x.amount, 120);
  assert.equal(x.date, "2026-10-20");
  assert.equal(x.fileId, "f1");
  assert.equal(x.main, 10000 - 120 - 80 - 1050, "the custody balance does not change");
  assert.deepEqual(app.errors, []);
});

test("4 without a document: a reason or a signed payment voucher; salaries apart; listed with their total", async (t) => {
  const app = await start(t);
  const { page } = app;
  const id = await newEntry(app, { supplier: "Labour", amount: 150, date: "2026-12-28" });
  await save(app, id);
  assert.notEqual(await app.eval((id) => __T.S.cu[id].ok, id), true);
  assert.match(await toasts(app), /لا توجد صورة للفاتورة/);
  // a voucher: the name and a finger signature
  await page.fill(`#cu-${id}-vchn`, "Ali Hassan");
  const box = await page.locator(`canvas.sigpad[data-id="${id}"]`).boundingBox();
  await page.mouse.move(box.x + 20, box.y + 30);
  await page.mouse.down();
  await page.mouse.move(box.x + 120, box.y + 70, { steps: 5 });
  await page.mouse.up();
  await save(app, id);
  const x = await app.eval((id) => __T.S.cu[id], id);
  assert.equal(x.ok, true);
  assert.equal(x.vch.name, "Ali Hassan");
  assert.match(x.vch.sig, /^data:image\/png/);
  // a salary needs neither
  const sid = await newEntry(app, { supplier: "", desc: "مرتبات", cat: "salary", amount: 4000, date: "2026-12-28" });
  await save(app, sid);
  assert.equal(await app.eval((id) => __T.S.cu[id].ok, sid), true);
  const L = await app.eval(() =>
    __T
      .acctLists()
      .find((l) => l[0] === "nofile")[2]
      .map((x) => [x.id, x.amount]),
  );
  assert.deepEqual(L.map((r) => r[0]).sort(), ["e2", id].sort(), "the old one and the voucher one; not the salary");
  await app.eval(() => {
    __T.S.view = "cust";
    __T.S.cuSec = "acct";
    __T.S.acctL = "nofile";
    __T.render();
  });
  assert.match(await app.text(), /الإجمالي\s*230/);
  assert.deepEqual(app.errors, []);
});

test("5 where the money came from: asked on each new deposit and direct payment; old ones listed", async (t) => {
  const app = await start(t);
  const id = await app.eval(() => {
    const x = { id: "dnew", kind: "dep", by: "هشام", amount: 3000, date: "2026-12-28", fileId: "f9", createdAt: Date.now() };
    __T.S.cu.dnew = x;
    __T.S.cuEdit = "dnew";
    __T.S.view = "cust";
    __T.S.cuOld = true;
    __T.render();
    return x.id;
  });
  await save(app, id);
  assert.notEqual(await app.eval(() => __T.S.cu.dnew.ok), true);
  assert.match(await toasts(app), /اختر مصدر المال/);
  await app.page.selectOption(`#cu-dnew-src`, "owner");
  await save(app, id);
  assert.deepEqual(await app.eval(() => [__T.S.cu.dnew.ok, __T.S.cu.dnew.src]), [true, "owner"]);
  assert.deepEqual(
    await app.eval(() =>
      __T
        .acctLists()
        .find((l) => l[0] === "src")[2]
        .map((x) => x.id),
    ),
    ["dep0"],
  );
  assert.deepEqual(app.errors, []);
});

test("6 a locked VAT quarter: nothing inside it changes; a late invoice goes in the open period; reopening needs a reason", async (t) => {
  const app = await start(t);
  const { page } = app;
  await app.eval(() => {
    __T.S.view = "cust";
    __T.S.cuSec = "vat";
    __T.S.vatOpen = true;
    __T.S.vatQ = "2026-Q4";
    __T.render();
  });
  // Q4 has not ended on 28 Dec: no lock button yet; Q3 has
  assert.equal(await page.locator('[data-act="vatlock"]').count(), 0);
  await page.selectOption("#vat-q", "2026-Q3");
  await page.waitForTimeout(100);
  await page.click('[data-act="vatlock"]');
  await page.click('[data-act="vatlock"]');
  await page.waitForTimeout(300);
  assert.equal(await app.eval(() => __T.lockOf("2026-08-10") && __T.lockOf("2026-08-10").by), "هشام");
  assert.match(await app.text(), /الربع مقفل/);
  // an invoice dated in Q3 is saved in the open period, its first date kept, marked for review
  const id = await newEntry(app, { supplier: "Late Supplier", amount: 90, date: "2026-09-15", fileId: "f7" });
  await save(app, id);
  const x = await app.eval((id) => __T.S.cu[id], id);
  assert.deepEqual([x.ok, x.date, x.origDate, x.lateRev], [true, "2026-12-28", "2026-09-15", true]);
  assert.deepEqual(await app.eval(() => __T.acctLists().find((l) => l[0] === "late")[2].length), 1);
  // a saved record inside the quarter: no edit, no delete
  await app.eval(() => {
    __T.S.cu.q3 = {
      id: "q3",
      kind: "exp",
      ok: true,
      by: "هشام",
      target: "gen",
      pay: "cash",
      supplier: "In Q3",
      amount: 10,
      date: "2026-08-01",
      fileId: "f",
      createdAt: 1,
    };
    __T.S.cuSec = null;
    __T.render();
  });
  assert.equal(await page.locator('[data-act="cuedit"][data-id="q3"]').count(), 0);
  // reopening: refused without a reason
  await app.eval(() => {
    __T.S.cuSec = "vat";
    __T.render();
  });
  await page.click('[data-act="vatreopen"]');
  await page.waitForTimeout(100);
  assert.ok(await app.eval(() => !!__T.lockOf("2026-08-10")), "still locked");
  await page.fill("#vat-why", "Late supplier invoice found");
  await page.click('[data-act="vatreopen"]');
  await page.click('[data-act="vatreopen"]');
  await page.waitForTimeout(300);
  assert.equal(await app.eval(() => __T.lockOf("2026-08-10")), null);
  assert.deepEqual(await app.eval(() => window.__mockDB().vat_lock_log.map((l) => [l.action, l.by, l.reason || ""])), [
    ["lock", "هشام", ""],
    ["reopen", "هشام", "Late supplier invoice found"],
  ]);
  assert.deepEqual(app.errors, []);
});

test("7 the accountant's Excel: four sheets, fixed columns with the record number, totals that match the app", async (t) => {
  const app = await start(t);
  const r = await app.eval(() => {
    const x = __T.S.cu.e3;
    Object.assign(x, { invNo: "G-1", supTrn: "100222333400003", buyer: "Aseel", net: 1000 });
    const R = __T.acctRows("2026-10-01", "2026-12-31"),
      P = { from: "2026-10-01", to: "2026-12-31" },
      V = __T.vatData(P);
    const parts = __T.acctXlsxParts("2026-10-01", "2026-12-31");
    return {
      names: parts.map((p) => p[0]),
      wb: parts.find((p) => p[0] === "xl/workbook.xml")[1],
      s1: parts.find((p) => p[0] === "xl/worksheets/sheet1.xml")[1],
      pur: R.pur.map((r) => [r[0], r[11], r[10]]),
      dep: R.dep.map((r) => [r[0], r[2], r[4]]),
      pVat: V.pVat,
      spay: R.spay.length,
    };
  });
  assert.deepEqual(
    r.names.filter((n) => /sheet\d/.test(n)),
    ["xl/worksheets/sheet1.xml", "xl/worksheets/sheet2.xml", "xl/worksheets/sheet3.xml", "xl/worksheets/sheet4.xml"],
  );
  assert.match(r.wb, /المشتريات.*المبيعات.*الإيداعات.*سداد الموردين/);
  assert.deepEqual(
    r.pur.map((p) => p[0]),
    ["e1", "e2", "e3", "e4"],
    "every purchase, by date, with its record number",
  );
  assert.equal(
    r.pur.reduce((a, p) => a + p[2], 0),
    r.pVat,
    "the VAT column adds up to the VAT report",
  );
  assert.match(r.s1, /<f>SUM\(L2:L5\)<\/f><v>1950<\/v>/, "the total row: a formula and its value");
  assert.deepEqual(r.dep, [["dep0", "—", 10000]]);
  assert.deepEqual(app.errors, []);
});

test("acceptance: on records made before the update, no balance changes", async (t) => {
  const app = await start(t);
  const r = await app.eval(() => ({
    main: __T.holderBal("main"),
    sup: __T
      .cuSuppliers()
      .filter((s) => Math.abs(s.bal) > 0)
      .map((s) => [s.key, s.bal]),
  }));
  // the same sums as before the update: deposits less every invoice paid from the custody; credit invoices owed
  assert.deepEqual(r, { main: 10000 - 120 - 80 - 1050, sup: [["mih", 700]] });
  assert.deepEqual(app.errors, []);
});
