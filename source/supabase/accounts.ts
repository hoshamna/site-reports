// Supabase Edge Function: accounts
// حسابات الدخول لتطبيق أصيل: إنشاء المستخدمين وتغيير الرموز والصلاحيات — على الخادم فقط
// الأوامر: login | claim | bootstrap | create | setPin | update | delete
// الدخول (Dec 2026): يمر عبر هذه الدالة. 5 محاولات خاطئة تقفل الحساب 15 دقيقة، وتُعدّ في قاعدة البيانات قبل فحص الرمز
// (login_begin / login_end في security2-setup.sql) فلا تتجاوزها المحاولات المتزامنة. وكلمة مرور الحساب في Auth
// تُبنى بمفتاح سري على الخادم، فلا يمكن تخمينها بالدخول المباشر إلى Auth. الصيغة القديمة المعروفة لم تعد مقبولة.
// حسابات الإدارة تحتاج رمزاً من 6 أرقام.
// عند النشر: أوقف «Verify JWT» لهذه الدالة (الدالة تتحقق من المستخدم بنفسها)
import { createClient } from "jsr:@supabase/supabase-js@2";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "content-type": "application/json" } });
const fail = (code: string, s = 400) => json({ error: code }, s);

const URL_ = Deno.env.get("SUPABASE_URL") ?? "";
const SECRET = Deno.env.get("SERVICE_KEY") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const admin = createClient(URL_, SECRET, { auth: { persistSession: false, autoRefreshToken: false } });

const ANON = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const ROLES = ["admin", "eng", "buyer"];
const pinOk = (p: unknown) => typeof p === "string" && /^\d{4,6}$/.test(p);
const pinOkFor = (role: string, p: unknown) => pinOk(p) && (role !== "admin" || String(p).length >= 6);
const MAX_FAILS = 5, LOCK_MS = 15 * 60 * 1000;
const emailOf = (id: string) => `${id}@users.aseelalum.com`;
// the Auth password: an HMAC of id and PIN with a random key kept in app_secrets (limits-setup.sql makes it; only the
// server reads it). It does not depend on the service key, so rotating that key never locks anyone out.
// Without that key nothing is set or accepted (the old, guessable form is gone since the Dec 2026 review).
let pepper: string | null | undefined;
async function getPepper() {
  if (pepper !== undefined) return pepper;
  const { data, error } = await admin.from("app_secrets").select("value").eq("id", "pin_pepper").maybeSingle();
  pepper = !error && data?.value ? String(data.value) : null;
  return pepper;
}
async function pwOf(id: string, pin: string) {
  const key = await getPepper();
  if (!key) throw new Error("pin key missing: run limits-setup.sql");
  const enc = new TextEncoder();
  const k = await crypto.subtle.importKey("raw", enc.encode("aseel-pin-v2|" + key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(id + "|" + pin)));
  return "Ap2!" + [...sig].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 48);
}
// a session, or null for a wrong password; any other trouble (Auth busy or down) is thrown, so it never counts as a wrong PIN
// the first version of 7 Dec 2026 (key taken from the service key): accounts that signed in with it are on this form
async function pwV1(id: string, pin: string) {
  const enc = new TextEncoder();
  const k = await crypto.subtle.importKey("raw", enc.encode("aseel-pin-v2|" + SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(id + "|" + pin)));
  return "Ap2!" + [...sig].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 48);
}
async function grant(email: string, password: string) {
  const r = await fetch(`${URL_}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: ANON || SECRET, "content-type": "application/json" }, body: JSON.stringify({ email, password }) });
  if (r.ok) return await r.json();
  if (r.status === 400) return null;
  throw new Error("auth unavailable " + r.status);
}
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
async function legacyHash(id: string, pin: string) {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("aseel|" + id + "|" + pin));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function profileByAuth(authId: string) {
  const { data } = await admin.from("profiles").select("*").eq("auth_id", authId).maybeSingle();
  return data;
}
async function caller(req: Request) {
  const tok = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!tok) return null;
  const { data } = await admin.auth.getUser(tok);
  const u = data?.user; if (!u) return null;
  return await profileByAuth(u.id);
}
// ينشئ حساب Auth (أو يحدّث رمزه إن وُجد) ويعيد معرّفه
async function upsertAuth(id: string, pin: string, authId?: string | null) {
  if (authId) {
    const { error } = await admin.auth.admin.updateUserById(authId, { password: await pwOf(id, pin) });
    if (error) throw error; return authId;
  }
  const { data, error } = await admin.auth.admin.createUser({ email: emailOf(id), password: await pwOf(id, pin), email_confirm: true, app_metadata: { app_id: id } });
  if (error) {
    // الحساب موجود من محاولة سابقة: ابحث عنه وحدّث رمزه
    const { data: list } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
    const ex = list?.users?.find((x) => x.email === emailOf(id));
    if (!ex) throw error;
    await admin.auth.admin.updateUserById(ex.id, { password: await pwOf(id, pin) });
    return ex.id;
  }
  return data.user.id;
}
const nameTaken = async (name: string, except?: string) => {
  const n = name.trim().toLowerCase();
  const { data: p } = await admin.from("profiles").select("id,name");
  const { data: l } = await admin.from("legacy_pins").select("id,name");
  return [...(p || []), ...(l || [])].some((x) => x.id !== except && String(x.name).trim().toLowerCase() === n);
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return fail("method", 405);
  if (!SECRET) return fail("server key missing", 500);
  try {
    const b = await req.json().catch(() => ({}));
    const action = String(b.action || "");

    // الدخول: 5 محاولات خاطئة تقفل الحساب 15 دقيقة؛ يعيد جلسة الدخول للتطبيق
    if (action === "login") {
      const id = String(b.id || ""), pin = b.pin;
      if (!pinOk(pin)) return fail("bad pin");
      const { data: P } = await admin.from("profiles").select("id,auth_id,role").eq("id", id).maybeSingle();
      if (!P || !P.auth_id) return fail("no user", 404);
      // the attempt is counted first, under a lock in the database
      const { data: B, error: be } = await admin.rpc("login_begin", { p_id: id, p_max: MAX_FAILS, p_lock_ms: LOCK_MS });
      if (be) throw be;
      if (B?.error === "no user") return fail("no user", 404);
      if (B?.error === "reset") return fail("reset", 403); // its old password was retired: the management gives it a new PIN
      if (B?.locked) return json({ error: "locked", until: B.until }, 423);
      const end = async (ok: boolean | null) => {
        const { data: E, error: ee } = await admin.rpc("login_end", { p_id: id, p_ok: ok, p_max: MAX_FAILS, p_lock_ms: LOCK_MS });
        if (ee) throw ee;
        return E || {};
      };
      let s;
      try {
        const pw = await pwOf(id, pin);
        s = await grant(emailOf(id), pw);
        // an account still on the first form of 7 Dec (made with the service key, not guessable): moved to the current one
        if (!s) {
          const o = await grant(emailOf(id), await pwV1(id, pin));
          if (o) { await admin.auth.admin.updateUserById(P.auth_id, { password: pw }); s = o; }
        }
      } catch (e) {
        await end(null).catch(() => {}); // Auth busy or down: not a wrong PIN, the attempt is given back
        throw e;
      }
      if (!s) {
        const E = await end(false);
        return E.locked ? json({ error: "locked", until: E.until }, 423) : json({ error: "wrong pin", left: E.left ?? 0 }, 401);
      }
      await end(true);
      return json({ access_token: s.access_token, refresh_token: s.refresh_token, weak: P.role === "admin" && String(pin).length < 6 });
    }

    // أول دخول بعد التحديث: يتحقق من الرمز القديم وينشئ الحساب بنفس الرمز
    if (action === "claim") {
      const id = String(b.id || ""), pin = b.pin;
      if (!pinOk(pin)) return fail("bad pin");
      const { data: L } = await admin.from("legacy_pins").select("*").eq("id", id).maybeSingle();
      if (!L) return fail("no legacy", 404);
      // the attempt is counted first, under a lock in the database (legacy_claim_begin, security2-setup.sql), so
      // attempts sent together cannot pass the limit of 10
      const { data: B, error: be } = await admin.rpc("legacy_claim_begin", { p_id: id, p_max: 10 });
      if (be) throw be;
      if (B?.locked) return fail("locked", 423);
      if (B?.error) return fail("no legacy", 404);
      if ((await legacyHash(id, pin)) !== L.h) return fail("wrong pin", 401);
      const authId = await upsertAuth(id, pin);
      const { error } = await admin.from("profiles").upsert({ id, auth_id: authId, name: L.name, role: ROLES.includes(L.role) ? L.role : "admin", data: L.data || {}, updated_at: new Date().toISOString() });
      if (error) return fail(error.message, 500);
      await admin.from("legacy_pins").delete().eq("id", id);
      return json({ ok: true });
    }

    // أول مستخدم على الإطلاق (قاعدة فارغة). مغلق إلا إذا فُتح صراحةً على الخادم (ALLOW_BOOTSTRAP=1 في أسرار
    // الدوال)، فلا يستطيع أحد إنشاء مدير لو فرغت القاعدة يوماً (Dec 2026 review)
    if (action === "bootstrap") {
      if (Deno.env.get("ALLOW_BOOTSTRAP") !== "1") return fail("bootstrap closed", 403);
      const name = String(b.name || "").trim(), pin = b.pin;
      if (!name || !pinOk(pin)) return fail("bad input");
      const { count: c1 } = await admin.from("profiles").select("id", { count: "exact", head: true });
      const { count: c2 } = await admin.from("legacy_pins").select("id", { count: "exact", head: true });
      if ((c1 || 0) + (c2 || 0) > 0) return fail("already set up", 409);
      const id = newId(); const authId = await upsertAuth(id, pin);
      await admin.from("profiles").insert({ id, auth_id: authId, name, role: "admin", data: {} });
      return json({ ok: true, id });
    }

    const me = await caller(req);
    if (!me) return fail("not signed in", 401);
    const isAdmin = me.role === "admin";

    if (action === "setPin") {
      const id = String(b.id || me.id), pin = b.pin, self = id === me.id;
      if (!pinOk(pin)) return fail("bad pin");
      if (!self && !isAdmin) return fail("forbidden", 403);
      const { data: P } = await admin.from("profiles").select("*").eq("id", id).maybeSingle();
      if (P && !pinOkFor(P.role, pin)) return fail("admin pin 6", 400);
      if (P) {
        await upsertAuth(id, pin, P.auth_id);
        const nd = { ...(P.data || {}), mustChange: !self }; delete nd.fails; delete nd.lockUntil; delete nd.pwReset;
        await admin.from("profiles").update({ data: nd, updated_at: new Date().toISOString() }).eq("id", id);
        return json({ ok: true });
      }
      // مستخدم قديم لم يدخل بعد: أنشئ حسابه مباشرة بالرمز الجديد
      const { data: L } = await admin.from("legacy_pins").select("*").eq("id", id).maybeSingle();
      if (!L) return fail("no user", 404);
      const authId = await upsertAuth(id, pin);
      await admin.from("profiles").upsert({ id, auth_id: authId, name: L.name, role: L.role, data: { ...(L.data || {}), mustChange: !self } });
      await admin.from("legacy_pins").delete().eq("id", id);
      return json({ ok: true });
    }

    if (!isAdmin) return fail("forbidden", 403);

    if (action === "create") {
      const name = String(b.name || "").trim(), role = String(b.role || ""), pin = b.pin;
      if (!name || !ROLES.includes(role) || !pinOk(pin)) return fail("bad input");
      if (!pinOkFor(role, pin)) return fail("admin pin 6", 400);
      if (await nameTaken(name)) return fail("name exists", 409);
      const id = newId(); const authId = await upsertAuth(id, pin);
      const { error } = await admin.from("profiles").insert({ id, auth_id: authId, name, role, data: { mustChange: true } });
      if (error) { await admin.auth.admin.deleteUser(authId); return fail(error.message, 500); }
      return json({ ok: true, id });
    }

    if (action === "update") {
      const id = String(b.id || "");
      const { data: P } = await admin.from("profiles").select("*").eq("id", id).maybeSingle();
      const { data: L } = P ? { data: null } : await admin.from("legacy_pins").select("*").eq("id", id).maybeSingle();
      const cur = P || L; if (!cur) return fail("no user", 404);
      const patch: Record<string, unknown> = {};
      if (b.role !== undefined) { if (!ROLES.includes(b.role)) return fail("bad role"); if (id === me.id) return fail("own role", 400); patch.role = b.role; }
      if (b.name !== undefined) { const nm = String(b.name).trim(); if (!nm) return fail("bad name"); if (await nameTaken(nm, id)) return fail("name exists", 409); patch.name = nm; }
      const flags: Record<string, unknown> = { ...(cur.data || {}) };
      for (const k of ["canBackup", "notifyLow", "notifySalary"]) if (b[k] !== undefined) flags[k] = !!b[k];
      // the documents and payroll rights: given or taken by Hesham and GM only (those in cu_editors)
      if (b.permDocs !== undefined || b.permPay !== undefined) {
        const { data: ed } = await admin.from("cu_editors").select("profile_id").eq("profile_id", me.id).maybeSingle();
        if (!ed) return fail("only the full-access accounts give these rights", 403);
        for (const k of ["permDocs", "permPay"]) if (b[k] !== undefined) flags[k] = !!b[k];
      }
      patch.data = flags;
      const { error } = await admin.from(P ? "profiles" : "legacy_pins").update(patch).eq("id", id);
      if (error) return fail(error.message, 500);
      return json({ ok: true });
    }

    if (action === "delete") {
      const id = String(b.id || "");
      if (id === me.id) return fail("self", 400);
      const { data: P } = await admin.from("profiles").select("*").eq("id", id).maybeSingle();
      if (P) { if (P.auth_id) await admin.auth.admin.deleteUser(P.auth_id); await admin.from("profiles").delete().eq("id", id); }
      else await admin.from("legacy_pins").delete().eq("id", id);
      return json({ ok: true });
    }

    return fail("unknown action");
  } catch (e) {
    return fail(String((e as Error)?.message || e), 500);
  }
});
