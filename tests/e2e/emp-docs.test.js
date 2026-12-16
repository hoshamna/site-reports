// Employee documents: dates, colours, renewal, statement; the documents and payroll rights given person by person.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { openApp, libRoutes } = require("../support/app");
const day = (k) => new Date(Date.now() + 4 * 3600e3 + k * 864e5).toISOString().slice(0, 10);

test("documents: a person's dates, colours by days left, renewal kept in the record, statement PDF", async (t) => {
  const app = await openApp({ routes: libRoutes }); t.after(() => app.close()); const { page } = app;
  await app.login("هشام", "1234");
  await page.waitForSelector('[data-act="edopen"]', { timeout: 15000 });
  await page.click('[data-act="edopen"]');
  await page.fill("#ed-new", "Yousif"); await page.click('[data-act="edadd"]');
  await page.fill('[data-edd="res.issue"]', day(-700));
  await page.fill('[data-edd="res.exp"]', day(10)); await page.dispatchEvent('[data-edd="res.exp"]', "change");
  await page.fill('[data-edd="pass.exp"]', day(45)); await page.dispatchEvent('[data-edd="pass.exp"]', "change");
  await page.waitForTimeout(900);
  const id = await app.eval(() => __T.S.edCur);
  const saved = await page.evaluate((i) => window.__mockDB().emp_docs[i].data, id);
  assert.equal(saved.docs.res.exp, day(10)); assert.equal(saved.name, "Yousif");
  assert.match(await page.locator("#app").innerText(), /بعد 10 يوماً/);
  await page.click('[data-act="edrenew"][data-k="res"]'); await page.waitForTimeout(900);
  const r2 = await page.evaluate((i) => window.__mockDB().emp_docs[i].data.docs.res, id);
  assert.equal(r2.exp, undefined); assert.equal(r2.hist[0].exp, day(10), "the old dates go to the record");
  await page.click('[data-act="edlist"]');
  const txt = await page.locator("#app").innerText();
  assert.match(txt, /Yousif/);
  await page.evaluate(() => { window.__rep = null; const r = document.getElementById("report"); const o = new MutationObserver(() => { if (r.innerHTML.includes("كشف وثائق الموظفين")) { window.__rep = r.innerText; o.disconnect(); } }); o.observe(r, { childList: true, subtree: true }); });
  await page.click('[data-act="edstmt"]');
  await page.waitForFunction(() => window.__rep && !__T.S.busy, null, { timeout: 60000 });
  const rep = await page.evaluate(() => window.__rep);
  assert.match(rep, /Yousif/); assert.match(rep, /الجواز/); assert.match(rep, /45/);
  assert.deepEqual(app.errors, []);
});

test("rights: Hesham ticks the documents right for an engineer; he then sees the documents but not the payroll", async (t) => {
  const app = await openApp(); t.after(() => app.close()); const { page } = app;
  await app.login("هشام", "1234");
  await app.addUser("محمد", "eng", "1111");
  await page.evaluate(() => { const D = window.__mockDB(); D.emp_docs = { e1: { id: "e1", data: { name: "Ali", docs: { res: { exp: "2000-01-01" } } } } }; });
  const u = (await app.eval(() => __T.users())).find((x) => x.name === "محمد");
  await app.eval(() => { __T.S.view = "settings"; __T.S.usersOpen = true; __T.render(); });
  const box = page.locator(`[data-auperm="${u.id}"][data-k="permDocs"]`);
  assert.equal(await box.isDisabled(), false);
  await box.check(); await page.waitForTimeout(800);
  assert.equal(await page.evaluate((i) => window.__mockDB().profiles[i].data.permDocs, u.id), true);
  assert.equal(await page.evaluate((i) => !!window.__mockDB().profiles[i].data.permPay, u.id), false);
  await app.logout();
  await app.login("محمد", "1111");
  await app.setPin("2222");
  await page.waitForSelector('[data-act="edopen"]', { timeout: 15000 });
  assert.match(await page.locator('[data-act="edopen"]').innerText(), /تحتاج تجديداً\s*1/);
  assert.equal(await page.locator('[data-act="payopen"]').count(), 0, "no payroll without its right");
  await page.click('[data-act="edopen"]');
  assert.match(await page.locator("#app").innerText(), /Ali/);
  assert.deepEqual(app.errors, []);
});
