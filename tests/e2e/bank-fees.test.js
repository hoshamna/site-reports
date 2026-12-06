// A deposit notice that shows bank charges taken off on receipt: the deposit is the full amount, the charges their own expense.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { openApp, libRoutes } = require("../support/app");

test("deposit: bank charges on the notice become their own expense", async (t) => {
  const app = await openApp({ routes: libRoutes, init: () => { setTimeout(() => { window.__mockDB().custody = {}; }, 0);
    const of = window.fetch; window.fetch = async (url, init) => String(url).includes("/functions/v1/read-doc")
      ? new Response(JSON.stringify({ text: JSON.stringify({ type: "transfer", amount: 10000, net: 9973.75, fee: 0, total: 0, date: "2026-12-01", bank: "Al Maryah" }) }), { status: 200, headers: { "content-type": "application/json" } })
      : of(url, init); } });
  t.after(() => app.close());
  await app.login("هشام", "1234");
  await app.eval(async () => { const x = { id: "d1", kind: "dep", by: "هشام", amount: 0, date: "2026-12-01", desc: "", fileId: "f1", fileType: "image", createdAt: Date.now() };
    __T.S.cu.d1 = x; __T.cuPut(x, true);
    const c = document.createElement("canvas"); c.width = 20; c.height = 20; const b = await new Promise((r) => c.toBlob(r, "image/png"));
    await __T.cuReadDep("d1", new File([b], "n.png", { type: "image/png" })); });
  const r = await app.eval(() => ({ dep: __T.S.cu.d1.amount, fees: Object.values(__T.S.cu).filter((x) => x.cat === "bank").map((x) => [x.amount, x.bankFeeOf, x.fileId]), bal: __T.holderBal("main") }));
  assert.equal(r.dep, 10000);
  assert.deepEqual(r.fees, [[26.25, "d1", "f1"]]);
  assert.equal(r.bal, 10000 - 26.25);
  // reading again does not add the charges twice
  await app.eval(async () => { const c = document.createElement("canvas"); c.width = 20; c.height = 20; const b = await new Promise((r) => c.toBlob(r, "image/png")); await __T.cuReadDep("d1", new File([b], "n.png", { type: "image/png" })); });
  assert.equal(await app.eval(() => Object.values(__T.S.cu).filter((x) => x.cat === "bank").length), 1);
  assert.deepEqual(app.errors, []);
});
