// Runs the Supabase Edge Functions under a small stand-in for the Deno runtime, so a function that
// would fail to start on Supabase (like the duplicate variable of 4 Nov 2026) fails here first.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("child_process");
const fs = require("fs"); const os = require("os"); const path = require("path");

const SB = path.resolve(__dirname, "../../source/supabase");
function run(fnFile, script) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fn-"));
  fs.copyFileSync(path.join(SB, fnFile), path.join(dir, fnFile));
  fs.writeFileSync(path.join(dir, "run.mjs"), `
let handler; const sent = [];
globalThis.Deno = { serve: (h) => { handler = h; }, env: { get: (k) => ({ SUPABASE_URL: "https://x.supabase.co", ANTHROPIC_API_KEY: "k", SUPABASE_ANON_KEY: "a" })[k] } };
globalThis.fetch = async (url, init) => { sent.push({ url: String(url), body: init && init.body });
  if (String(url).includes("/auth/v1/user")) { const m = /Bearer (good|limited|boss)/.exec(init.headers.Authorization || "");
    return new Response(JSON.stringify(m ? { id: "auth-" + m[1] } : {}), { status: m ? 200 : 401 }); }
  if (String(url).includes("/rest/v1/profiles")) { const P = [{ id: "e1", name: "Ali", role: "buyer", auth: "auth-good" }, { id: "h1", name: "Hosham", role: "admin", auth: "auth-boss" }];
    const u = decodeURIComponent(String(url)); const a = /auth_id=eq\.([^&]+)/.exec(u);
    return new Response(JSON.stringify(P.filter((p) => (!a || p.auth === a[1]) && (!/role=eq\.admin/.test(u) || p.role === "admin"))), { status: 200 }); }
  if (String(url).includes("/rest/v1/push_subs") && !(init && init.method)) return new Response(JSON.stringify([
    { id: "s1", data: { userId: "e1", sub: { endpoint: "https://push/1", keys: {} } } }, { id: "s2", data: { userId: "h1", sub: { endpoint: "https://push/2", keys: {} } } }]), { status: 200 });
  if (String(url).includes("/rpc/api_take")) return new Response(/limited/.test(init.headers.Authorization || "") ? "false" : "true", { status: 200 });
  if (String(url).includes("anthropic")) return new Response(JSON.stringify({ content: [{ type: "text", text: "{\\"ok\\":1}" }] }), { status: 200 });
  return new Response("[]", { status: 200 }); };
await import("./${fnFile}");
const call = async (method, headers, body) => { const r = await handler(new Request("https://f/x", { method, headers, body: body && JSON.stringify(body) }));
  return { status: r.status, cors: r.headers.get("access-control-allow-origin"), body: await r.text() }; };
${script}
`);
  const out = execFileSync(process.execPath, ["--experimental-strip-types", "--no-warnings", path.join(dir, "run.mjs")], { encoding: "utf8" });
  return JSON.parse(out.trim().split("\n").pop());
}

test("read-doc starts, answers the browser's preflight, reads invoices and summarises notes", () => {
  const r = run("read-doc.ts", `
    const pre = await call("OPTIONS", {});
    const inv = await call("POST", { authorization: "Bearer good", apikey: "pk" }, { kind: "invoice", image: "aGVsbG8=", mediaType: "image/jpeg", lang: "ar" });
    const notes = await call("POST", { authorization: "Bearer good", apikey: "pk" }, { kind: "notes", text: "ركبنا الفريم", lang: "ar" });
    const anon = await call("POST", { apikey: "pk" }, { kind: "invoice", image: "aGVsbG8=" });
    const lim = await call("POST", { authorization: "Bearer limited", apikey: "pk" }, { kind: "invoice", image: "aGVsbG8=", mediaType: "image/jpeg" });
    console.log(JSON.stringify({ pre, inv, notes, anon, lim }));`);
  assert.equal(r.lim.status, 429, "over the user's limit: refused before Anthropic is called");
  assert.equal(r.pre.cors, "*");
  assert.equal(r.inv.status, 200); assert.equal(JSON.parse(r.inv.body).text, '{"ok":1}'); assert.equal(r.inv.cors, "*");
  assert.equal(r.notes.status, 200);
  assert.equal(r.anon.status, 401, "signed-out requests refused"); assert.equal(r.anon.cors, "*", "even refusals carry CORS so the app can show the reason");
});

test("push starts and refuses a salary reminder without the right key", () => {
  const r = run("push.ts", `
    const pre = await call("OPTIONS", {});
    const bad = await call("POST", {}, { action: "salary-reminder", key: "wrong" });
    const badRep = await call("POST", {}, { action: "sites-report", key: "wrong" });
    const badLink = await call("POST", {}, { action: "link-answer", key: "wrong", title: "x", body: "y" });
    const badDocs = await call("POST", {}, { action: "docs-expiry", key: "wrong" });
    console.log(JSON.stringify({ pre, bad, badRep, badLink, badDocs }));`);
  assert.equal(r.badDocs.status, 403, "the documents notice only from the scheduler, with its key");
  assert.equal(r.badLink.status, 403, "a link-answer notice only from the database, with its key");
  assert.equal(r.pre.cors, "*");
  assert.equal(r.bad.status, 403);
  assert.equal(r.badRep.status, 403, "the sites report is sent only by the database's scheduler, with its key");
});

test("push: a phone is subscribed under the caller's own account, and an employee can notify only the management", () => {
  const r = run("push.ts", `
    const subj = await call("POST", { authorization: "Bearer good", apikey: "pk" }, { action: "subscribe", sub: { endpoint: "https://push/9", keys: { p256dh: "x", auth: "y" } }, userId: "h1", name: "Hosham" });
    const saved = sent.filter((x) => x.url.includes("push_subs") && x.body).map((x) => JSON.parse(x.body).data);
    const emp = await call("POST", { authorization: "Bearer good", apikey: "pk" }, { action: "notify", userIds: ["e1", "h1"], title: "t", body: "b" });
    const empAll = await call("POST", { authorization: "Bearer good", apikey: "pk" }, { action: "notify", title: "t", body: "b" });
    const boss = await call("POST", { authorization: "Bearer boss", apikey: "pk" }, { action: "notify", userIds: ["e1", "h1"], title: "t", body: "b" });
    console.log(JSON.stringify({ subj, saved, emp: JSON.parse(emp.body), empAll: JSON.parse(empAll.body), boss: JSON.parse(boss.body) }));`);
  assert.equal(r.subj.status, 200);
  assert.equal(r.saved[0].userId, "e1", "subscribed as the caller (Ali), not as the account named in the request");
  assert.equal(r.saved[0].name, "Ali");
  assert.equal(r.emp.targets, 1, "an employee's alert reaches the management only");
  assert.equal(r.empAll.targets, 0, "an employee cannot notify everyone");
  assert.equal(r.boss.targets, 2, "the management can notify anyone");
});

test("accounts function compiles", () => {
  // accounts.ts imports supabase-js from jsr:, which only Deno can load; checking that its syntax is valid is still worth it
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fn-"));
  const src = fs.readFileSync(path.join(SB, "accounts.ts"), "utf8").replace(/^import .*jsr:.*$/m, "const createClient = () => ({ auth: { admin: {} }, from: () => ({}) });");
  fs.writeFileSync(path.join(dir, "a.ts"), src);
  fs.writeFileSync(path.join(dir, "run.mjs"), `globalThis.Deno = { serve: () => {}, env: { get: () => "x" } }; await import("./a.ts"); console.log("{}");`);
  execFileSync(process.execPath, ["--experimental-strip-types", "--no-warnings", path.join(dir, "run.mjs")], { encoding: "utf8" });
});

test("sub-link: a bad token gets nothing; get signs the drawing; answer uploads the file and records the code", () => {
  const r = run("sub-link.ts", `
    const T = "ab".repeat(32); const seen = [];
    let answered = null;
    globalThis.fetch = async (url, init) => { const u = String(url); seen.push({ u, body: init && init.body && typeof init.body === "string" ? init.body : "(bin)", ct: init && init.headers && init.headers["content-type"] });
      const d = () => ({ code: "SD-01", title: "W", rev: "0", fileId: "abc123", hist: [], answer: answered });
      if (u.endsWith("/rpc/sub_get")) return new Response(JSON.stringify(JSON.parse(init.body).p_token === T ? d() : null), { status: 200 });
      if (u.endsWith("/rpc/sub_answer")) { answered = JSON.parse(init.body).p_code; return new Response(JSON.stringify(d()), { status: 200 }); }
      if (u.includes("/object/sign/media/")) return new Response(JSON.stringify({ signedURL: "/object/sign/media/abc123?token=s" }), { status: 200 });
      if (u.includes("/storage/v1/object/media/")) return new Response("{}", { status: 200 });
      return new Response("null", { status: 200 }); };
    const pre = await call("OPTIONS", {});
    const bad = await call("POST", {}, { action: "get", token: "zz" });
    const get = await call("POST", {}, { action: "get", token: T });
    const noName = await call("POST", {}, { action: "answer", token: T, code: "A", name: " " });
    const badCode = await call("POST", {}, { action: "answer", token: T, code: "Z", name: "Omar" });
    const badType = await call("POST", {}, { action: "answer", token: T, code: "B", name: "Omar", file: { type: "text/html", data: "PGgxPg==" } });
    const ans = await call("POST", {}, { action: "answer", token: T, code: "B", name: "Omar", note: "ok", file: { type: "application/pdf", data: "JVBERg==" } });
    console.log(JSON.stringify({ pre, bad, get, noName, badCode, badType, ans, seen }));`);
  assert.equal(r.pre.cors, "*");
  assert.equal(r.bad.body, "null", "a wrong token: nothing, and no database call");
  const g = JSON.parse(r.get.body);
  assert.equal(g.fileUrl, "https://x.supabase.co/storage/v1/object/sign/media/abc123?token=s"); assert.equal(g.fileId, undefined, "the page never gets storage ids");
  assert.equal(r.noName.status, 400); assert.equal(r.badCode.status, 400); assert.equal(r.badType.status, 400);
  assert.equal(JSON.parse(r.ans.body).answer, "B");
  const up = r.seen.find((x) => x.u.includes("/storage/v1/object/media/sub"));
  assert.ok(up && up.ct === "application/pdf", "the marked-up file is stored under a new name");
  const a = JSON.parse(r.seen.find((x) => x.u.endsWith("/rpc/sub_answer")).body);
  assert.equal(a.p_code, "B"); assert.equal(a.p_name, "Omar"); assert.ok(/^sub/.test(a.p_file));
  assert.ok(!r.seen.some((x) => x.u.endsWith("/rpc/sub_get") && JSON.parse(x.body).p_token === "zz"));
});
