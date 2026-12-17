// Supabase Edge Function: push
// إشعارات الجوال (Web Push) لتطبيق أصيل — بدون مكتبات خارجية
// الأوامر: key | subscribe | unsubscribe | notify | test

/* ===== core (Web Push: VAPID + aes128gcm) ===== */
const enc = new TextEncoder();
const b64u = (buf) => { const b = new Uint8Array(buf); let s = ""; for (const x of b) s += String.fromCharCode(x); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
const unb64u = (s) => { s = String(s).replace(/-/g, "+").replace(/_/g, "/"); while (s.length % 4) s += "="; const bin = atob(s); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; };
const cat = (...arrs) => { const n = arrs.reduce((a, x) => a + x.length, 0); const o = new Uint8Array(n); let p = 0; for (const a of arrs) { o.set(a, p); p += a.length; } return o; };

async function newVapid() {
  const kp = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const jwk = await crypto.subtle.exportKey("jwk", kp.privateKey);
  const pub = new Uint8Array(await crypto.subtle.exportKey("raw", kp.publicKey));
  return { jwk, pub: b64u(pub) };
}
async function vapidHeader(endpoint, vapid, subject) {
  const aud = new URL(endpoint).origin;
  const head = b64u(enc.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const body = b64u(enc.encode(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject })));
  const key = await crypto.subtle.importKey("jwk", vapid.jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, enc.encode(head + "." + body));
  return `vapid t=${head}.${body}.${b64u(sig)}, k=${vapid.pub}`;
}
async function hkdf(salt, ikm, info, len) {
  const k = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, k, len * 8));
}
async function encryptPayload(sub, plaintext) {
  const uaPub = unb64u(sub.keys.p256dh), auth = unb64u(sub.keys.auth);
  const as = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const asPub = new Uint8Array(await crypto.subtle.exportKey("raw", as.publicKey));
  const uaKey = await crypto.subtle.importKey("raw", uaPub, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey }, as.privateKey, 256));
  const ikm = await hkdf(auth, ecdh, cat(enc.encode("WebPush: info\0"), uaPub, asPub), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, enc.encode("Content-Encoding: nonce\0"), 12);
  const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, key, cat(enc.encode(plaintext), new Uint8Array([2]))));
  const rs = new Uint8Array([0, 0, 16, 0]); // 4096
  return cat(salt, rs, new Uint8Array([asPub.length]), asPub, ct);
}
async function sendPush(sub, payload, vapid, subject) {
  const body = await encryptPayload(sub, JSON.stringify(payload));
  return fetch(sub.endpoint, { method: "POST", headers: {
    "Authorization": await vapidHeader(sub.endpoint, vapid, subject),
    "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", "TTL": "86400", "Urgency": "high",
  }, body });
}
/* ===== end core ===== */

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "content-type": "application/json" } });
const SUBJECT = "mailto:info@aseelalum.com";

// يقبل الطلب فقط من مستخدم مسجّل الدخول في التطبيق
async function signedIn(req) {
  const auth = req.headers.get("authorization") || "";
  if (!/^Bearer\s+\S+/i.test(auth)) return false;
  const key = req.headers.get("apikey") || Deno.env.get("SUPABASE_ANON_KEY") || "";
  try { const r = await fetch(`${Deno.env.get("SUPABASE_URL")}/auth/v1/user`, { headers: { apikey: key, Authorization: auth } }); return r.ok; } catch (_) { return false; }
}

// the caller's app account (id, name, role), from the sign-in token
async function callerProfile(req, rest) {
  const auth = req.headers.get("authorization") || "";
  const key = req.headers.get("apikey") || Deno.env.get("SUPABASE_ANON_KEY") || "";
  try {
    const r = await fetch(`${Deno.env.get("SUPABASE_URL")}/auth/v1/user`, { headers: { apikey: key, Authorization: auth } });
    if (!r.ok) return null;
    const u = await r.json();
    if (!u?.id) return null;
    const p = await rest(`profiles?select=id,name,role&auth_id=eq.${encodeURIComponent(u.id)}`);
    const rows = p.ok ? await p.json() : [];
    return rows[0] || null;
  } catch (_) { return null; }
}

// one use counted against the user's limit (limits-setup.sql); also refuses a sign-in that has no app account.
// Before that file is run (no api_take on the server), it lets the request through as before.
async function allowed(req, kind) {
  const auth = req.headers.get("authorization") || "";
  const key = req.headers.get("apikey") || Deno.env.get("SUPABASE_ANON_KEY") || "";
  try {
    const r = await fetch(`${Deno.env.get("SUPABASE_URL")}/rest/v1/rpc/api_take`, { method: "POST", headers: { apikey: key, Authorization: auth, "content-type": "application/json" }, body: JSON.stringify({ p_kind: kind }) });
    if (r.status === 404) return true;
    if (!r.ok) return false;
    return (await r.json()) === true;
  } catch (_) { return false; }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method" }, 405);
  const URL_ = Deno.env.get("SUPABASE_URL") ?? "";
  const KEY = Deno.env.get("SERVICE_KEY") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const rest = (path, init = {}) => fetch(`${URL_}/rest/v1/${path}`, { ...init, headers: { apikey: KEY, ...(KEY.startsWith("sb_") ? {} : { Authorization: `Bearer ${KEY}` }), "content-type": "application/json", ...(init.headers || {}) } });
  const getVapid = async () => {
    const r = await rest("push_keys?id=eq.vapid&select=data"); const rows = r.ok ? await r.json() : [];
    if (rows[0]?.data?.jwk) return rows[0].data;
    const v = await newVapid();
    const w = await rest("push_keys", { method: "POST", headers: { Prefer: "resolution=merge-duplicates" }, body: JSON.stringify({ id: "vapid", data: v }) });
    if (!w.ok) throw new Error("push_keys: " + (await w.text()));
    return v;
  };
  try {
    const { action, sub, userId, name, userIds, title, body, tag, url, endpoint, key } = await req.json();
    if (action === "key") { const v = await getVapid(); return json({ key: v.pub }); }
    // monthly salary reminder, sent by the database scheduler (pg_cron) with the key stored in app_secrets
    if (action === "salary-reminder") {
      const r = await rest("app_secrets?id=eq.cron&select=value"); const rows = r.ok ? await r.json() : [];
      if (!key || !rows[0] || rows[0].value !== key) return json({ error: "forbidden" }, 403);
      const p = await rest("profiles?select=id,data"); const profs = p.ok ? await p.json() : [];
      const ids = profs.filter((x) => x.data?.notifySalary).map((x) => x.id);
      const dubai = new Date(Date.now() + 4 * 3600e3);
      const AR = ["يناير","فبراير","مارس","أبريل","مايو","يونيو","يوليو","أغسطس","سبتمبر","أكتوبر","نوفمبر","ديسمبر"];
      const month = `${AR[dubai.getUTCMonth()]} ${dubai.getUTCFullYear()}`;
      const v = await getVapid();
      const s2 = await rest("push_subs?select=id,data"); const subs = (s2.ok ? await s2.json() : []).filter((x) => ids.includes(x.data?.userId));
      const payload = { title: "👔 تذكير المرتبات", body: `موعد مرتبات شهر ${month}. افتح تطبيق أصيل لتسجيلها في العهدة.`, tag: "salary", url: "./" };
      let sent = 0;
      await Promise.all(subs.map(async (t) => { try { const res = await sendPush(t.data.sub, payload, v, SUBJECT); if (res.ok) sent++; else if (res.status === 404 || res.status === 410) await rest(`push_subs?id=eq.${t.id}`, { method: "DELETE" }); } catch (_) {} }));
      return json({ ok: true, sent, users: ids.length });
    }
    // the sites report of the half-month just ended (1st and 16th of the month), for Hesham and GM; sent by the database
    // scheduler with the key in app_secrets, like the salary reminder
    if (action === "sites-report") {
      const r = await rest("app_secrets?id=eq.cron&select=value"); const rows = r.ok ? await r.json() : [];
      if (!key || !rows[0] || rows[0].value !== key) return json({ error: "forbidden" }, 403);
      const dubai = new Date(Date.now() + 4 * 3600e3);
      const y = dubai.getUTCFullYear(), m = dubai.getUTCMonth() + 1, d = dubai.getUTCDate();
      const p2 = (v) => String(v).padStart(2, "0");
      let from, to;
      if (d >= 16) { from = `${y}-${p2(m)}-01`; to = `${y}-${p2(m)}-15`; }
      else { const py = m === 1 ? y - 1 : y, pm = m === 1 ? 12 : m - 1, last = new Date(Date.UTC(py, pm, 0)).getUTCDate(); from = `${py}-${p2(pm)}-16`; to = `${py}-${p2(pm)}-${p2(last)}`; }
      const rr = await rest("rpc/sites_report_calc", { method: "POST", body: JSON.stringify({ p_from: from, p_to: to }) });
      if (!rr.ok) return json({ error: "report: " + (await rr.text()) }, 500);
      const R = await rr.json();
      const e = await rest("cu_editors?select=profile_id"); const ids = (e.ok ? await e.json() : []).map((x) => x.profile_id);
      const v = await getVapid();
      const s2 = await rest("push_subs?select=id,data"); const subs = (s2.ok ? await s2.json() : []).filter((x) => ids.includes(x.data?.userId));
      const AR = ["يناير","فبراير","مارس","أبريل","مايو","يونيو","يوليو","أغسطس","سبتمبر","أكتوبر","نوفمبر","ديسمبر"];
      const fm = (x) => Math.round(Number(x) || 0).toLocaleString("en-US");
      const payload = { title: `📊 تقرير المواقع ${+from.slice(8)}–${+to.slice(8)} ${AR[+from.slice(5, 7) - 1]}`,
        body: `استلمنا ${fm(R.recvP)} · صرفنا ${fm(R.spentP)} درهم. اضغط لعرض التفاصيل.`, tag: "srep", url: `./?open=srep&from=${from}&to=${to}` };
      let sent = 0;
      await Promise.all(subs.map(async (t) => { try { const res = await sendPush(t.data.sub, payload, v, SUBJECT); if (res.ok) sent++; else if (res.status === 404 || res.status === 410) await rest(`push_subs?id=eq.${t.id}`, { method: "DELETE" }); } catch (_) {} }));
      return json({ ok: true, sent, from, to });
    }
    // a client approved an extra or a consultant answered a submittal (from a link): the database sends this, with its key,
    // to the full-access accounts
    if (action === "link-answer") {
      const r = await rest("app_secrets?id=eq.cron&select=value"); const rows = r.ok ? await r.json() : [];
      if (!key || !rows[0] || rows[0].value !== key) return json({ error: "forbidden" }, 403);
      const e = await rest("cu_editors?select=profile_id"); const ids = (e.ok ? await e.json() : []).map((x) => x.profile_id);
      const v = await getVapid();
      const s2 = await rest("push_subs?select=id,data"); const subs = (s2.ok ? await s2.json() : []).filter((x) => ids.includes(x.data?.userId));
      const payload = { title: String(title || "").slice(0, 120), body: String(body || "").slice(0, 240), tag: "link-" + Date.now(), url: "./" };
      let sent = 0;
      await Promise.all(subs.map(async (t) => { try { const res = await sendPush(t.data.sub, payload, v, SUBJECT); if (res.ok) sent++; else if (res.status === 404 || res.status === 410) await rest(`push_subs?id=eq.${t.id}`, { method: "DELETE" }); } catch (_) {} }));
      return json({ ok: true, sent });
    }
    // employee documents ending soon: every morning from the scheduler; a notice only on the days that matter
    // (30, 14, 7, 3, 1 and 0 days before, and on Mondays for those already ended), to Hesham, GM and those with the right
    if (action === "docs-expiry") {
      const r = await rest("app_secrets?id=eq.cron&select=value"); const rows = r.ok ? await r.json() : [];
      if (!key || !rows[0] || rows[0].value !== key) return json({ error: "forbidden" }, 403);
      const dx = await rest("rpc/docs_expiring", { method: "POST", body: "{}" }); const L = dx.ok ? await dx.json() : [];
      const monday = new Date(Date.now() + 4 * 3600e3).getUTCDay() === 1;
      // the set days, and any document inside its last month that no notice was sent about yet (added late, or its day missed)
      const hit = (L || []).filter((x) => [30, 14, 7, 3, 1, 0].includes(x.days) || (x.days < 0 && monday) || !x.seen);
      if (!hit.length) return json({ ok: true, sent: 0, items: 0 });
      const when = (d) => (d < 0 ? `منتهية منذ ${-d} يوماً` : d === 0 ? "تنتهي اليوم" : `بعد ${d} يوماً`);
      const body2 = hit.slice(0, 4).map((x) => `${x.label} ${x.name}: ${when(x.days)}`).join(" · ") + (hit.length > 4 ? ` · و${hit.length - 4} أخرى` : "");
      const ir = await rest("rpc/docs_alert_ids", { method: "POST", body: "{}" }); const ids = (ir.ok ? await ir.json() : []).map((x) => (typeof x === "string" ? x : x.docs_alert_ids));
      const v = await getVapid();
      const s2 = await rest("push_subs?select=id,data"); const subs = (s2.ok ? await s2.json() : []).filter((x) => ids.includes(x.data?.userId));
      const payload = { title: "🪪 وثائق تحتاج تجديداً", body: body2, tag: "docs-expiry", url: "./?open=empdocs" };
      let sent = 0;
      await Promise.all(subs.map(async (t) => { try { const res = await sendPush(t.data.sub, payload, v, SUBJECT); if (res.ok) sent++; else if (res.status === 404 || res.status === 410) await rest(`push_subs?id=eq.${t.id}`, { method: "DELETE" }); } catch (_) {} }));
      // remembered only once it reached a phone, so a morning with no phone ready does not lose the first notice
      if (sent) await rest("rpc/docs_mark_notified", { method: "POST", body: JSON.stringify({ items: hit.map((x) => ({ id: x.id, doc: x.doc, exp: x.exp })) }) });
      return json({ ok: true, sent, items: hit.length });
    }
    if (!(await signedIn(req))) return json({ error: "sign in" }, 401);
    // who is calling (Dec 2026 review): a phone is subscribed under its own account, never one named in the request,
    // and an account without full access may only notify the full-access accounts (the new-invoice alert)
    const me = await callerProfile(req, rest);
    if (!me) return json({ error: "sign in" }, 401);
    const idOf = async (ep) => b64u(await crypto.subtle.digest("SHA-256", enc.encode(ep))).slice(0, 40);
    if (action === "docs-test") {
      const e = await rest(`cu_editors?select=profile_id&profile_id=eq.${encodeURIComponent(me.id)}`);
      if (!(e.ok && (await e.json()).length)) return json({ error: "forbidden" }, 403);
      if (!(await allowed(req, "push"))) return json({ error: "limit" }, 429);
      const dx = await rest("rpc/docs_expiring", { method: "POST", body: "{}" }); const L = dx.ok ? await dx.json() : [];
      const when = (d) => (d < 0 ? `منتهية منذ ${-d} يوماً` : d === 0 ? "تنتهي اليوم" : `بعد ${d} يوماً`);
      const body2 = L.length ? L.slice(0, 4).map((x) => `${x.label} ${x.name}: ${when(x.days)}`).join(" · ") + (L.length > 4 ? ` · و${L.length - 4} أخرى` : "") : "لا وثائق تنتهي خلال شهر ✓";
      const ir = await rest("rpc/docs_alert_ids", { method: "POST", body: "{}" }); const ids = (ir.ok ? await ir.json() : []).map((x) => (typeof x === "string" ? x : x.docs_alert_ids));
      const pr = ids.length ? await rest(`profiles?select=id,name&id=in.(${ids.map((x) => `"${String(x).replace(/"/g, "")}"`).join(",")})`) : null;
      const people = pr && pr.ok ? await pr.json() : [];
      const v = await getVapid();
      const s2 = await rest("push_subs?select=id,data"); const subs = (s2.ok ? await s2.json() : []).filter((x) => ids.includes(x.data?.userId));
      const payload = { title: "🪪 تجربة إشعار الوثائق", body: body2, tag: "docs-test", url: "./?open=empdocs" };
      const got = {};
      await Promise.all(subs.map(async (t) => { try { const res = await sendPush(t.data.sub, payload, v, SUBJECT); if (res.ok) got[t.data.userId] = (got[t.data.userId] || 0) + 1; else if (res.status === 404 || res.status === 410) await rest(`push_subs?id=eq.${t.id}`, { method: "DELETE" }); } catch (_) {} }));
      return json({ ok: true, people: ids.map((id) => ({ name: (people.find((p) => p.id === id) || {}).name || "", phones: got[id] || 0 })) });
    }
    if (action === "subscribe") {
      if (!sub?.endpoint || !sub?.keys?.p256dh || !sub?.keys?.auth) return json({ error: "bad subscription" }, 400);
      const id = await idOf(sub.endpoint);
      const w = await rest("push_subs", { method: "POST", headers: { Prefer: "resolution=merge-duplicates" }, body: JSON.stringify({ id, data: { sub, userId: me.id, name: me.name || name || "", at: new Date().toISOString() } }) });
      if (!w.ok) return json({ error: await w.text() }, 500);
      return json({ ok: true, id });
    }
    if (action === "unsubscribe") { if (endpoint) await rest(`push_subs?id=eq.${await idOf(endpoint)}`, { method: "DELETE" }); return json({ ok: true }); }
    if (action === "notify" || action === "test") {
      if (!(await allowed(req, "push"))) return json({ error: "limit" }, 429);
      const v = await getVapid();
      const r = await rest("push_subs?select=id,data"); const rows = r.ok ? await r.json() : [];
      let targets = rows;
      if (action === "test") { const id = await idOf(endpoint || ""); targets = rows.filter((x) => x.id === id); }
      else if (Array.isArray(userIds)) {
        let ids = userIds.map(String);
        if (me.role !== "admin") {
          const pr = await rest("profiles?select=id,role&role=eq.admin"); const admins = (pr.ok ? await pr.json() : []).map((x) => x.id);
          ids = ids.filter((x) => admins.includes(x));
        }
        targets = rows.filter((x) => ids.includes(x.data?.userId));
      } else if (me.role !== "admin") targets = [];
      const payload = { title: String(title || "أصيل").slice(0, 120), body: String(body || "").slice(0, 400), tag: tag || "aseel", url: url || "./" };
      let sent = 0, gone = 0, failed = 0;
      await Promise.all(targets.map(async (t) => {
        try { const res = await sendPush(t.data.sub, payload, v, SUBJECT);
          if (res.status === 404 || res.status === 410) { gone++; await rest(`push_subs?id=eq.${t.id}`, { method: "DELETE" }); }
          else if (res.ok) sent++; else failed++;
        } catch (_) { failed++; }
      }));
      return json({ ok: true, sent, gone, failed, targets: targets.length });
    }
    return json({ error: "unknown action" }, 400);
  } catch (e) { return json({ error: String(e?.message || e) }, 500); }
});
