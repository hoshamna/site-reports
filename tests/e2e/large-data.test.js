// The server answers at most 1000 rows at a time without saying there are more: the app must read every page,
// or balances go wrong silently once the custody passes a thousand entries (Dec 2026 review).
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { openApp } = require("../support/app");

test("more than 1000 custody entries: all are read, page by page, and the balance counts them all", async (t) => {
  const app = await openApp(); t.after(() => app.close());
  await app.login("هشام", "1234");
  await app.page.waitForFunction(() => __T.S.cuLoaded, null, { timeout: 15000 });
  const before = await app.eval(() => __T.cuCalc().mainBal);
  await app.eval(() => {
    const D = window.__mockDB();
    for (let i = 0; i < 1500; i++) {
      const id = "bulk" + String(i).padStart(4, "0");
      D.custody[id] = { id, data: { id, kind: "dep", amount: 1, date: "2026-11-02", by: "هشام" }, created_by: null };
    }
    window.__selects = {};
    window.dispatchEvent(new Event("online")); // the connection came back: everything is read again
  });
  await app.page.waitForFunction(() => Object.keys(__T.S.cu).length >= 1501, null, { timeout: 15000 });
  assert.equal(await app.eval(() => Object.keys(__T.S.cu).length), 1501, "every entry is in, not just the first 1000");
  assert.equal(await app.eval(() => __T.cuCalc().mainBal), before + 1500, "the balance counts all of them");
  assert.ok((await app.eval(() => window.__selects.custody)) >= 2, "read in more than one page");
  assert.deepEqual(app.errors, []);
});
