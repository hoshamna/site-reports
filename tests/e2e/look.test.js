// The Nov 2026 look: bottom bar, settings screen, theme, site filter and search, English with no Arabic left.
const test = require("node:test");
const assert = require("node:assert");
const { openApp } = require("../support/app");

const arabicLeft = (page) => page.evaluate(() => {
  const out = []; const w = document.createTreeWalker(document.getElementById("app"), NodeFilter.SHOW_TEXT); let x;
  while ((x = w.nextNode())) if (/[؀-ۿ]/.test(x.nodeValue) && !x.parentElement.closest(".u,textarea")) out.push(x.nodeValue.trim());
  return out;
});

test("bottom bar, settings, theme, filters and search", async (t) => {
  const app = await openApp({ init: () => { setTimeout(() => { const D = window.__mockDB();
    D.sites.s2 = { id: "s2", data: { id: "s2", name: "باب فيلا العين", engineer: "م. سالم", status: "منتهي", items: [{ id: "d1", name: "أبواب", qty: 2, fix: 2, glass: 2, sil: 2 }], issues: [], photos: [] } }; }, 0); } });
  t.after(() => app.close());
  const { page } = app;
  await app.login("هشام", "1234");
  assert.ok(await page.isVisible(".bnav"), "bottom bar on the home screen");
  assert.equal(await page.locator(".scard").count(), 2);
  assert.ok(await page.isVisible('.scard[data-id="s2"] .sthumb.jt-door'), "a doors-only job shows the door icon");

  await page.click('[data-act="sfilt"][data-k="done"]');
  assert.deepEqual(await page.$$eval(".scard", (c) => c.map((x) => x.dataset.id)), ["s2"], "filter shows finished sites only");
  await page.click('[data-act="sfilt"][data-k="all"]');
  await page.fill("#site-q", "سالم");
  assert.deepEqual(await page.$$eval(".scard:not([hidden])", (c) => c.map((x) => x.dataset.id)), ["s2"], "search matches the engineer");
  // a late redraw (data arriving) can replace the search box while it is filled: type again until the app has it
  for (let i = 0; i < 5; i++) {
    await page.fill("#site-q", "zzz");
    if (await page.waitForFunction(() => __T.S.q === "zzz", null, { timeout: 1000 }).then(() => true, () => false)) break;
  }
  await page.waitForSelector(".qmiss", { state: "visible", timeout: 5000 }); assert.ok(await page.isVisible(".qmiss"), "nothing found message");
  await page.fill("#site-q", "");

  await page.click('[data-act="navset"]');
  assert.match(await app.text(), /النسخ الاحتياطي/);
  assert.match(await app.text(), /المستخدمون والصلاحيات/);
  await page.click('[data-act="theme"][data-k="dark"]');
  assert.equal(await page.evaluate(() => document.documentElement.getAttribute("data-theme")), "dark");
  await page.click('[data-act="theme"][data-k="auto"]');
  assert.equal(await page.evaluate(() => document.documentElement.hasAttribute("data-theme")), false);

  await page.click('[data-act="navlist"]');
  await app.openSite("s1");
  assert.ok(!(await page.isVisible(".bnav")), "no bottom bar inside a site");
  assert.equal(await page.locator('.qgrid [data-act="repopen"]').count(), 0, "reports button is only in the header");
  await page.click('[data-act="back"]');

  await page.click('[data-act="lang"]');
  assert.deepEqual(await arabicLeft(page), [], "home in English has no Arabic");
  await page.click('[data-act="navset"]');
  assert.deepEqual(await arabicLeft(page), [], "settings in English has no Arabic");
  await page.click('[data-act="navlist"]');
  await app.openSite("s1");
  assert.deepEqual(await arabicLeft(page), [], "site in English has no Arabic");
  assert.deepEqual(app.errors, []);
});

test("old person-custody transfers: shown once with a delete button, then gone", async (t) => {
  const app = await openApp({ init: () => { setTimeout(() => { const D = window.__mockDB();
    D.custody.x1 = { id: "x1", created_by: null, data: { id: "x1", kind: "xfer", dir: "out", to: "أحمد", amount: 100, date: "2026-11-02", by: "هشام" } };
    D.custody.e1 = { id: "e1", created_by: null, data: { id: "e1", kind: "exp", holder: "أحمد", by: "أحمد", target: "gen", amount: 40, pay: "cash", date: "2026-11-03", supplier: "ADNOC" } }; }, 0); } });
  t.after(() => app.close());
  const { page } = app;
  await app.login("هشام", "1234");
  await page.click('[data-act="cuopen"]'); await page.waitForTimeout(300);
  assert.equal(await app.eval(() => __T.holderBal("main")), 4960, // the test data starts with a 5000 deposit
    "the invoice comes off the main custody; the transfer does not count");
  assert.ok(!(await app.text()).includes("العُهد"), "no per-person custody panel");
  assert.equal(await page.locator('[data-act="cuxfer"]').count(), 0, "no transfer-to-a-person button");
  await page.click('[data-act="cusec"][data-k="old"]'); await page.click('[data-act="cuxferdel"]'); await page.click('[data-act="cuxferdel"]'); await page.waitForTimeout(600);
  assert.equal(await app.eval(() => Object.values(__T.S.cu).filter((x) => x.kind === "xfer").length), 0);
  assert.ok(!(await app.db()).custody.x1, "deleted on the server too");
  assert.equal(await page.locator('[data-act="cuxferdel"]').count(), 0, "the notice goes away");
  assert.deepEqual(app.errors, []);
});
