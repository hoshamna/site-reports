// What the phone shows must be what the server saved (Dec 2026: the balance check found phones showing other figures).
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { openApp } = require("../support/app");

test("a change the server refuses is undone on the phone, so the balance stays the server's", async (t) => {
  const app = await openApp(); t.after(() => app.close());
  await app.login("هشام", "1234");
  await app.page.waitForFunction(() => __T.S.cuLoaded && __T.S.cu.c1, null, { timeout: 15000 });
  const before = await app.eval(() => __T.holderBal("main"));
  await app.eval(() => {
    window.__refuse = { c1: "locked: only Hesham or GM can change a saved invoice" };
    __T.cuPut({ ...__T.S.cu.c1, amount: 9000 }, true);
  });
  await app.page.waitForFunction(() => __T.S.cu.c1.amount === 5000, null, { timeout: 10000 });
  assert.equal(await app.eval(() => __T.holderBal("main")), before, "back to the saved amount");
  assert.match(await app.toast(), /تعديلها لهشام وGM فقط/);
});

test("a change made on another phone whose clock is behind still replaces this phone's older copy", async (t) => {
  const app = await openApp(); t.after(() => app.close());
  await app.login("هشام", "1234");
  await app.page.waitForFunction(() => __T.S.cuLoaded && __T.S.cu.c1, null, { timeout: 15000 });
  await app.eval(() => {
    // this phone saved c1 a while ago, with its clock an hour ahead
    __T.S.cu.c1 = { ...__T.S.cu.c1, amount: 4000, updatedAt: Date.now() + 3600e3 };
    // another phone changes it later, with a clock behind
    const D = window.__mockDB(); D.custody.c1.data = { ...D.custody.c1.data, amount: 4500, updatedAt: Date.now() - 60e3 };
    window.dispatchEvent(new Event("online"));
  });
  await app.page.waitForFunction(() => __T.S.cu.c1.amount === 4500, null, { timeout: 10000 });
  assert.equal(await app.eval(() => __T.S.cu.c1.amount), 4500);
  assert.deepEqual(app.errors, []);
});
