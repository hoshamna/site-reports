// The money and progress calculations, run inside the real built app.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { openApp } = require("../support/app");

test("calculations", async (t) => {
  const app = await openApp();
  t.after(() => app.close());

  await t.test("site totals, received and remaining", async () => {
    const c = await app.eval(() => __T.calc({ total: 100000, payments: [{ amount: 30000 }, { amount: "5000" }], purchases: [{ amount: 1200 }], items: [] }));
    assert.equal(c.total, 100000); assert.equal(c.received, 35000); assert.equal(c.remaining, 65000); assert.equal(c.spent, 1200);
  });

  await t.test("amounts: thousands separators and Arabic digits are read as meant, text after the number ignored", async () => {
    const r = await app.eval(() => ["1,200", "1,200.50", "12,345,678", "1 200", "١٬٢٠٠", "٣٥٠٫٥", "100.5 AED", "abc", "", null, 42, "-7"].map(__T.n));
    assert.deepEqual(r, [1200, 1200.5, 12345678, 1200, 1200, 350.5, 100.5, 0, 0, 0, 42, -7]);
  });

  await t.test("progress counts frame, glass and silicone per window", async () => {
    const c = await app.eval(() => __T.calc({ items: [{ qty: 4, fix: 4, glass: 2, sil: 0 }] }));
    assert.equal(c.windows, 4); assert.equal(c.pct, 50);
  });

  await t.test("costs and profit include labour, other costs and purchases", async () => {
    const r = await app.eval(() => __T.costs({ total: 50000, labor: [{ mode: "calc", workers: 2, days: 3, rate: 150 }, { mode: "amount", amount: 500 }], otherCosts: [{ amount: 250 }], purchases: [{ amount: 10000 }] }));
    assert.deepEqual([r.lab, r.oth, r.pur, r.cost, r.profit], [1400, 250, 10000, 11650, 38350]);
  });

  await t.test("payment schedule spreads received money in order", async () => {
    const sc = await app.eval(() => __T.schedule({ total: 100000, payments: [{ amount: 40000 }], items: [], schedule: [{ id: "a", pct: 30, trigger: "sign" }, { id: "b", pct: 70, trigger: "glass" }] }));
    assert.deepEqual(sc.map((m) => [m.amt, m.paid, m.left, m.st]), [[30000, 30000, 0, "paid"], [70000, 10000, 60000, "part"]]);
  });

  await t.test("supplier names match despite LLC/trading suffixes", async () => {
    assert.equal(await app.eval(() => __T.supMatch("Dreamland Trading LLC", "dreamland")), true);
    assert.equal(await app.eval(() => __T.supMatch("MIH Building Materials L.L.C", "MIH")), true);
    assert.equal(await app.eval(() => __T.supMatch("Emirates Glass", "Gulf Glass")), false);
  });

  await t.test("custody balance: deposits minus cash spending (whoever paid); credit, direct transfers and old person transfers excluded", async () => {
    await app.login("هشام", "1234");
    const r = await app.eval(() => {
      __T.S.cu = { d: { id: "d", kind: "dep", amount: 5000 }, e1: { id: "e1", kind: "exp", pay: "cash", amount: 300 }, e2: { id: "e2", kind: "exp", pay: "credit", amount: 900 },
        e3: { id: "e3", kind: "exp", pay: "gm", amount: 700 }, x: { id: "x", kind: "xfer", dir: "out", to: "أحمد", amount: 1000 }, e4: { id: "e4", kind: "exp", pay: "cash", holder: "أحمد", amount: 250 } };
      return { main: __T.holderBal("main"), ahmed: __T.holderBal("أحمد") };
    });
    assert.deepEqual(r, { main: 4450, ahmed: 0 });
  });
  assert.deepEqual(app.errors, []);
});

test("custody categories", async (t) => {
  const app = await openApp();
  t.after(() => app.close());
  await app.login("هشام", "1234");
  await t.test("salaries is a company expense category, recognised from the invoice text", async () => {
    const c = await app.eval(() => { const x = __T.cuCats().find((k) => k.k === "salary"); return x && { l: x.l, t: x.t, guess: __T.cuGuessCat("رواتب العمال لشهر أكتوبر"), guessEn: __T.cuGuessCat("October payroll") }; });
    assert.deepEqual(c, { l: "👔 المرتبات", t: "gen", guess: "salary", guessEn: "salary" });
  });
});

test("reading failures explain themselves", async (t) => {
  const app = await openApp();
  t.after(() => app.close());
  const why = (e) => app.eval((x) => __T.aiWhy(x), e);
  assert.match(await why({ code: "unavailable", message: "sign in" }), /لم يتعرّف على دخولك/);
  assert.match(await why({ code: "unavailable", message: "Your credit balance is too low to access the Anthropic API." }), /رصيد مفتاح Claude/);
  assert.match(await why({ code: "unavailable", message: "invalid x-api-key" }), /غير صالح/);
  assert.match(await why({ code: "unavailable", message: "network" }), /لا يوجد اتصال/);
  assert.match(await why({ code: "unavailable", message: "something odd" }), /something odd/);
});

test("one custody only: every cash invoice comes off the main custody, with no transfer question", async (t) => {
  const app = await openApp();
  t.after(() => app.close());
  await app.login("هشام", "1234");
  const r = await app.eval(() => {
    __T.S.cu = { d: { id: "d", kind: "dep", amount: 5000 }, x: { id: "x", kind: "xfer", dir: "out", to: "A", amount: 100 },
      i1: { id: "i1", kind: "exp", pay: "cash", holder: "A", by: "A", amount: 30 }, i2: { id: "i2", kind: "exp", pay: "cash", by: "A", amount: 90 } };
    return { main: __T.holderBal("main"), ask: __T.needsXfer(__T.S.cu.i1) || __T.needsXfer(__T.S.cu.i2) };
  });
  assert.deepEqual(r, { main: 4880, ask: false }, "5000 − 30 − 90; the old 100 transfer does not count");
});

test("vehicle spending: fuel, maintenance and other per car, for a period", async (t) => {
  const app = await openApp();
  t.after(() => app.close());
  await app.login("هشام", "1234");
  await app.page.clock.setFixedTime(new Date("2026-11-20T10:00:00+04:00"));
  const r = await app.eval(() => {
    __T.S.cu = {
      a: { id: "a", kind: "exp", target: "car:Mirage", cat: "fuel", pay: "cash", amount: 70, date: "2026-11-03" },
      b: { id: "b", kind: "exp", target: "car:Mirage", cat: "carfix", pay: "credit", amount: 300, date: "2026-11-10" },
      c: { id: "c", kind: "exp", target: "car:Victor", cat: "fuel", pay: "cash", amount: 50, date: "2026-11-04" },
      d: { id: "d", kind: "exp", target: "car:Victor", cat: "fuel", pay: "cash", amount: 40, date: "2026-10-28" },
      e: { id: "e", kind: "exp", target: "s1", cat: "glass", pay: "cash", amount: 999, date: "2026-11-05" } };
    const nov = __T.carSpend("2026-11-01", "2026-11-30"); const all = __T.carSpend("", "");
    return { nov: nov.filter((x) => x.count).map((x) => [x.n, x.fuel, x.fix, x.other, x.total, x.count]), victorAll: all.find((x) => x.n === "Victor").fuel };
  });
  assert.deepEqual(r.nov, [["Mirage", 70, 300, 0, 370, 2], ["Victor", 50, 0, 0, 50, 1]]);
  assert.equal(r.victorAll, 90, "all periods include October");
  await app.eval(() => { __T.S.view = "cust"; __T.S.carOpen = true; __T.S.cuSec = "car"; __T.render(); });
  assert.match(await app.text(), /مصروف السيارات/);
  await app.page.click('[data-act="cucarshow"][data-k="Mirage"]');
  assert.equal(await app.page.locator(".cuent").count(), 2, "only Mirage's invoices listed");
});

test("instalments: the app gives the schedule the server also checks against (tests/fixtures/advance-schedule.json)", async (t) => {
  const app = await openApp(); t.after(() => app.close());
  await app.login("هشام", "1234");
  const cases = JSON.parse(require("fs").readFileSync(require("path").join(__dirname, "../fixtures/advance-schedule.json"), "utf8"));
  const bad = await app.eval((C) => C.filter((c) => (__T.advSched(c.x)[c.m] || 0) !== c.due).length, cases);
  assert.equal(bad, 0, "change both the app (advSched) and the server (adv_due), then rebuild the fixture");
});
