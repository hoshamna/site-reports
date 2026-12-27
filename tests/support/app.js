// Test harness: serves the built app (app/) on a random port, swaps Supabase for an in-page
// stand-in (mock-supabase.js), blocks every outside network call, and exposes the app's
// internal functions to the tests as window.__T (only in the copy served to the tests).
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { chromium } = require("playwright");

const ROOT = path.resolve(__dirname, "../../app");
const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");
const MOCK = fs.readFileSync(path.join(__dirname, "mock-supabase.js"), "utf8")
  .replace("__H1__", sha("aseel|u1|1234"))
  .replace("__H2__", sha("aseel|u2|5678"));

// internals the tests may call; the list is checked so a rename fails loudly
const HOOK = `window.__T={get S(){return S},n,cuSuppliers,payTotals,siteReport,siteTotal,scopeCalc,dueAlerts,schedule,retEnd,ipcCalc,chequeList,duesReport,budCalc,linkSync,users,get cuMe(){return cuMe},render,save,cuPut,users,calc,schedule,costs,laborAmt,supKey,supMatch,supCanon,cuCats,cuGuessCat,cuMissing,cuName,prevMonthOf,salaryDesc,salaryDue,aiWhy,needsXfer,holderShort,carSpend,cuCalc,holderBal,delta,isExp,money,vatData,vatQuarters,vatOut,makeCustPdf,vatBuyerFrom,makePayPdf,makeEmpPdf,makePayXlsx,payXlsxParts,paySheetHtml,cuReadDep,cuDupOf,payMergeBatches,PS,decryptBackup,unzipFirst,balCheck,balPending,advSched,advSplit,advByPer,clientCalc,invLeft,einvXml,einvMissing,taxGaps,acctLists,acctRows,acctXlsxParts,isCost,fromCu,lockOf,cuSuppliers,vatLocksLoad,get RULES_FROM(){return RULES_FROM}};\n`;

function serve() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      let u = decodeURIComponent(req.url.split("?")[0]);
      if (u.startsWith("/signed/")) {
        res.writeHead(200, { "content-type": "image/svg+xml" });
        return res.end('<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><rect width="20" height="20" fill="#4a8"/></svg>');
      }
      let p = path.join(ROOT, u);
      if (!p.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
      if (p.endsWith("/")) p += "index.html";
      fs.readFile(p, (e, d) => {
        if (e) { res.writeHead(404); return res.end(); }
        if (p.endsWith("index.html")) {
          let t = d.toString("utf8"); const i = t.lastIndexOf("})();");
          d = Buffer.from(t.slice(0, i) + HOOK + t.slice(i));
        }
        const type = p.endsWith(".html") ? "text/html; charset=utf-8" : (p.endsWith(".js") || p.endsWith(".mjs")) ? "text/javascript" : p.endsWith(".json") ? "application/json" : "application/octet-stream";
        res.writeHead(200, { "content-type": type }); res.end(d);
      });
    }).listen(0, "127.0.0.1", () => resolve(srv));
  });
}

// Opens the app. options.before(page) runs as an init script (e.g. to seed extra rows).
async function openApp(options = {}) {
  const srv = await serve();
  const url = `http://127.0.0.1:${srv.address().port}/`;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 860 }, serviceWorkers: "block", acceptDownloads: true });
  await ctx.addInitScript({ content: MOCK });
  if (options.init) await ctx.addInitScript(options.init, options.initArg);
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) =>
    r.request().url().includes("supabase-js") ? r.fulfill({ status: 200, contentType: "text/javascript", body: "" }) : r.abort());
  if (options.routes) await options.routes(ctx); // registered last, so they win over the block above
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(url + (options.query || ""));
  await page.waitForFunction(() => window.__T && document.querySelector("#app") && !/جارٍ التحميل/.test(document.querySelector("#app").textContent), null, { timeout: 15000 });
  const app = {
    page, errors, url,
    text: async () => (await page.textContent("#app")).replace(/\s+/g, " "),
    toast: async () => page.$eval(".toast", (e) => e.textContent).catch(() => ""),
    eval: (fn, arg) => page.evaluate(fn, arg),
    db: () => page.evaluate(() => window.__mockDB()),
    log: () => page.evaluate(() => window.__log.slice()),
    clearLog: () => page.evaluate(() => { window.__log.length = 0; }),
    async login(name, pin) {
      await page.click(`button.userbtn:has-text("${name}")`);
      // the sign-in screen can redraw just after the name is tapped (the user list refreshes); make sure the PIN is really in the box
      for (let i = 0; i < 5; i++) { await page.waitForSelector("#au-pin"); await page.fill("#au-pin", pin); await page.waitForTimeout(150);
        if ((await page.inputValue("#au-pin").catch(() => "")) === pin) break; }
      await page.evaluate(() => document.querySelectorAll(".toast").forEach((x) => x.setAttribute("data-old", "1")));
      await page.click('[data-act="aulogin"]');
      // wait for the sign-in to finish (PIN box gone) or be refused (a message) — slow runners need more than a fixed pause
      await page.waitForFunction(() => (window.__T && __T.S.user) || document.querySelector(".toast:not([data-old])"), null, { timeout: 15000 }).catch(() => {});
      await page.waitForTimeout(400);
    },
    async setPin(pin) {
      await page.waitForSelector("#au-new1");
      await page.fill("#au-new1", pin); await page.fill("#au-new2", pin);
      await page.click('[data-act="aupinset"]');
      await page.waitForTimeout(600);
    },
    // adds a user from the Settings screen; re-fills if the screen redraws while typing
    async addUser(name, role, pin) {
      await page.evaluate(() => { __T.S.view = "settings"; __T.S.usersOpen = true; __T.render(); });
      for (let i = 0; i < 5; i++) {
        await page.waitForSelector("#au-add-name"); await page.fill("#au-add-name", name); await page.selectOption("#au-add-role", role); await page.fill("#au-add-pin", pin);
        await page.waitForTimeout(150);
        if ((await page.inputValue("#au-add-name").catch(() => "")) === name && (await page.inputValue("#au-add-pin").catch(() => "")) === pin) break; }
      await page.click('[data-act="auadd"]');
      await page.waitForFunction((n) => __T.users().some((u) => u.name === n), name, { timeout: 15000 });
    },
    async logout() {
      await page.click(".logoutbtn"); await page.click('[data-act="aulogout"]');
      await page.waitForSelector("button.userbtn");
    },
    async openSite(id) {
      await page.evaluate((sid) => { __T.S.view = "site"; __T.S.cur = sid; __T.S.lastSite = sid; __T.render(); }, id);
      await page.waitForTimeout(200);
    },
    async close() { await browser.close(); srv.close(); },
  };
  return app;
}

// Real libraries from cdnjs for tests that need them (PDF reading, PDF making). Offline: set LIBS_DIR to a folder
// holding html2canvas.min.js. jsPDF is replaced by a recorder (the page image is what matters).
async function libRoutes(ctx) {
  const dir = process.env.LIBS_DIR;
  const map = [[/html2canvas\/1\.4\.1\/html2canvas\.min\.js$/, "html2canvas.min.js"]]; // pdf.js is served from the app itself
  for (const [re, local] of map)
    await ctx.route(re, (r) => dir ? r.fulfill({ status: 200, contentType: "text/javascript", body: fs.readFileSync(path.join(dir, local)) }) : r.continue());
  await ctx.addInitScript(() => {
    window.jspdf = { jsPDF: function (o) { this.o = o; let pages = 1, cur = 1; this.addImage = (...a) => { (window.__pdfPages = window.__pdfPages || []).push({ o, page: cur, x: a[2], y: a[3], w: a[4], h: a[5], len: String(a[0]).length }); };
      this.addPage = () => { pages++; cur = pages; }; this.setPage = (p) => { cur = p; }; this.getNumberOfPages = () => pages;
      this.setFontSize = () => {}; this.setTextColor = () => {}; this.text = () => {};
      this.output = () => new Blob(["%PDF-1.4 test"], { type: "application/pdf" }); } };
  });
}

module.exports = { openApp, libRoutes };
