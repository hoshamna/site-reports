// Sign-in through the accounts function: 5 wrong PINs lock the account 15 minutes; full-access accounts move to 6 digits;
// while the server still has the older function, the app signs in the old way.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { openApp } = require("../support/app");

test("login: wrong PINs count down, then the account is locked", async (t) => {
  const app = await openApp(); t.after(() => app.close()); const { page } = app;
  // the first sign-in moves هشام from the old PIN store to an account; then the wrong PINs
  await app.login("هشام", "1234"); await page.click('[data-act="aulogoutask"]'); await page.click('[data-act="aulogout"]'); await page.waitForTimeout(600);
  const pick = async (pin) => { await page.evaluate(() => document.querySelectorAll(".toast").forEach((x) => x.setAttribute("data-old", "1")));
    if (await page.locator('button.userbtn:has-text("هشام")').count()) { await page.click('button.userbtn:has-text("هشام")'); await page.waitForSelector("#au-pin"); }
    await page.fill("#au-pin", pin); await page.click('[data-act="aulogin"]');
    await page.waitForSelector(".toast:not([data-old])", { timeout: 15000 }); return page.$eval(".toast:not([data-old])", (e) => e.textContent); };
  for (let i = 1; i <= 4; i++) assert.match(await pick("0000"), new RegExp(`بقيت ${5 - i}`));
  assert.match(await pick("0000"), /مقفل حتى/);
  assert.match(await pick("1234"), /مقفل حتى/);            // even the right PIN waits until the lock ends
  assert.equal(await app.eval(() => !!__T.S.user), false);
  assert.deepEqual(app.errors, []);
});

test("login: a full-access account with a 4-digit PIN is asked for 6 digits", async (t) => {
  const app = await openApp({ init: () => { window.__weakPinCheck = true; } }); t.after(() => app.close()); const { page } = app;
  await app.login("هشام", "1234");
  assert.match(await app.text(), /6 أرقام/);
  await page.fill("#au-new1", "4321"); await page.fill("#au-new2", "4321"); await page.click('[data-act="aupinset"]');
  assert.match(await app.toast(), /6 أرقام/);
  await app.setPin("135790");
  await page.waitForFunction(() => __T.S.pinWeak === false, null, { timeout: 15000 });
  assert.equal(await page.locator("#au-new1").count(), 0, "back in the app");
  assert.deepEqual(app.errors, []);
});

test("login: with the older accounts function on the server, the app still signs in", async (t) => {
  const app = await openApp({ init: () => { window.__oldAccountsFn = true; } }); t.after(() => app.close());
  await app.login("هشام", "1234");
  assert.equal(await app.eval(() => __T.S.user && __T.S.user.name), "هشام");
  assert.deepEqual(app.errors, []);
});
