// Delivery notes (snags): closed only with a photo after the repair; a report with before and after photos.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { openApp, libRoutes } = require("../support/app");

test("snags: counted apart, closed only with an after photo, report with before and after", async (t) => {
  const app = await openApp({ routes: libRoutes }); t.after(() => app.close()); const { page } = app;
  await app.login("هشام", "1234");
  await app.openSite("s1");
  await app.eval(() => { __T.S.sites.s1.issues = [{ id: "i0", date: "2026-12-01", text: "late glass", status: "open" }]; __T.S.tab = "issues"; __T.render(); });
  await page.click('[data-act="newsnag"]'); await page.waitForTimeout(200);
  await page.fill('[data-is="0.text"]', "خدش في زجاج W-07");
  await page.fill('[data-is="0.loc"]', "الطابق الأول"); await page.evaluate(() => document.activeElement.blur());
  await page.waitForTimeout(500);
  assert.match(await page.locator(".notice").innerText(), /ملاحظات التسليم: 1 مفتوحة \/ 0 مقفلة/);
  await page.selectOption('[data-is="0.status"]', "done"); await page.waitForTimeout(500);
  assert.equal(await app.eval(() => __T.S.sites.s1.issues[0].status), "open", "no after photo: stays open");
  await app.eval(() => { const x = __T.S.sites.s1.issues[0]; x.fileId = "img1"; x.afterId = "img1"; __T.render(); });
  await page.selectOption('[data-is="0.status"]', "done"); await page.waitForTimeout(600);
  const x = await app.eval(() => __T.S.sites.s1.issues[0]);
  assert.equal(x.status, "done"); assert.ok(x.doneDate);
  assert.match(await page.locator(".notice").innerText(), /0 مفتوحة \/ 1 مقفلة[\s\S]*جاهز للتسليم/);
  await page.click('[data-act="issf"][data-k="issue"]');
  assert.equal(await page.locator(".entry").count(), 1, "filter: the technical issue only");
  await page.click('[data-act="issf"][data-k="all"]');
  await page.evaluate(() => { const r = document.getElementById("report"); new MutationObserver(() => { if (r.innerHTML.includes("بعد الإصلاح")) window.__snag = r.innerText; }).observe(r, { childList: true, subtree: true }); });
  await page.click('[data-act="pdf"][data-kind="snag"]');
  await page.waitForFunction(() => window.__snag && !__T.S.busy, null, { timeout: 60000 });
  const rep = await page.evaluate(() => window.__snag);
  assert.match(rep, /تقرير ملاحظات التسليم/); assert.match(rep, /خدش في زجاج W-07/); assert.match(rep, /مقفلة\s*1\s*من\s*1/); assert.doesNotMatch(rep, /late glass/);
  assert.deepEqual(app.errors, []);
});
