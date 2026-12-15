// Supabase Edge Function: sub-link
// The consultant's page for a submittal (shop drawing, sample) opened from a link, without signing in.
// The long random token in the link is the only key: it reaches that one submittal and nothing else.
// get    → the submittal, short-lived links to its drawing and earlier revisions
// answer → the consultant's code (A/B/C/D), note, name and, optionally, a marked-up file; once only

const URL_ = Deno.env.get("SUPABASE_URL") || "";
const KEY = Deno.env.get("SERVICE_KEY") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const MAX_FILE = 10 * 1024 * 1024;
const TYPES: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "content-type": "application/json" } });
const svc = { apikey: KEY, Authorization: `Bearer ${KEY}` };

async function rpc(name: string, args: unknown) {
  const r = await fetch(`${URL_}/rest/v1/rpc/${name}`, { method: "POST", headers: { ...svc, "content-type": "application/json" }, body: JSON.stringify(args) });
  const t = await r.text();
  if (!r.ok) throw new Error(t.slice(0, 200));
  return t ? JSON.parse(t) : null;
}
async function sign(id: string) {
  if (!id || !/^[A-Za-z0-9_-]{4,80}$/.test(id)) return null;
  try {
    const r = await fetch(`${URL_}/storage/v1/object/sign/media/${id}`, { method: "POST", headers: { ...svc, "content-type": "application/json" }, body: JSON.stringify({ expiresIn: 3600 }) });
    if (!r.ok) return null;
    const d = await r.json();
    const u = d.signedURL || d.signedUrl;
    return u ? (u.startsWith("http") ? u : `${URL_}/storage/v1${u}`) : null;
  } catch (_) {
    return null;
  }
}
// the page gets links, never storage ids
async function present(d: any) {
  if (!d || d.gone) return d;
  const out = { ...d, fileUrl: await sign(d.fileId) };
  delete out.fileId;
  out.hist = await Promise.all((d.hist || []).map(async (h: any) => {
    const x = { ...h, fileUrl: await sign(h.fileId) };
    delete x.fileId;
    return x;
  }));
  return out;
}
const okToken = (t: unknown) => typeof t === "string" && /^[a-f0-9]{40,80}$/.test(t);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method" }, 405);
  let b: any;
  try {
    b = await req.json();
  } catch (_) {
    return json({ error: "body" }, 400);
  }
  if (!okToken(b && b.token)) return json(null);
  try {
    if (b.action === "get") return json(await present(await rpc("sub_get", { p_token: b.token })));
    if (b.action === "answer") {
      if (!["A", "B", "C", "D"].includes(b.code)) return json({ error: "code" }, 400);
      const name = String(b.name || "").trim();
      if (name.length < 2 || name.length > 80) return json({ error: "name" }, 400);
      const cur = await rpc("sub_get", { p_token: b.token });
      if (!cur || cur.gone || cur.answer || cur.stale) return json(await present(cur));
      let fileId = "";
      if (b.file && b.file.data) {
        const ext = TYPES[b.file.type];
        if (!ext) return json({ error: "type" }, 400);
        const bin = Uint8Array.from(atob(String(b.file.data)), (c) => c.charCodeAt(0));
        if (bin.length > MAX_FILE) return json({ error: "size" }, 413);
        fileId = "sub" + Date.now().toString(36) + crypto.randomUUID().replace(/-/g, "").slice(0, 10);
        const up = await fetch(`${URL_}/storage/v1/object/media/${fileId}`, { method: "POST", headers: { ...svc, "content-type": b.file.type, "x-upsert": "false" }, body: bin });
        if (!up.ok) return json({ error: "upload" }, 502);
      }
      const d = await rpc("sub_answer", { p_token: b.token, p_code: b.code, p_note: String(b.note || ""), p_name: name, p_file: fileId });
      return json(await present(d));
    }
    return json({ error: "action" }, 400);
  } catch (e) {
    return json({ error: "server" }, 500);
  }
});
