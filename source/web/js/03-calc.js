const PH = Object.keys(EN).sort((a, b) => b.length - a.length);
let lang = "ar";
try {
  lang = localStorage.getItem("sites-lang") || "ar";
} catch (e) {}
const AR = /[\u0621-\u064A\u0670-\u06D3]/;
const tr = (str) => {
  if (lang !== "en" || !str) return str;
  let o = String(str);
  const t = o.trim();
  if (EN[t] !== undefined) return o.replace(t, EN[t]);
  for (const k of PH) {
    if (!o.includes(k)) continue;
    let r = "",
      i = 0,
      j;
    while ((j = o.indexOf(k, i)) >= 0) {
      const before = o[j - 1] || "",
        after = o[j + k.length] || "";
      r += o.slice(i, j);
      r += AR.test(before) || AR.test(after) ? k : EN[k];
      i = j + k.length;
    }
    o = r + o.slice(i);
  }
  return o;
};
const DATA_EN = {
  شبابيك: "Windows",
  شباك: "Window",
  نوافذ: "Windows",
  أبواب: "Doors",
  باب: "Door",
  ثابت: "Fixed panels",
  "واجهة زجاج": "Glass facade",
  "الطابق الأرضي": "Ground floor",
  "الطابق الأول": "First floor",
  "الطابق الثاني": "Second floor",
  "الطابق الثالث": "Third floor",
  "الطابق الرابع": "Fourth floor",
  "الطابق الخامس": "Fifth floor",
  السطح: "Roof",
  الميزانين: "Mezzanine",
  القبو: "Basement",
  "دفعة مقدمة": "Advance payment",
  "دفعة ثانية": "Second payment",
  "دفعة ثالثة": "Third payment",
  "دفعة أخيرة": "Final payment",
  "بعد التركيب": "After installation",
  "بعد التسليم": "After handover",
  دفعة: "Payment",
  "مشروع جديد": "New project",
  جاري: "In progress",
  متوقف: "On hold",
  منتهي: "Completed",
};
const DATA_AR = Object.fromEntries(Object.entries(DATA_EN).map(([k, v]) => [v.toLowerCase(), k]));
const dEN = (x) => {
  const t = String(x ?? "").trim();
  if (lang === "en") return DATA_EN[t] ?? x;
  return DATA_AR[t.toLowerCase()] ?? x;
};
const U = (x) => `<bdi class="u">${esc(dEN(x))}</bdi>`;
function translate(root) {
  if (lang !== "en") return;
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (w.nextNode()) nodes.push(w.currentNode);
  nodes.forEach((t) => {
    if (!t.parentElement.closest(".u,textarea") && /[\u0600-\u06FF]/.test(t.nodeValue)) t.nodeValue = tr(t.nodeValue);
  });
  root.querySelectorAll("[placeholder],[aria-label],[alt]").forEach((el) =>
    ["placeholder", "aria-label", "alt"].forEach((a) => {
      if (el.hasAttribute(a) && !el.closest(".u")) el.setAttribute(a, tr(el.getAttribute(a)));
    }),
  );
}
const coName = () => (lang === "en" && S.settings.companyEn ? S.settings.companyEn : S.settings.company);

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
/* A number from a stored or typed value. Thousands separators («1,200», «1 200», Arabic «١٬٢٠٠») and Arabic-Indic
   digits are read as they are meant: parseFloat alone read «1,200» as 1 (Dec 2026 review). Text after the number
   («100.5 AED») is ignored, and what is not a number at all counts 0, as before. The server reads amounts the same way
   (js_num in ledger-setup.sql). */
const n = (v) => {
  if (typeof v === "number") return isFinite(v) ? v : 0;
  const t = String(v ?? "")
    .replace(/[\u0660-\u0669]/g, (d) => d.charCodeAt(0) - 0x660)
    .replace(/[\u06f0-\u06f9]/g, (d) => d.charCodeAt(0) - 0x6f0)
    .replace(/\u066b/g, ".")
    .replace(/(\d)[,\u066c\s](?=\d)/g, "$1");
  const x = parseFloat(t);
  return isFinite(x) ? x : 0;
};
const money = (v) => n(v).toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
const today = () => new Date().toISOString().slice(0, 10);
const blobUrl = (id) => (id === "__logo" ? "./logo.png" : window.__pub ? window.__pub(id) : "/_blob/" + id);
const mediaFetch = async (id) => {
  if (window.__mediaBlob && id !== "__logo") return new Response(await window.__mediaBlob(id));
  return fetch(blobUrl(id));
};
window.addEventListener("aseel-media", () => {
  if (!document.activeElement || !document.activeElement.matches("input,textarea,select")) render();
});
function toast(msg) {
  const t = document.createElement("div");
  const m0 = String(msg || "");
  t.className = "toast" + (/^\s*(✓|✅|💾|🔔)/.test(m0) ? " ok" : /^\s*(⛔|❌)|لم يُحفظ|تعذّر|فشل/.test(m0) ? " err" : "");
  t.textContent = tr(msg);
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 2800);
}

function newSite() {
  return {
    id: uid(),
    name: tr("مشروع جديد"),
    client: "",
    location: "",
    engineer: "",
    engPhone: "",
    consultant: "",
    startDate: today(),
    status: "جاري",
    total: 0,
    notes: "",
    coverId: null,
    payments: [],
    items: [
      { id: uid(), name: tr("شبابيك"), qty: 0, fix: 0, sil: 0, glass: 0 },
      { id: uid(), name: tr("أبواب"), qty: 0, fix: 0, sil: 0, glass: 0 },
      { id: uid(), name: tr("ثابت"), qty: 0, fix: 0, sil: 0, glass: 0 },
    ],
    purchases: [],
    photos: [],
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}
const TRIG = [
  ["sign", "عند التوقيع (مقدم)"],
  ["progress", "عند نسبة إنجاز"],
  ["fix", "بعد تثبيت الفريم كاملاً"],
  ["glass", "بعد تركيب الزجاج كاملاً"],
  ["sil", "بعد السيليكون كاملاً"],
  ["handover", "عند التسليم (يدوي)"],
];
/* progress by weight: each item may carry a weight per unit (its area in m² or its value), and each stage a share
   of the work; with none written, every unit and every stage count alike (as before) */
const itemW = (it) => (n(it.w) > 0 ? n(it.w) : 1);
function stageW(s) {
  const w = STAGES.map(([k]) => Math.max(0, n((s.stW || {})[k])));
  return w.some((x) => x > 0) ? w : STAGES.map(() => 1);
}
function itemPct(s, it) {
  const q = n(it.qty),
    sw = stageW(s),
    tot = sw.reduce((a, x) => a + x, 0);
  return q && tot ? Math.round((STAGES.reduce((a, [k], i) => a + sw[i] * Math.min(n(it[k]), q), 0) / (q * tot)) * 100) : 0;
}
function stagePct(s, k) {
  let q = 0,
    d = 0;
  (s.items || []).forEach((it) => {
    q += n(it.qty) * itemW(it);
    d += Math.min(n(it[k]), n(it.qty)) * itemW(it);
  });
  return q ? Math.round((d / q) * 100) : 0;
}
/* ---------- أعمال الموقع (Scopes, Dec 2026) ----------
   A site can be split into works, each with its own quotation, value, VAT, status and payment schedule; a payment
   from the client says which work it is for (p.scope). With no works the site stays as before: one value, one
   schedule. With works, the site's value is the sum of the works' totals. A payment with no work (or one deleted)
   shows as «not assigned» and still counts in the site's received total. */
const r2s = (v) => Math.round(n(v) * 100) / 100;
const hasScopes = (s) => Array.isArray(s.scopes) && s.scopes.length > 0;
const SCOPE_ST = [
  ["wait", "لم يبدأ"],
  ["make", "تصنيع"],
  ["install", "تركيب"],
  ["done", "منجز"],
];
const SCOPE_TRIG = [
  ["sign", "عند التوقيع (مقدم)"],
  ["progress", "عند نسبة إنجاز"],
  ["handover", "عند التسليم"],
];
// a work's value is what the quotation asks of the client (gross, VAT included unless «vat» is false); the value
// before VAT and the VAT come from it. Older entries may hold the value before VAT (net) instead. An amount typed in
// the quotation-number box (the first works were entered so, 15 Dec 2026) counts as the gross until it is moved.
const filled = (v) => v !== undefined && v !== null && String(v).trim() !== "";
const isAmountText = (q) => filled(q) && /^\s*[\d\u0660-\u0669][\d\u0660-\u0669,\u066c.\u066b\s]*$/.test(String(q)) && n(q) > 0;
function scopeGross(sc) {
  if (filled(sc.gross)) return n(sc.gross);
  if (filled(sc.net) && n(sc.net)) return null;
  return isAmountText(sc.quoteNo) ? n(sc.quoteNo) : null;
}
function scopeMoney(sc) {
  const rate = n(sc.rate) || 5,
    g = scopeGross(sc);
  if (g !== null) {
    const total = r2s(g),
      net = sc.vat === false ? total : r2s(total / (1 + rate / 100));
    return { net, vat: r2s(total - net), total };
  }
  const net = r2s(sc.net),
    vat = sc.vat === false ? 0 : r2s((net * rate) / 100);
  return { net, vat, total: r2s(net + vat) };
}
// an amount typed in the quotation-number box is moved to the value box (once, when the site's money tab opens)
function fixScopeAmounts(s) {
  let ch = false;
  (s.scopes || []).forEach((sc) => {
    if (!filled(sc.gross) && !(filled(sc.net) && n(sc.net)) && isAmountText(sc.quoteNo)) {
      sc.gross = n(sc.quoteNo);
      sc.quoteNo = "";
      ch = true;
    }
  });
  return ch;
}
/* ---------- الإضافات (variations, Dec 2026) ----------
   Extra work agreed after the quotation: date, description, amount as asked of the client (VAT included unless «vat»
   is false), reference, and status: approved («ok») or waiting for the client. Only approved ones add to the
   project's value; each is due in full once approved. A payment can be put on an extra (p.scope = "x:<id>"). An extra
   may name the work it belongs to (scope), shown with it; it does not change that work's schedule. */
const extraKey = (x) => "x:" + x.id;
const extraOk = (x) => x.status !== "wait";
function extraMoney(x) {
  const total = r2s(x.gross),
    net = x.vat === false ? total : r2s(total / 1.05);
  return { net, vat: r2s(total - net), total };
}
/* a returned (bounced) cheque was never received: it stays listed, but counts nowhere */
function payOk(p) {
  return p.chqSt !== "bnc";
}
function payList(s) {
  return (s.payments || []).filter(payOk);
}
function extrasCalc(s) {
  const rows = (s.extras || []).map((x) => {
    const m = extraMoney(x),
      recv = r2s(
        payList(s)
          .filter((p) => p.scope === extraKey(x))
          .reduce((a, p) => a + n(p.amount), 0),
      );
    return { x, ...m, ok: extraOk(x), recv, left: r2s(m.total - recv) };
  });
  const sum = (f) => r2s(rows.filter(f).reduce((a, r) => a + r.total, 0));
  return { rows, okSum: sum((r) => r.ok), waitSum: sum((r) => !r.ok) };
}
// a work whose «counted» tick is removed (out: true) still shows, but its value stays out of the project total and nothing on it is due
const scopeIn = (sc) => sc.out !== true;
const baseTotal = (s) => (hasScopes(s) ? r2s(s.scopes.filter(scopeIn).reduce((a, sc) => a + scopeMoney(sc).total, 0)) : n(s.total));
function siteTotal(s) {
  return r2s(baseTotal(s) + extrasCalc(s).okSum);
}
// works and approved extras a payment can be put on
const payTargets = (s) => [
  ...(s.scopes || []).map((x) => [x.id, x.name || tr("عمل")]),
  ...(s.extras || []).filter(extraOk).map((x) => [extraKey(x), tr("إضافة") + ": " + (x.desc || "")]),
];
/* ---------- retention (المحتجز) ----------
   the client holds back a share of every instalment until the maintenance period after handover ends;
   the held share becomes one last instalment, due on that date */
const retRate = (s) => Math.max(0, Math.min(20, n(s.retPct))) / 100;
function retEnd(s) {
  if (!s.handoverDate) return "";
  const d = new Date(s.handoverDate + "T12:00:00");
  if (isNaN(d)) return "";
  d.setMonth(d.getMonth() + (s.maintMonths === "" || s.maintMonths == null ? 12 : n(s.maintMonths)));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
const retIsDue = (s) => {
  const e = retEnd(s);
  return !!e && e <= today();
};
const retLabel = (s) => (retEnd(s) ? `${tr("بعد انتهاء الصيانة")} ${retEnd(s)}` : tr("بعد التسليم وانتهاء الصيانة"));
function retSplit(s, items) {
  const R = retRate(s);
  if (!R || !items.length) return items;
  // the held amount is the rate on the whole; the last instalment takes the cents, so certificate and schedule agree
  const held = r2s(items.reduce((a, it) => a + it.amt, 0) * R);
  let kept = 0;
  const out = items.map((it, j) => {
    const keep = j === items.length - 1 ? r2s(held - kept) : r2s(it.amt * R);
    kept = r2s(kept + keep);
    return { ...it, amt: r2s(it.amt - keep) };
  });
  out.push({ id: "ret", name: `${tr("المحتجز")} ${r2s(R * 100)}%`, pct: "", trigger: "ret", amt: held });
  return out;
}
/* ---------- submittals (سجل الاعتمادات): shop drawings and samples sent to the consultant ---------- */
const SUB_KIND = [
  ["sd", "شوب درويننق"],
  ["ms", "عينة"],
  ["mat", "اعتماد مادة"],
  ["other", "أخرى"],
];
const SUB_ST = [
  ["prep", "قيد التحضير"],
  ["sub", "عند الاستشاري"],
  ["ok", "معتمد"],
  ["okc", "معتمد بملاحظات"],
  ["rej", "مرفوض — يُعاد"],
];
const daysSince = (d) => (d ? Math.floor((new Date(today() + "T12:00:00") - new Date(d + "T12:00:00")) / 864e5) : 0);
// late: with the consultant for more than 7 days without a reply
const subLate = (x) => x.status === "sub" && !!x.subDate && daysSince(x.subDate) > 7;
function scopeCalc(s) {
  const ids = new Set((s.scopes || []).map((x) => x.id));
  const rows = (s.scopes || []).map((sc) => {
    const m = scopeMoney(sc),
      pays = payList(s).filter((p) => p.scope === sc.id),
      recv = r2s(pays.reduce((a, p) => a + n(p.amount), 0));
    let r = recv,
      before = 0;
    const L = sc.sched || [],
      full = L.reduce((a, x) => a + n(x.pct), 0) === 100;
    const base = L.map((x, j) => {
      // when the percentages make 100%, the last payment takes what is left, so the cents add up to the total
      const amt = full && j === L.length - 1 ? r2s(m.total - before) : r2s((m.total * n(x.pct)) / 100);
      before = r2s(before + amt);
      return { ...x, amt };
    });
    const ms = retSplit(s, base).map((x) => {
      const amt = x.amt;
      const due =
          scopeIn(sc) &&
          (x.trigger === "ret"
            ? retIsDue(s)
            : x.trigger === "sign" ||
              (x.trigger === "progress" ? (sc.status === "done" ? 100 : n(sc.pct)) >= (n(x.at) || 100) : sc.status === "done")),
        paid = r2s(Math.max(0, Math.min(r, amt)));
      r = r2s(r - paid);
      const st = paid >= amt && amt > 0 ? "paid" : due ? (paid > 0 ? "partdue" : "due") : paid > 0 ? "part" : "wait";
      return { ...x, amt, paid, left: r2s(amt - paid), due, st };
    });
    return {
      sc,
      out: !scopeIn(sc),
      ...m,
      recv,
      left: r2s(m.total - recv),
      pays,
      ms,
      pctSum: (sc.sched || []).reduce((a, x) => a + n(x.pct), 0),
    };
  });
  (s.extras || []).forEach((x) => ids.add(extraKey(x)));
  const loose = payList(s).filter((p) => !p.scope || !ids.has(p.scope));
  return { rows, loose, looseSum: r2s(loose.reduce((a, p) => a + n(p.amount), 0)) };
}
/* ---------- interim payment certificate (المستخلص) ----------
   work done to date by progress, less retention, less what was received to date */
function ipcCalc(s) {
  const R = retRate(s),
    rows = [];
  if (hasScopes(s))
    scopeCalc(s)
      .rows.filter((r) => !r.out)
      .forEach((r) => {
        const p = r.sc.status === "done" ? 100 : !r.sc.status || r.sc.status === "wait" ? 0 : Math.min(100, n(r.sc.pct));
        rows.push({ name: r.sc.name || tr("عمل"), total: r.total, pct: p, done: r2s((r.total * p) / 100), vatIn: r.sc.vat !== false });
      });
  else {
    const t = baseTotal(s),
      p = Math.min(100, calcBase(s).pct);
    rows.push({ name: tr("العقد"), total: t, pct: p, done: r2s((t * p) / 100), vatIn: true });
  }
  extrasCalc(s)
    .rows.filter((x) => x.ok)
    .forEach((x) =>
      rows.push({ name: `${tr("إضافة")} — ${x.x.desc || ""}`, total: x.total, pct: 100, done: x.total, vatIn: x.x.vat !== false }),
    );
  const cum = r2s(rows.reduce((a, r) => a + r.done, 0)),
    ret = r2s(cum * R),
    recv = r2s(payList(s).reduce((a, p) => a + n(p.amount), 0)),
    amount = r2s(Math.max(0, cum - ret - recv)),
    vatPart = cum ? rows.reduce((a, r) => a + (r.vatIn ? (r.done * 5) / 105 : 0), 0) / cum : 0,
    vat = r2s(amount * vatPart);
  return { rows, cum, R, ret, recv, amount, vat, net: r2s(amount - vat), no: (s.ipcs || []).length + 1, end: retEnd(s) };
}
function schedule(s) {
  if (hasScopes(s)) return [];
  const c0 = calcBase(s);
  // the agreed schedule covers the contract, not the extras: their value and the payments put on them stay apart
  const exIds = new Set((s.extras || []).map(extraKey));
  let r =
    c0.received -
    payList(s)
      .filter((p) => exIds.has(p.scope))
      .reduce((a, p) => a + n(p.amount), 0);
  const tot = baseTotal(s);
  const base = (s.schedule || []).map((m, i) => ({ ...m, i, amt: Math.round((tot * n(m.pct)) / 100) }));
  return retSplit(s, base).map((m, i) => {
    const amt = m.amt;
    if (m.trigger === "ret") {
      const due = retIsDue(s),
        paid = Math.max(0, Math.min(r, amt));
      r -= paid;
      return {
        ...m,
        i,
        paid,
        left: r2s(amt - paid),
        due,
        prog: due ? 100 : 0,
        st: paid >= amt && amt > 0 ? "paid" : due ? (paid > 0 ? "partdue" : "due") : paid > 0 ? "part" : "wait",
      };
    }
    const prog =
      m.trigger === "sign"
        ? 100
        : m.trigger === "progress"
          ? Math.min(100, Math.round((c0.pct / Math.max(1, n(m.at))) * 100))
          : m.trigger === "handover"
            ? m.done
              ? 100
              : 0
            : stagePct(s, m.trigger);
    const due =
      m.trigger === "sign" ||
      (m.trigger === "progress" ? c0.pct >= n(m.at) : m.trigger === "handover" ? !!m.done : stagePct(s, m.trigger) >= 100);
    const paid = Math.max(0, Math.min(r, amt));
    r -= paid;
    const st = paid >= amt && amt > 0 ? "paid" : due ? (paid > 0 ? "partdue" : "due") : paid > 0 ? "part" : "wait";
    return { ...m, i, amt, paid, left: r2s(amt - paid), due, prog, st };
  });
}
function dueAlerts(s) {
  const ex = extrasCalc(s)
    .rows.filter((r) => r.ok && r.left > 0)
    .map((r) => ({
      id: r.x.id,
      name: `${tr("إضافة")} — ${r.x.desc || ""}`,
      left: r.left,
      amt: r.total,
      due: true,
      st: r.recv ? "partdue" : "due",
    }));
  if (hasScopes(s))
    return scopeCalc(s)
      .rows.flatMap((r) =>
        r.ms
          .filter((x) => x.due && x.left > 0)
          .map((x) => ({ ...x, name: `${r.sc.name || tr("عمل")} — ${x.name || tr("دفعة")}`, scope: r.sc.id })),
      )
      .concat(ex);
  return schedule(s)
    .filter((x) => x.due && x.left > 0)
    .concat(ex);
}
function costs(s) {
  const lab = (s.labor || []).reduce((a, l) => a + laborAmt(l), 0),
    oth = (s.otherCosts || []).reduce((a, o) => a + n(o.amount), 0),
    pur = (s.purchases || []).reduce((a, p) => a + n(p.amount), 0);
  const total = siteTotal(s);
  const cost = lab + oth + pur;
  return {
    lab,
    oth,
    pur,
    cost,
    profit: total - cost,
    margin: total ? Math.round(((total - cost) / total) * 100) : 0,
    cash: payList(s).reduce((a, p) => a + n(p.amount), 0) - cost,
  };
}
function laborAmt(l) {
  return l.mode === "amount" ? n(l.amount) : n(l.workers) * n(l.days) * n(l.rate);
}
const calcBase = (s) => calc(s);
function calc(s) {
  const received = payList(s).reduce((a, p) => a + n(p.amount), 0);
  const spent = (s.purchases || []).reduce((a, p) => a + n(p.amount), 0);
  let need = 0,
    done = 0;
  const sw = stageW(s),
    tot = sw.reduce((a, x) => a + x, 0);
  (s.items || []).forEach((it) => {
    const q = n(it.qty),
      w = itemW(it);
    need += q * w * tot;
    STAGES.forEach(([k], i) => (done += Math.min(n(it[k]), q) * w * sw[i]));
  });
  return {
    total: siteTotal(s),
    received,
    remaining: siteTotal(s) - received,
    spent,
    pct: need ? Math.round((done / need) * 100) : 0,
    windows: (s.items || []).reduce((a, i) => a + n(i.qty), 0),
  };
}
const site = () => S.sites[S.cur];
