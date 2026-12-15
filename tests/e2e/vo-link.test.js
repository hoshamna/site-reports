// An extra awaiting approval gets a link the client opens without signing in; the page shows the extra and sends the answer.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const { chromium } = require("playwright");
const { openApp } = require("../support/app");

test("extras: an approval link is made for an extra awaiting approval and shared", async (t) => {
  const app = await openApp(); t.after(() => app.close()); const { page } = app;
  await app.login("هشام", "1234");
  await app.openSite("s1");
  await page.evaluate(() => { navigator.share = async (d) => { window.__shared = d; }; });
  await app.eval(() => { const s = __T.S.sites.s1; s.extras = [{ id: "e1", desc: "باب إضافي", gross: 2100, status: "wait" }, { id: "e2", desc: "x", gross: 5, status: "ok" }]; __T.S.tab = "money"; __T.render(); });
  assert.equal(await page.locator('[data-act="volink"]').count(), 1, "only the extra awaiting approval offers a link");
  await page.click('[data-act="volink"]');
  await page.waitForFunction(() => window.__shared, null, { timeout: 15000 });
  const sh = await page.evaluate(() => window.__shared);
  assert.match(sh.url, /\/vo\.html#t=(a1b2){16}$/);
  assert.match(sh.text, /باب إضافي/);
  assert.deepEqual(await page.evaluate(() => window.__voCreated), { p_site: "s1", p_extra: "e1" });
  await app.eval(() => { const x = __T.S.sites.s1.extras[0]; Object.assign(x, { status: "ok", clientAns: "ok", clientBy: "Ali", clientAt: "2026-12-16 10:00" }); __T.render(); });
  assert.match(await page.locator(".entry.extra").first().innerText(), /اعتمدها العميل: Ali/);
  assert.equal(await page.locator('[data-act="volink"]').count(), 0);
  assert.deepEqual(app.errors, []);
});

test("client page: shows the extra, needs a name, sends the answer once", async (t) => {
  const b = await chromium.launch(); t.after(() => b.close());
  const page = await b.newPage();
  const errors = []; page.on("pageerror", (e) => errors.push(String(e)));
  const calls = [];
  let answered = null;
  await page.route("**/rest/v1/rpc/**", async (r) => {
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "POST, OPTIONS" };
    if (r.request().method() === "OPTIONS") return r.fulfill({ status: 204, headers: cors });
    const name = r.request().url().split("/").pop(), body = JSON.parse(r.request().postData() || "{}");
    calls.push([name, body, r.request().headers().apikey]);
    const d = { site: "فيلا جبل علي", client: "ACME LLC", desc: "باب إضافي", gross: 2100, vat: true, ref: "VO-01", date: "2026-12-15", work: "Windows", answer: answered, by: answered ? body.p_name : null, at: answered ? "2026-12-16 10:00" : null };
    if (name === "vo_answer") { answered = body.p_ok ? "ok" : "no"; Object.assign(d, { answer: answered, by: body.p_name, at: "2026-12-16 10:00" }); }
    await r.fulfill({ status: 200, headers: cors, contentType: "application/json", body: JSON.stringify(body.p_token === "x".repeat(64) ? d : null) });
  });
  await page.goto("file://" + path.resolve(__dirname, "../../app/vo.html") + "#t=" + "x".repeat(64));
  await page.waitForSelector("h1");
  const txt = await page.locator("main").innerText();
  assert.match(txt, /VO-01/); assert.match(txt, /باب إضافي/); assert.match(txt, /2,100\.00/); assert.match(txt, /2,000\.00/); assert.match(txt, /Windows/);
  await page.click("button.ok");
  assert.match(await page.locator(".err").innerText(), /اكتب اسمك/);
  assert.equal(calls.filter((c) => c[0] === "vo_answer").length, 0, "no name, nothing sent");
  await page.fill("input", "Ali Hassan");
  await page.click("button.ok");
  await page.waitForSelector(".done.ok");
  assert.match(await page.locator(".done").innerText(), /تم الاعتماد[\s\S]*Ali Hassan/);
  const ans = calls.find((c) => c[0] === "vo_answer");
  assert.deepEqual(ans[1], { p_token: "x".repeat(64), p_ok: true, p_name: "Ali Hassan" });
  assert.ok(ans[2] && ans[2].startsWith("sb_publishable_"), "the public key only");
  await page.goto("about:blank");
  await page.goto("file://" + path.resolve(__dirname, "../../app/vo.html") + "#t=" + "y".repeat(64));
  await page.waitForSelector(".err");
  assert.match(await page.locator(".err").innerText(), /الرابط غير صحيح/);
  assert.deepEqual(errors, []);
});

test("submittals: a late reply is flagged; a rejected one goes back as the next revision", async (t) => {
  const app = await openApp(); t.after(() => app.close()); const { page } = app;
  await app.login("هشام", "1234");
  await app.openSite("s1");
  await app.eval(() => { __T.S.tab = "subs"; __T.render(); });
  await page.click('[data-act="addsub"]'); await page.waitForTimeout(200);
  await page.fill('[data-sb="0.title"]', "شوب درويننق النوافذ");
  await page.selectOption('[data-sb="0.status"]', "sub"); await page.waitForTimeout(500);
  assert.equal(await app.eval(() => __T.S.sites.s1.subs[0].code), "SD-01");
  assert.ok(await app.eval(() => !!__T.S.sites.s1.subs[0].subDate), "sent today when marked with the consultant");
  assert.equal(await page.locator(".notice:has-text('تأخر')").count(), 0);
  await app.eval(() => { const d = new Date(Date.now() - 10 * 864e5); __T.S.sites.s1.subs[0].subDate = d.toISOString().slice(0, 10); __T.render(); });
  assert.equal(await page.locator(".notice:has-text('تأخر رد الاستشاري')").count(), 1, "late after 7 days");
  assert.equal(await page.locator('[data-tab="subs"] .tdot').count(), 1);
  await page.selectOption('[data-sb="0.status"]', "rej"); await page.waitForTimeout(500);
  await page.click('[data-act="subrev"]'); await page.waitForTimeout(300);
  const x = await app.eval(() => __T.S.sites.s1.subs[0]);
  assert.equal(x.rev, 1); assert.equal(x.status, "prep", "the new revision waits to be sent"); assert.equal(x.hist.length, 1); assert.equal(x.hist[0].status, "rej");
  assert.deepEqual(app.errors, []);
});

test("submittals: sent to the consultant by link; marked as with the consultant", async (t) => {
  const app = await openApp(); t.after(() => app.close()); const { page } = app;
  await app.login("هشام", "1234");
  await app.openSite("s1");
  await page.evaluate(() => { navigator.share = async (d) => { window.__shared = d; }; });
  await app.eval(() => { const s = __T.S.sites.s1; s.subs = [{ id: "u1", code: "SD-02", title: "Handrail", rev: 1, status: "prep" }]; __T.S.tab = "subs"; __T.render(); });
  await page.click('[data-act="sublink"]');
  await page.waitForFunction(() => window.__shared, null, { timeout: 15000 });
  const sh = await page.evaluate(() => window.__shared);
  assert.match(sh.url, /\/sub\.html#t=(c3d4){16}$/);
  assert.deepEqual(await page.evaluate(() => window.__subCreated), { p_site: "s1", p_sub: "u1" });
  const x = await app.eval(() => __T.S.sites.s1.subs[0]);
  assert.equal(x.status, "sub"); assert.ok(x.subDate);
  await app.eval(() => { Object.assign(__T.S.sites.s1.subs[0], { status: "okc", revCode: "B", reviewer: "Eng. Omar", replyDate: "2026-12-16", replyFileId: "f9", viaLink: true }); __T.render(); });
  const txt = await page.locator(".entry.sub").innerText();
  assert.match(txt, /رد الاستشاري \(B\): Eng\. Omar/); assert.match(txt, /ملف الاستشاري/);
  assert.equal(await page.locator('[data-act="sublink"]').count(), 0, "answered: no link to send");
  assert.deepEqual(app.errors, []);
});

test("consultant page: shows the submittal and drawing, needs a code and a name, sends the answer with a file", async (t) => {
  const b = await chromium.launch(); t.after(() => b.close());
  const page = await b.newPage();
  const errors = []; page.on("pageerror", (e) => errors.push(String(e)));
  const calls = []; let ans = null;
  const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "POST, OPTIONS" };
  await page.route("**/functions/v1/sub-link", async (r) => {
    if (r.request().method() === "OPTIONS") return r.fulfill({ status: 204, headers: cors });
    const body = JSON.parse(r.request().postData()); calls.push(body);
    if (body.action === "answer") ans = body;
    const d = { site: "فيلا جبل علي", client: "ACME", consultant: "Golden Square", code: "SD-02", title: "Handrail", kind: "sd", rev: "1", subDate: "2026-12-10", fileUrl: "https://x/f.pdf",
      hist: [{ rev: "0", replyDate: "2026-12-05", note: "fix spacing", fileUrl: "https://x/h.pdf" }], answer: ans ? ans.code : null, by: ans ? ans.name : null, at: ans ? "2026-12-16 10:00" : null, note: ans ? ans.note : null };
    await r.fulfill({ status: 200, headers: cors, contentType: "application/json", body: JSON.stringify(body.token === "ab".repeat(32) ? d : null) });
  });
  await page.goto("file://" + path.resolve(__dirname, "../../app/sub.html") + "#t=" + "ab".repeat(32));
  await page.waitForSelector("h1");
  const txt = await page.locator("main").innerText();
  assert.match(txt, /SD-02 · Handrail/); assert.match(txt, /Rev\.1/); assert.match(txt, /fix spacing/);
  assert.equal(await page.locator("a.file").getAttribute("href"), "https://x/f.pdf");
  await page.click("main button");
  assert.match(await page.locator(".err").innerText(), /اختر الكود/);
  await page.check('input[value="B"]');
  await page.fill("textarea", "Use 80mm spacing");
  const f = path.join(require("os").tmpdir(), "mark.pdf"); require("fs").writeFileSync(f, "%PDF-1.4 test");
  await page.setInputFiles('input[type="file"]', f);
  await page.fill('input[type="text"]', "Eng. Omar");
  await page.click("main button");
  await page.waitForSelector(".done");
  assert.match(await page.locator(".done").innerText(), /B — معتمد بملاحظات[\s\S]*Eng\. Omar/);
  assert.equal(ans.code, "B"); assert.equal(ans.name, "Eng. Omar"); assert.equal(ans.note, "Use 80mm spacing");
  assert.equal(ans.file.type, "application/pdf"); assert.equal(Buffer.from(ans.file.data, "base64").toString(), "%PDF-1.4 test");
  assert.deepEqual(errors, []);
});
