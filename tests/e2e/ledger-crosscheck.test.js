// Phase 1 of moving the money figures to the server: the server computes supplier balances, each month's payroll
// totals and each quarter's VAT with the app's own rules (ledger-setup.sql). The same dataset (fixtures/ledger.json)
// is computed here by the app and in tests/sql/checks.sql by the database; both must give the figures in «expect».
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { openApp } = require("../support/app");
const FX = JSON.parse(fs.readFileSync(path.join(__dirname, "../fixtures/ledger.json"), "utf8"));

async function appFigures(app) {
  return app.eval((fx) => {
    const S = __T.S;
    S.settings = { ...S.settings, ...fx.settings };
    S.cu = JSON.parse(JSON.stringify(fx.custody));
    S.docs = JSON.parse(JSON.stringify(fx.docs));
    S.sites = Object.fromEntries(Object.entries(fx.sites).map(([id, p]) => [id, { id, ...p, ...(fx.site_fin[id] || {}) }]));
    const P = { staff: [], payDraft: {}, payCarry: null, payAsk: {}, payAppr: {} };
    Object.entries(fx.payroll).forEach(([id, v]) => {
      v = JSON.parse(JSON.stringify(v));
      if (id.startsWith("staff:")) P.staff.push(v);
      else if (id.startsWith("draft:")) P.payDraft[id.slice(6)] = v;
      else if (id === "carry") P.payCarry = v;
    });
    P.staff.sort((a, b) => a.ord - b.ord).forEach((e) => delete e.ord);
    S.payDb = true;
    S.payStore = P;
    const r2 = (v) => Math.round(v * 100) / 100;
    const sup = {};
    __T.cuSuppliers().forEach((s) => { if (Math.abs(s.bal) > 0.001) sup[s.key] = r2(s.bal); });
    const pay = {};
    fx.months.forEach((m) => { const T = __T.payTotals(m); pay[m] = { bank: T.bankT, cash: T.cashT, all: T.allT, carry: r2(T.carry), total: T.total }; });
    const d = __T.vatData(fx.quarter);
    const vat = { sNet: d.sNet, sVat: d.sVat, sGross: d.sGross, pNet: d.pNet, pVat: d.pVat, pGross: d.pGross };
    const R = __T.siteReport(fx.srep.from, fx.srep.to);
    const srep = { recvP: R.recvP, spentP: R.spentP, sites: Object.fromEntries(R.sites.map(({ id, ...x }) => [id, x])) };
    return { suppliers: sup, payroll: pay, vat, srep };
  }, FX);
}

test("suppliers, payroll and VAT: the app's figures on the shared dataset are the expected ones", async (t) => {
  const app = await openApp(); t.after(() => app.close());
  const got = await appFigures(app);
  if (process.env.PRINT_LEDGER) console.log(JSON.stringify(got));
  assert.deepEqual(got, FX.expect);
});
