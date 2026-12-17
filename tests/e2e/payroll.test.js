// Salaries, laid out like the company's sheet: basic + allowances − advances − absence ± other = net; BANK and CASH groups;
// part of a bank salary carried to the cash group (comes back into the custody as a deposit).
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { openApp, libRoutes } = require("../support/app");

test("payroll: bank and cash groups, advances, absence, carried amount, statements", async (t) => {
  const app = await openApp({ routes: libRoutes, init: () => { setTimeout(() => { window.__mockDB().custody = {}; }, 0);
    // the bank receipt: 6,000 transferred, 6,052.50 taken from the account (charges 50 + VAT 2.50)
    const of = window.fetch; window.fetch = async (url, init) => String(url).includes("/functions/v1/read-doc")
      ? new Response(JSON.stringify({ text: JSON.stringify({ type: "transfer", amount: 6000, total: 6052.5, fee: 0, net: 0, bank: "Al Maryah" }) }), { status: 200, headers: { "content-type": "application/json" } })
      : of(url, init); } });
  t.after(() => app.close()); const { page } = app;
  await page.clock.setFixedTime(new Date("2026-11-26T10:00:00+04:00"));
  await app.login("هشام", "1234");
  await app.page.waitForFunction(() => __T.S.payDb !== null, null, { timeout: 15000 });
  await page.click('[data-act="pplopen"]'); await page.waitForTimeout(300);
  await page.click('[data-act="payopen"]');
  for (const [nm, no, sal, al, mode] of [["HESHAM", "1", 5600, 400, "bank"], ["abd alla jad", "5", 1300, 400, "cash"], ["mohamed suliman", "4", 1300, 400, "cash"]]) {
    await page.fill("#staff-new", nm); await page.fill("#staff-no", no); await page.fill("#staff-sal", String(sal)); await page.fill("#staff-allow", String(al));
    await page.selectOption("#staff-mode", mode); await page.click('[data-act="staffadd"]'); await page.waitForTimeout(200);
  }
  assert.deepEqual(await app.eval(() => __T.PS().staff.map((e) => [e.name, e.no, e.salary, e.allow, e.mode])),
    [["HESHAM", "1", 5600, 400, "bank"], ["abd alla jad", "5", 1300, 400, "cash"], ["mohamed suliman", "4", 1300, 400, "cash"]]);
  const [hes, abd, moh] = await app.eval(() => __T.PS().staff.map((e) => e.id));
  // an advance of 300 to mohamed in October: deducted from his salary directly
  await app.eval((id) => { const x = { id: "adv1", kind: "exp", by: "هشام", holder: "main", hv: 2, target: "gen", cat: "salary", pay: "cash", supplier: "mohamed suliman", amount: 300, date: "2026-10-12", salEmp: id, salMonth: "2026-10", salAdv: 1, ok: true, createdAt: 1 }; __T.S.cu[x.id] = x; __T.cuPut(x, true); __T.render(); }, moh);
  assert.equal(await page.inputValue("select[data-paym]"), "2026-10");
  // abd alla absent 14 days → (1300+400)/30×14 ≈ 793, typed by hand as 800; mohamed −50 other
  await page.fill(`[data-pay="${abd}"][data-pk="days"]`, "14");
  await page.fill(`[data-pay="${abd}"][data-pk="absDed"]`, "800");
  await page.fill(`[data-pay="${abd}"][data-pk="note"]`, "توقف عن العمل");
  await page.fill(`[data-pay="${moh}"][data-pk="other"]`, "-50");
  await page.selectOption('[data-paycarry="emp"]', hes); await page.fill('[data-paycarry="amount"]', "400");
  assert.equal((await page.textContent('[data-tot="total"]')).replace(/[^\d.]/g, ""), String(6000 + 900 + 1350 - 400));
  // paying waits for GM's approval
  assert.equal(await page.locator('[data-act="paygo"]').count(), 0);
  assert.match(await app.text(), /بانتظار اعتماد المدير العام/);
  // Hosham sends GM a notification to approve
  await app.eval(() => { __T.S.profiles = [...(__T.S.profiles || []), { id: "gm-1", name: "GM", role: "admin" }]; window.__sent = []; window.__push = { ...(window.__push || {}), notify: async (ids, title) => { window.__sent.push([ids, title]); } }; });
  await page.click('[data-act="payask"]'); await page.waitForTimeout(100);
  const sent = await app.eval(() => window.__sent);
  assert.equal(sent.length, 1); assert.match(sent[0][1], /بانتظار اعتمادك/);
  assert.match(await app.text(), /أُرسل للمدير العام/);
  // even if Hesham's screen showed the button, the server refuses an approval that is not from GM
  assert.match(await app.eval(async () => { try { await window.__payApprove("2026-10", { total: 1 }); return "accepted"; } catch (e) { return String(e.message); } }), /only the general manager/);
  await app.eval(() => { __T.S.user.name = "GM"; window.__mockGM = true; __T.render(); });
  await page.click('[data-act="payappr"]'); await page.click('[data-act="payappr"]'); await page.waitForTimeout(200);
  assert.match(await app.text(), /اعتمد المدير العام كشف/);
  await app.eval(() => { __T.S.user.name = "هشام"; window.__mockGM = false; __T.render(); });
  // the bank salaries need the bank receipt
  await page.click('[data-act="paygo"]'); await page.click('[data-act="paygo"]'); await page.waitForTimeout(300);
  assert.equal(await app.eval(() => Object.values(__T.S.cu).filter((x) => x.cat === "salary" && !x.salAdv).length), 0);
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
  await page.setInputFiles("#pay-rcpt", { name: "bank.png", mimeType: "image/png", buffer: png });
  // the receipt only suggests the charges; they count once accepted (or typed)
  await page.waitForSelector('[data-act="payfeeok"]', { timeout: 10000 });
  assert.equal(await page.inputValue("#pay-fee"), "");
  await page.click('[data-act="payfeeok"]');
  assert.equal(await page.inputValue("#pay-fee"), "52.5");
  assert.match(await page.textContent('[data-fee="total"]'), /6,052\.5/);
  await page.click('[data-act="paygo"]'); await page.click('[data-act="paygo"]'); await page.waitForTimeout(800);
  // one entry for the month's salaries (bank + cash) with the receipt; the bank's charges apart
  const mv = await app.eval(() => Object.values(__T.S.cu).filter((x) => x.cat === "salary" && !x.salAdv).map((x) => [x.salBatch, x.amount, !!x.fileId, x.salRows.map((r) => r.salMode).sort().join()]));
  // its amount is the sheet's «المرتبات»: 6,000 + 2,250 − carried 400; no separate deposit for the carried amount
  assert.deepEqual(mv, [["all", 7850, true, "bank,cash,cash"]]);
  assert.equal(await app.eval(() => Object.values(__T.S.cu).filter((x) => x.kind === "dep").length), 0);
  const rowsOf = await app.eval(() => Object.values(__T.S.cu).filter((x) => x.salRows).flatMap((x) => x.salRows.map((r) => [r.supplier, r.amount, r.salAdvDed, r.salAbsDed, r.salOther])).sort());
  assert.deepEqual(rowsOf, [["HESHAM", 6000, 0, 0, 0], ["abd alla jad", 900, 0, 800, 0], ["mohamed suliman", 1350, 300, 0, -50]]);
  // the bank's charges: their own movement, same receipt, outside the payroll and outside the VAT report
  const fees = await app.eval(() => Object.values(__T.S.cu).filter((x) => x.cat === "bank").map((x) => [x.amount, !!x.fileId, x.vatCo, /رسوم تحويل رواتب البنك/.test(x.supplier)]));
  assert.deepEqual(fees, [[52.5, true, "no", true]]);
  // sharing the receipt with the bank salaries does not mark either as a possible duplicate
  assert.equal(await app.eval(() => Object.values(__T.S.cu).filter((x) => x.fileId && __T.cuDupOf(x)).length), 0);
  // custody: advance 300 + cash 2250 + bank 6000 out (Hosham transfers the bank salaries himself), carried 400 in
  assert.equal(await app.eval(() => __T.holderBal("main")), -300 - 2250 - 6000 - 52.5 + 400);
  assert.deepEqual(await app.eval(() => __T.PS().payCarry), { emp: hes, amount: 400 });
  assert.notEqual(await app.eval(() => __T.salaryDue()), "2026-10");
  assert.match(await app.text(), /صُرفت مرتبات الشهر/);
  await app.eval(() => __T.makePayPdf("2026-10")); await app.eval((id) => __T.makeEmpPdf(id), moh);
  assert.ok((await app.eval(() => window.__pdfPages.length)) >= 2);
  assert.deepEqual(app.errors, []);
});

test("payroll: the company's October sheet is adopted in one tap, figures match the paper", async (t) => {
  const app = await openApp({ routes: libRoutes, init: () => { setTimeout(() => { window.__mockDB().custody = {}; }, 0); } });
  t.after(() => app.close()); const { page } = app;
  await page.clock.setFixedTime(new Date("2026-11-26T10:00:00+04:00"));
  await app.login("هشام", "1234");
  await app.page.waitForFunction(() => __T.S.payDb !== null, null, { timeout: 15000 });
  await page.click('[data-act="pplopen"]'); await page.waitForTimeout(300);
  await page.click('[data-act="payopen"]');
  await page.click('[data-act="paysheet"]'); await page.waitForTimeout(300);
  assert.equal(await app.eval(() => __T.PS().staff.length), 9);
  const num = async (k) => Number((await page.textContent(`[data-tot="${k}"]`)).replace(/[^\d.-]/g, ""));
  assert.equal(await num("gbank"), 7400); assert.equal(await num("gcash"), 10150);
  assert.equal(await num("all"), 7400 + 10150);
  assert.equal(await num("total"), 7400 + 10150 - 4000);
  // the sheet as on paper, and as Excel with formulas
  const html = await app.eval(() => __T.paySheetHtml("2026-10"));
  assert.match(html, /logo\.png/); assert.match(html, /17,550/); assert.match(html, /13,550/);
  const parts = await app.eval(() => __T.payXlsxParts("2026-10"));
  const sheet = parts.find((p) => p[0] === "xl/worksheets/sheet1.xml")[1];
  assert.match(sheet, /rightToLeft="1"/); assert.match(sheet, /<f>SUM\(J12:J18\)<\/f><v>10150<\/v>/); assert.match(sheet, /<v>13550<\/v>/);
  await app.eval(() => __T.makePayXlsx("2026-10"));
  assert.match(await app.eval(() => window.__lastFile && window.__lastFile.name), /\.xlsx$/);
  // an advance of 1,200 over 3 months, given in November: 400 from December, January, February; January postponed
  const vic = await app.eval(() => __T.PS().staff.find((e) => e.name === "VICTOR ASANTE").id);
  await app.eval(() => { __T.S.view = "adv"; __T.render(); });
  await page.selectOption("#adv-emp", vic); await page.fill("#adv-amt", "1200"); await page.click('[data-act="payadvn"][data-n="3"]');
  await page.click('[data-act="payadvnew"]'); await page.waitForTimeout(200);
  const adv = await app.eval(() => Object.values(__T.S.cu).find((x) => x.salAdv));
  assert.equal(adv.salMonth, "2026-12"); assert.equal(adv.salInstN, 3); assert.deepEqual(adv.salAmts, [400, 400, 400]);
  // postponed from the advances page: the next instalment (December) moves to the end
  await page.click('[data-act="payskip"]'); await page.waitForTimeout(200);
  assert.deepEqual(await app.eval((id) => Object.values(__T.S.cu).find((x) => x.salAdv && x.salEmp === id).salSkip, vic), ["2026-12"]);
  await app.eval(() => { __T.S.view = "pay"; __T.render(); });
  await page.selectOption("select[data-paym]", "2026-10");
  await app.eval(() => { __T.S.payM = "2026-12"; __T.render(); });
  assert.match(await page.textContent(`tr.payrow[data-emp="${vic}"] [data-adv]`), /^0/);
  await app.eval(() => { __T.S.payM = "2027-01"; __T.render(); });
  assert.match(await page.textContent(`tr.payrow[data-emp="${vic}"] [data-adv]`), /400/);
  assert.equal(await page.locator('[data-act="paysheet"]').count(), 0);
  assert.equal(await page.locator("table.paytbl tbody tr").count(), 9);
  // the month's figures survive closing the app (kept in settings)
  assert.equal(await app.eval(() => __T.PS().payDraft["2026-10"] && Object.keys(__T.PS().payDraft["2026-10"]).length), 4);
  await app.eval(() => __T.makePayPdf("2026-10"));
  assert.deepEqual(app.errors, []);
});

test("payroll: a month paid earlier as bank and cash entries is merged into one, charges kept apart", async (t) => {
  const app = await openApp({ routes: libRoutes, init: () => { setTimeout(() => { window.__mockDB().custody = {}; }, 0); } });
  t.after(() => app.close());
  await app.login("هشام", "1234");
  await app.page.waitForFunction(() => __T.S.payDb !== null, null, { timeout: 15000 });
  await app.eval(() => { const S = __T.S; __T.PS().staff = [{ id: "e1", name: "A", salary: 1000, mode: "bank" }, { id: "e2", name: "B", salary: 500, mode: "cash" }];
    const base = { kind: "exp", by: "هشام", holder: "main", hv: 2, target: "gen", cat: "salary", salMonth: "2026-10", ok: true, date: "2026-12-06", createdAt: Date.now() };
    const b = { ...base, id: "b1", pay: "bank", salBatch: "bank", amount: 1000, fileId: "r1", fileType: "image", salRows: [{ salEmp: "e1", supplier: "A", amount: 1000, salGross: 1000 }] };
    const c = { ...base, id: "c1", pay: "cash", salBatch: "cash", amount: 500, salRows: [{ salEmp: "e2", supplier: "B", amount: 500, salGross: 500 }] };
    const f = { ...base, id: "f1", cat: "bank", pay: "cash", amount: 27, bankFeeOf: "b1", fileId: "r1" };
    const d = { id: "d1", kind: "dep", by: "هشام", amount: 300, date: "2026-12-06", salCarry: 1, salMonth: "2026-10", salEmp: "e1", createdAt: Date.now() };
    for (const x of [b, c, f, d]) { S.cu[x.id] = x; __T.cuPut(x, true); }
    __T.payMergeBatches(); });
  const r = await app.eval(() => ({ sal: Object.values(__T.S.cu).filter((x) => x.cat === "salary").map((x) => [x.id, x.amount, x.salBatch, x.salRows.length, x.fileId]), fee: __T.S.cu.f1.bankFeeOf, bal: __T.holderBal("main") }));
  assert.deepEqual(r.sal, [["b1", 1200, "all", 2, "r1"]]);
  assert.equal(r.fee, "b1"); assert.equal(r.bal, -1500 - 27 + 300); // same balance as before the merge
  assert.equal(await app.eval(() => !!__T.S.cu.d1), false);
  assert.match(await app.eval(() => __T.S.cu.b1.desc), /1,500.*300.*1,200/);
  assert.deepEqual(app.errors, []);
});

test("payroll: a paid month still shows as paid after the staff list was re-entered (new ids, same names)", async (t) => {
  const app = await openApp({ routes: libRoutes, init: () => { setTimeout(() => { window.__mockDB().custody = {}; }, 0); } });
  t.after(() => app.close());
  await app.login("هشام", "1234");
  await app.page.waitForFunction(() => __T.S.payDb !== null, null, { timeout: 15000 });
  const r = await app.eval(() => { const S = __T.S; __T.PS().staff = [{ id: "new1", name: "abd alla jad", salary: 1300, allow: 400, mode: "cash", active: true }];
    const x = { id: "p1", kind: "exp", by: "هشام", holder: "main", hv: 2, target: "gen", cat: "salary", pay: "cash", salBatch: "all", salMonth: "2026-10", ok: true, date: "2026-12-06", amount: 900, createdAt: Date.now(), salCarryAmt: 0,
      salRows: [{ salEmp: "old1", salMode: "cash", supplier: "abd alla jad", amount: 900, salGross: 1300, salAllow: 400, salAbs: 14, salAbsDed: 800, salAdvDed: 0, salOther: 0 }] };
    S.cu.p1 = x; __T.cuPut(x, true); S.payM = "2026-10"; S.view = "pay"; __T.render();
    return { paid: !!document.querySelector("tr.payrow.paid"), net: document.querySelector("tr.payrow [data-net]").textContent }; });
  assert.equal(r.paid, true); assert.match(r.net, /900/);
  assert.deepEqual(app.errors, []);
});

test("payroll: each employee is saved as his own row, so another phone's changes are not overwritten", async (t) => {
  const app = await openApp({ routes: libRoutes, init: () => { setTimeout(() => { window.__mockDB().custody = {}; }, 0); } });
  t.after(() => app.close()); const { page } = app;
  await app.login("هشام", "1234");
  await app.page.waitForFunction(() => __T.S.payDb !== null, null, { timeout: 15000 });
  await page.click('[data-act="pplopen"]'); await page.waitForTimeout(200);
  await page.click('[data-act="payopen"]'); await page.waitForTimeout(200);
  for (const nm of ["A", "B"]) { await page.fill("#staff-new", nm); await page.fill("#staff-sal", "1000"); await page.click('[data-act="staffadd"]'); await page.waitForTimeout(200); }
  const [a, b] = await app.eval(() => __T.PS().staff.map((e) => e.id));
  // another phone changes B's salary on the server
  await app.eval((id) => { const row = window.__mockDB().payroll["staff:" + id]; row.data = { ...row.data, salary: 2000 }; }, b);
  await app.eval(() => { window.__log.length = 0; });
  // this phone changes A only
  await page.fill(`[data-staff="${a}"][data-sk="salary"]`, "1500"); await page.waitForTimeout(1200);
  const log = await app.eval(() => window.__log.filter((x) => /payroll/.test(x)));
  assert.deepEqual(log, [`upsert payroll staff:${a}`]);
  assert.equal(await app.eval((id) => window.__mockDB().payroll["staff:" + id].data.salary, b), 2000);
  assert.deepEqual(app.errors, []);
});

test("payroll: before payroll-setup.sql is run, it keeps working from the settings and says what to do", async (t) => {
  const app = await openApp({ routes: libRoutes, init: () => { window.__noPayroll = true; setTimeout(() => { window.__mockDB().custody = {}; }, 0); } });
  t.after(() => app.close()); const { page } = app;
  await app.login("هشام", "1234");
  await app.page.waitForFunction(() => __T.S.payDb !== null, null, { timeout: 15000 });
  await page.click('[data-act="pplopen"]'); await page.waitForTimeout(200);
  await page.click('[data-act="payopen"]'); await page.waitForTimeout(300);
  assert.match(await app.text(), /payroll-setup\.sql/);
  await page.fill("#staff-new", "A"); await page.fill("#staff-sal", "1000"); await page.click('[data-act="staffadd"]'); await page.waitForTimeout(300);
  assert.equal(await app.eval(() => __T.S.settings.staff.length), 1);
  assert.deepEqual(app.errors, []);
});

test("advances page: from the employees section, a new advance in 3 instalments, the schedule shown, listed with the next instalment", async (t) => {
  const app = await openApp({ routes: libRoutes, init: () => { setTimeout(() => { window.__mockDB().custody = {}; }, 0); } });
  t.after(() => app.close()); const { page } = app;
  await app.login("هشام", "1234");
  await app.page.waitForFunction(() => __T.S.payDb !== null, null, { timeout: 15000 });
  await page.click('[data-act="pplopen"]'); await page.waitForTimeout(200);
  await page.click('[data-act="payopen"]'); await page.waitForTimeout(200);
  await page.fill("#staff-new", "Ahmed"); await page.fill("#staff-sal", "3000"); await page.click('[data-act="staffadd"]'); await page.waitForTimeout(300);
  await page.click('[data-act="payback"]'); await page.waitForTimeout(200);
  assert.match(await page.locator('[data-act="payadvpg"]').innerText(), /لا سلف قائمة/);
  await page.click('[data-act="payadvpg"]'); await page.waitForTimeout(200);
  const id = await app.eval(() => __T.PS().staff[0].id);
  await page.selectOption("#adv-emp", id);
  await page.fill("#adv-amt", "1500");
  await page.click('[data-act="payadvn"][data-n="3"]');
  assert.equal(await page.inputValue("#adv-amt"), "1500", "the amount kept");
  assert.match(await page.locator("#adv-prev").innerText(), /500.*500.*500/s);
  assert.equal(await page.locator('[data-act="payadv"]').count(), 0, "the old advance button is gone");
  await page.click('[data-act="payadvnew"]'); await page.waitForTimeout(400);
  const x = await app.eval(() => Object.values(__T.S.cu).find((y) => y.salAdv));
  assert.equal(x.amount, 1500); assert.equal(x.salInstN, 3); assert.equal(x.salEmp, id);
  const row = await page.locator(".advrow").innerText();
  assert.match(row, /Ahmed/); assert.match(row, /1,500/); assert.match(row, /القادم.*500/s);
  assert.equal(await page.locator('.advdet [data-act="payskip"]').count(), 1, "opened after recording, with postpone");
  await page.click('[data-act="payadvback"]'); await page.waitForTimeout(200);
  assert.match(await page.locator('[data-act="payadvpg"]').innerText(), /1,500/);
  // whole dirhams, by a monthly amount, and one month edited by hand
  await page.click('[data-act="payadvpg"]'); await page.waitForTimeout(200);
  await page.selectOption("#adv-emp", id); await page.fill("#adv-amt", "100"); await page.click('[data-act="payadvn"][data-n="3"]');
  assert.match(await page.locator("#adv-prev").innerText(), /33 · .*33 · .*34/s, "whole dirhams, the last takes the rest");
  await page.click('[data-act="payadvby"][data-by="per"]');
  assert.equal(await page.inputValue("#adv-amt"), "100");
  await page.fill("#adv-per", "40");
  assert.match(await page.locator("#adv-prev").innerText(), /40 · .*40 · .*20/s);
  await page.fill("#adv-amt", "1000"); await page.fill("#adv-per", "300"); await page.click('[data-act="payadvnew"]'); await page.waitForTimeout(300);
  const y = await app.eval(() => Object.values(__T.S.cu).filter((z) => z.salAdv).sort((a, b) => b.createdAt - a.createdAt)[0]);
  assert.deepEqual(y.salAmts, [300, 300, 300, 100]); assert.equal(y.salInstN, 4);
  const k0 = await app.eval((i) => Object.keys(__T.advSched(__T.S.cu[i]))[0], y.id);
  await page.click(`[data-act="payadvedit"][data-id="${y.id}"][data-k="${k0}"]`);
  await page.fill("#adv-ed", "200"); await page.click('[data-act="payadvedok"]'); await page.waitForTimeout(300);
  assert.deepEqual(await app.eval((i) => __T.S.cu[i].salAmts, y.id), [200, 266, 266, 268], "the rest spread over the months after it");
  await page.click(`[data-act="payadvedit"][data-id="${y.id}"][data-k="${k0}"]`);
  await page.fill("#adv-ed", "5000"); await page.click('[data-act="payadvedok"]');
  assert.deepEqual(await app.eval((i) => __T.S.cu[i].salAmts, y.id), [200, 266, 266, 268], "more than the advance: refused");
  await app.eval((i) => { __T.S.armed = null; }, y.id);
  await page.click(`[data-act="payadvdel"][data-id="${y.id}"]`); await page.click(`[data-act="payadvdel"][data-id="${y.id}"]`); await page.waitForTimeout(300);
  await page.click('[data-act="payadvback"]'); await page.waitForTimeout(200);
  // entered by mistake: deleted with two taps while nothing was deducted
  await page.click('[data-act="payadvpg"]'); await page.waitForTimeout(200);
  await page.click('[data-act="payadvemp"]'); await page.waitForTimeout(200);
  await page.click('[data-act="payadvdel"]'); await page.waitForTimeout(100);
  assert.ok(await app.eval((i) => !!__T.S.cu[i], x.id), "first tap only arms");
  await page.click('[data-act="payadvdel"]'); await page.waitForTimeout(300);
  assert.equal(await app.eval((i) => !!__T.S.cu[i], x.id), false);
  assert.match(await app.text(), /لا سلف قائمة/);
  assert.deepEqual(app.errors, []);
});
