/* ---------- سجل التعديلات (Dec 2026) ----------
   The server writes every insert, change and deletion of custody entries, documents and settings into audit_log
   (audit-setup.sql); only Hosham and GM can read it. «🕘 السجل» on an entry or a document shows its history:
   who, when, and each field before → after. */
S.audit = null; // {tbl,id,busy,rows,err}
const AUDIT_LBL = {
  amount: "المبلغ",
  supplier: "المورد",
  date: "التاريخ",
  desc: "البيان",
  cat: "البند",
  pay: "الدفع",
  holder: "دُفعت من",
  target: "على حساب",
  vat: "الضريبة",
  supTrn: "TRN المورد",
  invNo: "رقم الفاتورة",
  rev: "المراجعة",
  ok: "محفوظة",
  fileId: "الصورة",
  to: "إلى",
  method: "طريقة السداد",
  vatCo: "باسم الشركة",
  salRows: "تفاصيل المرتبات",
  salCarryAmt: "المرحّل",
  salMonth: "الشهر",
  status: "الحالة",
  no: "الرقم",
  total: "الإجمالي",
  party: "العميل",
  items: "البنود",
  staff: "الموظفون",
  payAppr: "اعتماد المرتبات",
  payDraft: "مسودات المرتبات",
  payCarry: "المرحّل الثابت",
  kind: "النوع",
  by: "صوّرها",
};
const AUDIT_SKIP = new Set(["updatedAt", "createdAt", "reading", "notified", "hv", "hvm", "vatCoHand", "dupOk"]);
const auditCan = () => !!window.__audit && (typeof cuEditor === "function" ? cuEditor() : isAdmin());
const auditBtn = (tbl, id) =>
  auditCan() ? `<button class="ghost" data-act="auditopen" data-tbl="${esc(tbl)}" data-id="${esc(id)}">🕘 ${tr("السجل")}</button>` : "";
function auditVal(k, v) {
  if (v == null || v === "") return "—";
  if (k === "amount" || k === "vat" || k === "total" || k === "salCarryAmt") return money(v);
  if (k === "rev") return v && v.by ? `✓ ${v.by}` : "✓";
  if (k === "ok") return v ? "✓" : "✗";
  if (k === "fileId") return tr("صورة");
  if (k === "salRows" && Array.isArray(v)) return `${v.length} ${tr("موظف")} · ${money(v.reduce((a, r) => a + n(r.amount), 0))}`;
  if (typeof v === "object") return Array.isArray(v) ? `${v.length} ${tr("عنصر")}` : tr("(تفاصيل)");
  const s = String(v);
  return s.length > 60 ? s.slice(0, 60) + "…" : s;
}
function auditLine(r) {
  const o = r.old || {},
    nw = r.new || {},
    when = new Date(r.at);
  const t = `${ldate(when)} ${pad2(when.getHours())}:${pad2(when.getMinutes())}`;
  const op = r.op === "insert" ? tr("أنشأها") : r.op === "delete" ? tr("حذفها") : tr("عدّلها");
  const keys =
    r.op === "update"
      ? [...new Set([...Object.keys(o), ...Object.keys(nw)])].filter(
          (k) => !AUDIT_SKIP.has(k) && JSON.stringify(o[k]) !== JSON.stringify(nw[k]),
        )
      : [];
  const body =
    r.op === "update"
      ? keys
          .map(
            (k) =>
              `<div class="small"><b>${tr(AUDIT_LBL[k] || k)}</b>: <span class="neg">${esc(auditVal(k, o[k]))}</span> ← <span class="pos">${esc(auditVal(k, nw[k]))}</span></div>`,
          )
          .join("")
      : r.op === "delete"
        ? `<div class="small muted">${esc(auditVal("amount", o.amount))} ${o.supplier ? "· " + esc(o.supplier) : ""}</div>`
        : `<div class="small muted">${nw.amount != null ? esc(auditVal("amount", nw.amount)) : ""} ${nw.supplier ? "· " + esc(nw.supplier) : ""}</div>`;
  if (r.op === "update" && !keys.length) return "";
  return `<div class="audline"><div class="small"><b><bdi class="u">${esc(r.actor_name || tr("غير معروف"))}</bdi></b> ${op} · <span class="num">${esc(t)}</span></div>${body}</div>`;
}
function auditBox(tbl, id) {
  const A = S.audit;
  if (!A || A.tbl !== tbl || A.id !== id) return "";
  return `<div class="full auditbox"><div class="row" style="justify-content:space-between;align-items:center"><b>🕘 ${tr("سجل التعديلات")}</b><button class="ghost xs" data-act="auditclose">✕</button></div>
   ${
     A.busy
       ? `<p class="small muted" style="margin:0">⏳ ${tr("جارٍ التحميل…")}</p>`
       : A.err
         ? `<p class="small neg" style="margin:0">${esc(A.err)}</p>`
         : (A.rows || []).map(auditLine).join("") ||
           `<p class="small muted" style="margin:0">${tr("لا توجد تعديلات مسجّلة بعد. السجل يبدأ من يوم تفعيله.")}</p>`
   }</div>`;
}
async function auditLoad(tbl, id) {
  S.audit = { tbl, id, busy: true };
  render();
  try {
    const rows = await window.__audit(tbl, id);
    if (S.audit && S.audit.id === id) S.audit = { tbl, id, rows };
  } catch (e) {
    const m = String((e && (e.message || e.code)) || "");
    if (S.audit && S.audit.id === id)
      S.audit = {
        tbl,
        id,
        err: /audit_of|PGRST20|does not exist|schema cache/i.test(m)
          ? tr("سجل التعديلات غير مفعّل بعد: شغّل ملف audit-setup.sql مرة واحدة في Supabase.")
          : tr("تعذر تحميل السجل") + ": " + m.slice(0, 80),
      };
  }
  render();
}
app.addEventListener("click", (e) => {
  const b = e.target.closest("[data-act]");
  if (!b) return;
  const a = b.dataset.act;
  if (a === "auditopen") {
    e.preventDefault();
    e.stopPropagation();
    if (S.audit && S.audit.id === b.dataset.id) {
      S.audit = null;
      render();
      return;
    }
    auditLoad(b.dataset.tbl, b.dataset.id);
  } else if (a === "auditclose") {
    e.preventDefault();
    S.audit = null;
    render();
  }
});

/* ---------- ما شُغِّل على قاعدة البيانات (Dec 2026) ----------
   Settings → «🗄️ قاعدة البيانات»: each setup file, seen as run or not by the database itself (schema_status()),
   and whether the accounts function on the server is the current one. Full-access users only. */
const SCHEMA_FILES = [
  ["security-setup", "الحسابات والصلاحيات"],
  ["backup-setup", "النسخ الاحتياطي اليومي"],
  ["reminders-setup", "تذكير المرتبات"],
  ["docs-setup", "المستندات وترقيمها"],
  ["custody-guard", "حماية الفواتير"],
  ["audit-setup", "سجل التعديلات"],
  ["payroll-setup", "المرتبات في جداول مستقلة"],
  ["limits-setup", "حدود القراءة والإشعارات"],
  ["stability-setup", "الاستقرار: نسخة التطبيق وسجل الأخطاء"],
  ["ledger-setup", "الحسابات في الخادم: العُهد والموردون والمرتبات والضريبة"],
  ["security2-setup", "الدفعة الثانية من الأمان"],
  ["vo-setup", "اعتماد العميل للإضافات من رابط"],
  ["perms-setup", "صلاحيات الوثائق والمرتبات"],
];
S.schema = undefined; // undefined: not asked yet; null: the check itself is not on the server yet
function schemaPanel() {
  if (!isAdmin() || S.mode !== "db" || !window.__schema) return "";
  if (S.schema === undefined) {
    S.schema = "loading";
    window
      .__schema()
      .then((v) => {
        S.schema = v;
        if (S.view === "settings") render();
      })
      .catch(() => {
        S.schema = null;
      });
    if (window.__roles)
      window
        .__roles()
        .then((v) => {
          S.roles = v;
          if (S.view === "settings") render();
        })
        .catch(() => {});
  }
  const roleWarn = rolesWarning();
  const st = S.schema && S.schema !== "loading" ? S.schema : null;
  const rows = SCHEMA_FILES.map(([f, l]) => {
    const ok = st ? st[f] === true : null;
    return `<div class="setline"><span>${tr(l)} <span class="small muted" dir="ltr">${f}.sql</span></span><b class="${ok ? "pos" : ok === false ? "neg" : "muted"}">${ok ? "✓" : ok === false ? "⚠️ " + tr("لم يُشغَّل") : "—"}</b></div>`;
  }).join("");
  const missing = (st ? SCHEMA_FILES.filter(([f]) => st[f] !== true).length : 0) + (roleWarn ? 1 : 0);
  return `<details class="panel"><summary style="cursor:pointer;font-weight:600">🗄️ ${tr("قاعدة البيانات")}${missing ? ` <span class="chip bad">${missing}</span>` : ""}</summary>
   ${S.schema === "loading" ? `<p class="small muted" style="margin:0">⏳</p>` : st ? rows : `<p class="small muted" style="margin:0">${tr("الفحص غير متاح بعد: شغّل أحد الملفات audit-setup.sql أو payroll-setup.sql أو limits-setup.sql، فيظهر هنا ما شُغِّل وما لم يُشغَّل.")}</p>`}
   ${roleWarn ? `<p class="small neg" style="margin:0">⚠️ ${roleWarn}</p>` : ""}
   ${balLine()}
   ${missing ? `<p class="small muted" style="margin:0">${tr("الملف الناقص يُنشر تلقائياً مع التحديث القادم.")}</p>` : ""}</details>`;
}

/* The two special rights (editing invoices: Hesham and GM; approving the payroll: GM) are kept by account. If an
   account were made again, the right would stay with the old one: warned here (Dec 2026 review). */
S.roles = null;
function rolesWarning() {
  const r = S.roles;
  if (!r) return "";
  const out = [];
  if (!(r.editors || []).length) out.push(tr("لا يوجد حساب مسجَّل لتعديل الفواتير ومراجعتها"));
  else if (r.editorsGone) out.push(tr("صلاحية تعديل الفواتير مسجَّلة لحساب محذوف"));
  if (!(r.gm || []).length) out.push(tr("لا يوجد حساب مسجَّل لاعتماد المرتبات (GM)"));
  else if (r.gmGone) out.push(tr("صلاحية اعتماد المرتبات مسجَّلة لحساب محذوف"));
  return out.length ? out.join(" · ") + " — " + tr("أخبر المبرمج ليصحّحها في قاعدة البيانات.") : "";
}

Object.entries({
  "لا يوجد حساب مسجَّل لتعديل الفواتير ومراجعتها": "No account is set to edit and review invoices",
  "صلاحية تعديل الفواتير مسجَّلة لحساب محذوف": "The invoice-editing right points to a deleted account",
  "لا يوجد حساب مسجَّل لاعتماد المرتبات (GM)": "No account is set to approve the payroll (GM)",
  "صلاحية اعتماد المرتبات مسجَّلة لحساب محذوف": "The payroll-approval right points to a deleted account",
  "أخبر المبرمج ليصحّحها في قاعدة البيانات.": "Ask the developer to correct it in the database.",
  "قاعدة البيانات": "Database",
  "الحسابات والصلاحيات": "Accounts and permissions",
  "النسخ الاحتياطي اليومي": "Daily backups",
  "تذكير المرتبات": "Salaries reminder",
  "المستندات وترقيمها": "Documents and numbering",
  "حماية الفواتير": "Invoice protection",
  "سجل التعديلات": "Change history",
  "المرتبات في جداول مستقلة": "Payroll in its own tables",
  "حدود القراءة والإشعارات": "Reading and notification limits",
  "لم يُشغَّل": "not run",
  "الفحص غير متاح بعد: شغّل أحد الملفات audit-setup.sql أو payroll-setup.sql أو limits-setup.sql، فيظهر هنا ما شُغِّل وما لم يُشغَّل.":
    "This check is not available yet: run audit-setup.sql, payroll-setup.sql or limits-setup.sql, and what has and has not been run shows here.",
  "دالة accounts على الخادم قديمة: انشر accounts.ts ليعمل إقفال الدخول بعد المحاولات الخاطئة.":
    "The accounts function on the server is out of date: deploy accounts.ts so sign-in locks after wrong PINs.",
  "شغّل الملف الناقص في Supabase: SQL Editor ← New query ← الصق ← Run.":
    "Run the missing file in Supabase: SQL Editor → New query → paste → Run.",
  السجل: "History",
  أنشأها: "created it",
  حذفها: "deleted it",
  عدّلها: "changed it",
  "غير معروف": "unknown",
  "جارٍ التحميل…": "Loading…",
  "لا توجد تعديلات مسجّلة بعد. السجل يبدأ من يوم تفعيله.": "No changes recorded yet. The history starts the day it is switched on.",
  "سجل التعديلات غير مفعّل بعد: شغّل ملف audit-setup.sql مرة واحدة في Supabase.":
    "The change history is not switched on yet: run audit-setup.sql once in Supabase.",
  "تعذر تحميل السجل": "Could not load the history",
  "أرصدة العُهد في الخادم": "Custody balances on the server",
  "الحسابات في الخادم: العُهد والموردون والمرتبات والضريبة": "Figures on the server: custody, suppliers, payroll, VAT",
  "أرصدة العُهد والموردين والمرتبات والضريبة مطابقة لحساب الخادم": "Custody, supplier, payroll and VAT figures match the server's",
  "فرق بين التطبيق والخادم": "The app and the server differ",
  المورد: "Supplier",
  الموقع: "Site",
  "الملف الناقص يُنشر تلقائياً مع التحديث القادم.": "The missing file is deployed automatically with the next update.",
  "الاستقرار: نسخة التطبيق وسجل الأخطاء": "Stability: app version and error log",
  "نسخة جديدة من التطبيق متاحة. حدّثه الآن، فالنسخة الحالية لا تستطيع الحفظ.":
    "A new version of the app is available. Update now: this copy cannot save.",
  "تحديث الآن": "Update now",
  "أخطاء التطبيق": "App errors",
  "سجل الأخطاء غير مفعّل بعد على قاعدة البيانات.": "The error log is not switched on in the database yet.",
  "لا توجد أخطاء مسجّلة.": "No errors recorded.",
  "عدّل شخص آخر هذه الحركة قبلك، فعُرضت آخر نسخة منها. أعد تعديلك إن لزم.":
    "Someone else changed this entry first, so its latest version is shown. Make your change again if needed.",
  "نسخة التطبيق قديمة: حدّثه ثم أعد المحاولة": "This copy of the app is out of date: update it, then try again",
  "عدّل شخص آخر هذا المستند قبلك. أغلقه وافتحه لترى آخر نسخة، ثم أعد تعديلك.":
    "Someone else changed this document first. Close and reopen it to see the latest version, then make your change again.",
  "نسخة خارجية مشفّرة": "Encrypted offsite backup",
  "اكتب كلمة مرور النسخ الخارجية (BACKUP_PASSWORD) لفتحها.": "Type the offsite backup password (BACKUP_PASSWORD) to open it.",
  "فتح النسخة": "Open the backup",
  "كلمة مرور النسخة غير صحيحة، أو الملف تالف": "Wrong backup password, or the file is damaged",
}).forEach(([k, v]) => {
  if (EN[k] === undefined) EN[k] = v;
});

/* ---------- الاستقرار (Dec 2026): نسخة التطبيق، وسجل الأخطاء ----------
   • A copy older than the database's minimum may not save (stability-setup.sql): a bar asks to reload, checked at
     sign-in, every 10 minutes, when the app comes back to the screen, and whenever a save is refused for it.
   • Errors on any phone go to app_errors (at most 10 a session, each message once); Hosham and GM see them in
     Settings → «🐞 أخطاء التطبيق». */
function appStale(on) {
  S.appStale = !!on;
  let bar = document.getElementById("stalebar");
  if (!on) {
    if (bar) bar.remove();
    return;
  }
  if (bar) return;
  bar = document.createElement("div");
  bar.id = "stalebar";
  bar.setAttribute("role", "alert");
  bar.innerHTML = `<span>🔄 ${tr("نسخة جديدة من التطبيق متاحة. حدّثه الآن، فالنسخة الحالية لا تستطيع الحفظ.")}</span><button class="primary" id="stalego">${tr("تحديث الآن")}</button>`;
  document.body.appendChild(bar);
  document.getElementById("stalego").addEventListener("click", () => location.reload());
}
function appStaleCheck() {
  if (!window.__appStale || !S.user) return;
  window
    .__appStale()
    .then((v) => {
      if (v === true) appStale(true);
    })
    .catch(() => {});
}
setInterval(appStaleCheck, 10 * 60 * 1000);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") appStaleCheck();
});

const errSeen = new Set();
function reportError(msg, stack, place) {
  msg = String(msg || "").slice(0, 500);
  if (!msg || errSeen.has(msg) || errSeen.size >= 10) return;
  if (/ResizeObserver|Script error\.?$|chrome-extension|moz-extension/i.test(msg + " " + (stack || ""))) return;
  errSeen.add(msg);
  if (window.__logError) window.__logError({ msg, stack: String(stack || ""), place: place || S.view + (S.cur ? ":" + S.cur : "") });
}
window.addEventListener("error", (e) => reportError(e.message, e.error && e.error.stack));
window.addEventListener("unhandledrejection", (e) => {
  const r = e.reason;
  reportError((r && (r.message || r.code)) || String(r), r && r.stack);
});

S.errList = undefined;
function errorsPanel() {
  if (!(typeof cuEditor === "function" ? cuEditor() : isAdmin()) || S.mode !== "db" || !window.__errors) return "";
  const L = Array.isArray(S.errList) ? S.errList : [];
  return `<details class="panel" ${S.errOpen ? "open" : ""}><summary style="cursor:pointer;font-weight:600" data-act="erropen">🐞 ${tr("أخطاء التطبيق")}${L.length ? ` <span class="chip bad">${L.length}</span>` : ""}</summary>
   ${
     S.errList === "loading"
       ? `<p class="small muted" style="margin:0">⏳</p>`
       : S.errList === null
         ? `<p class="small muted" style="margin:0">${tr("سجل الأخطاء غير مفعّل بعد على قاعدة البيانات.")}</p>`
         : L.length
           ? L.map(
               (e) =>
                 `<div class="audline"><div class="small"><b><bdi class="u">${esc(e.name || "—")}</bdi></b> · <span class="num">${esc(String(e.at).slice(0, 16).replace("T", " "))}</span> · <span class="muted">${esc(e.place || "")}</span></div><div class="small neg" dir="ltr">${esc(e.msg)}</div></div>`,
             ).join("")
           : `<p class="small muted" style="margin:0">✓ ${tr("لا توجد أخطاء مسجّلة.")}</p>`
   }</details>`;
}
app.addEventListener("click", (e) => {
  const b = e.target.closest('[data-act="erropen"]');
  if (!b) return;
  e.preventDefault();
  S.errOpen = !S.errOpen;
  if (S.errOpen && !Array.isArray(S.errList)) {
    S.errList = "loading";
    window
      .__errors()
      .then((L) => {
        S.errList = L;
        render();
      })
      .catch(() => {
        S.errList = null;
        render();
      });
  }
  render();
});

/* ---------- مطابقة أرصدة العُهد مع الخادم (المرحلة ١، Dec 2026) ----------
   The server computes the custody balances too (ledger-setup.sql). Until its figure becomes the one used, the app
   compares: a few seconds after the custody changes, and every 5 minutes, when nothing is waiting to be saved.
   A difference counts only if the next check shows the same one; it is then listed in Settings → قاعدة البيانات
   and logged once in the error log, so it can be traced before the server's figure is relied on. */
S.balChk = null; // {at, ok, diffs:[{h,app,srv}]}
let balPrev = "",
  balTimer = null;
const balRound = (v) => Math.round(n(v) * 100) / 100;
function balPending() {
  // cuT also holds the low-balance and idle reminders (keys starting with «_»): those are not saves
  return (
    Object.values(cuPend).some((v) => v > 0) ||
    Object.entries(cuT).some(([k, v]) => v && !k.startsWith("_")) ||
    Object.keys(cuRetry).length > 0 ||
    Object.keys(S.payPend || {}).length > 0
  );
}
/* Phase 1, items 2–4 (Dec 2026): the same comparison for the supplier balances, the payroll totals of this month and
   the last (Hesham and GM), and the VAT of this quarter and the last. Labels are in the diff's «h». */
const LEDGER_PAY = ["bank", "cash", "carry", "total"],
  LEDGER_VAT = ["sNet", "sVat", "pNet", "pVat"];
async function ledgerDiffs(cmp) {
  if (!window.__ledger) return;
  const months = [prevMonthOf(today()), curMonth()],
    quarters = vatQuarters(2),
    withPay = S.payDb === true && payCan();
  const srep = srepDefault();
  const srv = await window.__ledger(months, quarters, withPay, srep).catch(() => null);
  if (!srv) return;
  if (srv.sup) {
    const app = {};
    cuSuppliers().forEach((s) => {
      if (Math.abs(s.bal) > 0.001) app[s.key] = s.bal;
    });
    const names = Object.fromEntries(cuSuppliers().map((s) => [s.key, s.name]));
    new Set([...Object.keys(app), ...Object.keys(srv.sup).filter((k) => Math.abs(n(srv.sup[k])) > 0.001)]).forEach((k) =>
      cmp(tr("المورد") + " " + (names[k] || k), app[k] || 0, srv.sup[k] || 0),
    );
  }
  months.forEach((m) => {
    const s = srv.pay[m];
    if (!s) return;
    const T = payTotals(m),
      a = { bank: T.bankT, cash: T.cashT, carry: T.carry, total: T.total };
    LEDGER_PAY.forEach((f) => cmp(`${tr("مرتبات")} ${m} ${f}`, a[f], s[f]));
  });
  // the last half-month's sites report, site by site
  if (srv.sites && Array.isArray(srv.sites.sites)) {
    const app = Object.fromEntries(siteReport(srep.from, srep.to).sites.map((x) => [x.id, x])),
      ss = Object.fromEntries(srv.sites.sites.map((x) => [x.id, x]));
    new Set([...Object.keys(app), ...Object.keys(ss)]).forEach((id) => {
      const a = app[id] || {},
        s = ss[id] || {},
        nm = (S.sites[id] || {}).name || id;
      ["recvP", "spentP", "recvAll", "spentAll"].forEach((f) => cmp(`${tr("الموقع")} ${nm} ${f}`, a[f] || 0, s[f] || 0));
    });
  }
  quarters.forEach((q) => {
    const s = srv.vat[q.key];
    if (!s) return;
    const d = vatData(q);
    LEDGER_VAT.forEach((f) => cmp(`${tr("الضريبة")} ${q.key} ${f}`, d[f], s[f]));
  });
}
async function balCheck() {
  if (!isAdmin() || S.mode !== "db" || !S.cuLoaded || !window.__balances) return;
  if (balPending()) {
    balSoon();
    return;
  }
  const srv = await window.__balances().catch(() => null);
  if (!srv || srv.main == null) return;
  if (balPending()) {
    balSoon();
    return;
  }
  const names = new Set([...holders(), ...Object.keys(srv.holders || {})]);
  const diffs = [];
  const cmp = (h, a, b) => {
    if (Math.abs(balRound(a) - balRound(b)) > 0.009) diffs.push({ h, app: balRound(a), srv: balRound(b) });
  };
  cmp("main", holderBal("main"), srv.main);
  names.forEach((h) => cmp(h, holderBal(h), (srv.holders || {})[h] || 0));
  await ledgerDiffs(cmp);
  if (balPending()) {
    balSoon();
    return;
  }
  const key = JSON.stringify(diffs);
  const steady = key === balPrev;
  balPrev = key;
  if (diffs.length && !steady) {
    // seen once: read everything again from the server, then look again before calling it a difference
    if (window.__reloadNow) await window.__reloadNow().catch(() => {});
    balSoon();
    return;
  }
  S.balChk = { at: Date.now(), ok: !diffs.length, diffs };
  if (diffs.length)
    reportError("ledger differs from the server: " + diffs.map((d) => `${d.h} app ${d.app} server ${d.srv}`).join("; "), "", "balance");
  if (S.view === "settings") render();
}
function balSoon() {
  clearTimeout(balTimer);
  balTimer = setTimeout(balCheck, 8000);
}
setInterval(balCheck, 5 * 60 * 1000);
function balLine() {
  const c = S.balChk;
  if (!c) return "";
  const t = new Date(c.at).toTimeString().slice(0, 5);
  return c.ok
    ? `<p class="small pos" style="margin:0">⚖️ ${tr("أرصدة العُهد والموردين والمرتبات والضريبة مطابقة لحساب الخادم")} · <span class="num">${t}</span></p>`
    : `<p class="small neg" style="margin:0">⚖️ ${tr("فرق بين التطبيق والخادم")}: ${c.diffs.map((d) => `<bdi>${esc(d.h === "main" ? tr("العهدة الرئيسية") : d.h)}</bdi> ${money(d.app)} / ${money(d.srv)}`).join(" · ")}</p>`;
}
