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
];
S.schema = undefined; // undefined: not asked yet; null: the check itself is not on the server yet
function schemaPanel() {
  if (!isAdmin() || S.mode !== "db" || !window.__schema) return "";
  if (S.schema === undefined) {
    S.schema = "loading";
    window.__schema().then((v) => { S.schema = v; if (S.view === "settings") render(); }).catch(() => { S.schema = null; });
  }
  const st = S.schema && S.schema !== "loading" ? S.schema : null;
  const rows = SCHEMA_FILES.map(([f, l]) => {
    const ok = st ? st[f] === true : null;
    return `<div class="setline"><span>${tr(l)} <span class="small muted" dir="ltr">${f}.sql</span></span><b class="${ok ? "pos" : ok === false ? "neg" : "muted"}">${ok ? "✓" : ok === false ? "⚠️ " + tr("لم يُشغَّل") : "—"}</b></div>`;
  }).join("");
  const missing = st ? SCHEMA_FILES.filter(([f]) => st[f] !== true).length : 0;
  return `<details class="panel"><summary style="cursor:pointer;font-weight:600">🗄️ ${tr("قاعدة البيانات")}${missing ? ` <span class="chip bad">${missing}</span>` : ""}</summary>
   ${S.schema === "loading" ? `<p class="small muted" style="margin:0">⏳</p>` : st ? rows : `<p class="small muted" style="margin:0">${tr("الفحص غير متاح بعد: شغّل أحد الملفات audit-setup.sql أو payroll-setup.sql أو limits-setup.sql، فيظهر هنا ما شُغِّل وما لم يُشغَّل.")}</p>`}
   ${window.__accountsOld ? `<p class="small neg" style="margin:0">⚠️ ${tr("دالة accounts على الخادم قديمة: انشر accounts.ts ليعمل إقفال الدخول بعد المحاولات الخاطئة.")}</p>` : ""}
   ${missing ? `<p class="small muted" style="margin:0">${tr("شغّل الملف الناقص في Supabase: SQL Editor ← New query ← الصق ← Run.")}</p>` : ""}</details>`;
}

Object.entries({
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
  "شغّل الملف الناقص في Supabase: SQL Editor ← New query ← الصق ← Run.": "Run the missing file in Supabase: SQL Editor → New query → paste → Run.",
  "السجل": "History",
  "أنشأها": "created it",
  "حذفها": "deleted it",
  "عدّلها": "changed it",
  "غير معروف": "unknown",
  "جارٍ التحميل…": "Loading…",
  "لا توجد تعديلات مسجّلة بعد. السجل يبدأ من يوم تفعيله.": "No changes recorded yet. The history starts the day it is switched on.",
  "سجل التعديلات غير مفعّل بعد: شغّل ملف audit-setup.sql مرة واحدة في Supabase.": "The change history is not switched on yet: run audit-setup.sql once in Supabase.",
  "تعذر تحميل السجل": "Could not load the history",
  "نسخة خارجية مشفّرة": "Encrypted offsite backup",
  "اكتب كلمة مرور النسخ الخارجية (BACKUP_PASSWORD) لفتحها.": "Type the offsite backup password (BACKUP_PASSWORD) to open it.",
  "فتح النسخة": "Open the backup",
  "كلمة مرور النسخة غير صحيحة، أو الملف تالف": "Wrong backup password, or the file is damaged",
}).forEach(([k, v]) => {
  if (EN[k] === undefined) EN[k] = v;
});
