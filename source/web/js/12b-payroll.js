/* ---------- المرتبات (26 Nov 2026, laid out like the company's own payroll sheet; rules as of Dec 2026) ----------
   Its own section (bottom bar), for Hesham and GM only. Data in its own tables (payroll-setup.sql, see PS() below).
   Each employee: number, name, basic salary, allowances, and how he is paid (bank transfer or cash).
   Each month: advances due that month − absence (days → (basic + allowances) ÷ 30 × days, or an amount typed by hand)
   ± other = net. The sheet has two groups, BANK and CASH, like the paper one.
   Advances are recorded here only (not from the custody), and can be split over several months, starting the month after.
   «مرحّل»: part of one bank-paid salary (Hesham gets 6,000, 4,000 of it is for the cash salaries) is passed on to the
   cash group. So: total = bank + cash; «المرتبات» = total − carried.
   Approval: GM approves the month's sheet (on the server, approve_payroll) before it can be paid; any change after
   approval needs a new approval.
   Paying («صرف»): ONE custody entry «مرتبات <month>» off the main custody, amount = «المرتبات» (bank + cash − carried),
   the bank receipt attached and the breakdown inside. Bank salaries are transferred by Hesham from the main custody,
   so bank and cash both come out of it. The bank's charges are their own entry «رسوم تحويل رواتب البنك», typed by
   hand: reading the receipt only suggests the figure (6 Dec 2026). Older months paid as one entry per employee and a
   carried-amount deposit are merged into this form (payMergeBatches). */
S.payM = null;
S.payOpen = false;
S.staffOpen = false;
// the month's typed values (absence, other, notes) are kept as the month's draft (payroll table, or settings before it)
/* Where payroll lives (Dec 2026): its own tables (payroll-setup.sql) — one row per employee (staff:<id>), per month's
   draft (draft:<month>), the standing carried amount (carry), the approval request (ask:<month>); approvals in
   pay_approvals, written only by the server for GM. Until that file is run, the old place (the shared settings). */
S.payDb = null;
S.payStore = { staff: [], payDraft: {}, payCarry: null, payAsk: {}, payAppr: {} };
S.paySaved = {};
const PS = () => (S.payDb === true ? S.payStore : S.settings);
// rows of the payroll table as they should be now
function payRows() {
  const P = S.payStore,
    out = {};
  (P.staff || []).forEach((e, i) => {
    if (e && e.id) out["staff:" + e.id] = { ...e, ord: i + 1 };
  });
  Object.entries(P.payDraft || {}).forEach(([m, d]) => {
    if (d && Object.keys(d).length) out["draft:" + m] = d;
  });
  if (P.payCarry) out.carry = P.payCarry;
  Object.entries(P.payAsk || {}).forEach(([m, a]) => {
    if (a) out["ask:" + m] = a;
  });
  return out;
}
// save only the rows that changed, so two phones never overwrite each other's work
S.payPend = {}; // rows sent and not yet seen back from the server: id -> {j: JSON or null (deleted), at}
function payFlush() {
  if (S.payDb !== true || !db) return;
  const want = payRows(),
    at = Date.now();
  Object.entries(want).forEach(([id, d]) => {
    const j = JSON.stringify(d);
    if (S.paySaved[id] === j) return;
    S.paySaved[id] = j;
    S.payPend[id] = { j, at };
    track(db.doc("payroll/" + id).set(JSON.parse(j))).catch((e) => {
      delete S.paySaved[id];
      delete S.payPend[id];
      toast(tr("تعذر حفظ المرتبات") + ": " + String((e && e.message) || "").slice(0, 60));
    });
  });
  Object.keys(S.paySaved).forEach((id) => {
    if (want[id]) return;
    delete S.paySaved[id];
    S.payPend[id] = { j: null, at };
    track(db.doc("payroll/" + id).delete()).catch(() => {});
  });
}
// what the server holds, into memory; rows this phone has just sent, or is still typing, are kept as they are here
function payMergeDb(docs) {
  S._payDocs = docs;
  if (S.payDb !== true) return;
  if (S._pdT || S._stT) {
    S._payQ = docs;
    return;
  }
  S._payQ = null;
  const srv = {};
  docs.forEach((d) => {
    const v = { ...(d.data() || {}) };
    delete v.appv; // the app-version stamp the database keeps on every row is not payroll data
    srv[d.id] = JSON.stringify(v);
  });
  Object.entries(S.payPend).forEach(([id, p]) => {
    const back = p.j === null ? !(id in srv) : srv[id] === p.j;
    if (back || Date.now() - p.at > 15000) delete S.payPend[id];
    else if (p.j === null) delete srv[id];
    else srv[id] = p.j;
  });
  const P = { staff: [], payDraft: {}, payCarry: null, payAsk: {}, payAppr: S.payStore.payAppr || {} };
  Object.entries(srv).forEach(([id, j]) => {
    const v = JSON.parse(j);
    if (id.startsWith("staff:")) P.staff.push(v);
    else if (id.startsWith("draft:")) P.payDraft[id.slice(6)] = v;
    else if (id === "carry") P.payCarry = v;
    else if (id.startsWith("ask:")) P.payAsk[id.slice(4)] = v;
  });
  P.staff
    .sort((x, y) => (x.ord || 0) - (y.ord || 0))
    .forEach((e) => {
      delete e.ord;
    });
  S.payStore = P;
  S.paySaved = srv;
}
function payMergeAppr(docs) {
  const A = {};
  docs.forEach((d) => {
    A[d.id] = JSON.parse(JSON.stringify(d.data() || {}));
  });
  S.payStore.payAppr = A;
}
const payDrafts = () => PS().payDraft || (PS().payDraft = {});
const staffList = () => (PS().staff || []).filter((e) => e && e.id);
const staffActive = () => staffList().filter((e) => e.active !== false);
const staffById = (id) => staffList().find((e) => e.id === id);
const staffMode = (e) => (e && e.mode === "bank" ? "bank" : "cash");
const r2p = (v) => Math.round(n(v) * 100) / 100;
const PAYMODES = [
  ["bank", "تحويل بنكي — BANK"],
  ["cash", "نقداً — CASH"],
];
// entries of one employee: salaries paid and advances given
// a month is paid as two custody movements, «رواتب البنك» (with the bank receipt) and «رواتب الكاش»; each keeps every
// employee's line in salRows, read back here as that employee's own entry for his statement
// an employee's line is his by id, or by name when that id is no longer in the staff list (the list was re-entered)
const salMine = (id, empId, name) =>
  empId === id || (!!empId && !staffById(empId) && !!staffById(id) && nmKey(name) === nmKey(staffById(id).name));
const salEntries = (id) =>
  Object.values(S.cu).flatMap((x) =>
    !isExp(x) || x.cat !== "salary"
      ? []
      : x.salRows
        ? x.salRows
            .filter((r) => salMine(id, r.salEmp, r.supplier))
            .map((r) => ({
              ...r,
              id: x.id + ":" + id,
              date: x.date,
              salMonth: x.salMonth,
              pay: x.pay,
              salMode: r.salMode || x.salBatch,
              batch: x.id,
            }))
        : salMine(id, x.salEmp, x.supplier)
          ? [x]
          : [],
  );
const salPaid = (id, m) => salEntries(id).find((x) => !x.salAdv && x.salMonth === m);
const carryEntry = (m) => Object.values(S.cu).find((x) => x.kind === "dep" && x.salCarry && x.salMonth === m);
const salEntryOf = (m) =>
  Object.values(S.cu).find((x) => isExp(x) && x.cat === "salary" && x.salRows && x.salMonth === m && x.salCarryAmt != null);
// months between two "YYYY-MM" keys
const monDiff = (a, b) => {
  const [y1, m1] = a.split("-").map(Number),
    [y2, m2] = b.split("-").map(Number);
  return (y2 - y1) * 12 + (m2 - m1);
};
const nextMonth = (k) => {
  const [y, m] = k.split("-").map(Number);
  return m === 12 ? ym(y + 1, 1) : ym(y, m + 1);
};
const curMonth = () => ym(+today().slice(0, 4), +today().slice(5, 7));
// an advance's schedule: n equal instalments from its start month (salMonth), skipping months it was postponed
// an advance's schedule: its instalments from its start month (salMonth), skipping months it was postponed.
// instalments: its own list (salAmts — whole dirhams, by a monthly amount, or edited by hand), else n equal parts (older advances)
function advAmts(x) {
  if (Array.isArray(x.salAmts) && x.salAmts.length) return x.salAmts.map((v) => n(v));
  const N = Math.max(1, parseInt(x.salInstN) || 1),
    per = Math.floor((n(x.amount) / N) * 100) / 100;
  return Array.from({ length: N }, (_, i) => (i === N - 1 ? r2p(n(x.amount) - per * (N - 1)) : per));
}
function advSched(x) {
  const A = advAmts(x),
    skip = new Set(x.salSkip || []),
    out = {};
  let k = x.salMonth || curMonth(),
    i = 0,
    g = 0;
  while (i < A.length && g++ < 120) {
    if (!skip.has(k)) {
      out[k] = A[i];
      i++;
    }
    k = nextMonth(k);
  }
  return out;
}
// whole dirhams: n parts, the last one takes what is left
function advSplit(amt, N) {
  amt = r2p(amt);
  N = Math.max(1, Math.min(N, Math.floor(amt) || 1));
  const per = Math.floor(amt / N);
  return Array.from({ length: N }, (_, i) => (i === N - 1 ? r2p(amt - per * (N - 1)) : per));
}
// by a monthly amount: as many months as it takes, the last one takes what is left
function advByPer(amt, per) {
  amt = r2p(amt);
  per = r2p(per);
  if (!(per > 0) || per >= amt) return [amt];
  const N = Math.min(60, Math.ceil(amt / per - 1e-9));
  return Array.from({ length: N }, (_, i) => (i === N - 1 ? r2p(amt - per * (N - 1)) : per));
}
const advDue = (x, m) => advSched(x)[m] || 0;
// what is still owed on an employee's advances: all advances − what his paid salaries deducted
const advLeft = (id) =>
  r2p(
    salEntries(id)
      .filter((x) => x.salAdv)
      .reduce((a, x) => a + n(x.amount), 0) -
      salEntries(id)
        .filter((x) => !x.salAdv)
        .reduce((a, x) => a + n(x.salAdvDed), 0),
  );
const absAuto = (base, allow, days) => Math.round(((n(base) + n(allow)) / 30) * n(days));
function payRow(e, m) {
  const d = (payDrafts()[m] || {})[e.id] || {};
  const p = salPaid(e.id, m);
  const adv = r2p(
    salEntries(e.id)
      .filter((x) => x.salAdv)
      .reduce((a, x) => a + advDue(x, m), 0),
  );
  if (p) {
    const other = p.salOther != null ? n(p.salOther) : r2p(n(p.salAdd) - (p.salAbsDed != null ? 0 : n(p.salDed)));
    return {
      e,
      paid: p,
      mode: p.salMode || (p.pay === "gm" || p.pay === "bank" ? "bank" : "cash"),
      base: n(p.salGross),
      allow: n(p.salAllow),
      adv: n(p.salAdvDed),
      days: p.salAbs || "",
      absDed: n(p.salAbsDed),
      other,
      net: n(p.amount),
      note: p.salNote || "",
    };
  }
  const base = n(e.salary),
    allow = n(e.allow),
    days = d.days || "",
    absDed = d.absDed != null && d.absDed !== "" ? n(d.absDed) : absAuto(base, allow, days),
    other = n(d.other);
  return {
    e,
    paid: null,
    mode: staffMode(e),
    base,
    allow,
    adv,
    days,
    absDed,
    other,
    net: r2p(base + allow - adv - absDed + other),
    note: d.note || "",
  };
}
// the carried amount of a month: what was recorded, else the month's draft, else the standing one
function payCarry(m) {
  const se = salEntryOf(m);
  if (se) return { amount: n(se.salCarryAmt), emp: se.salCarryEmp || "", done: true };
  const c = carryEntry(m);
  if (c) return { amount: n(c.amount), emp: c.salEmp || "", done: true };
  const d = (payDrafts()[m] || {})._carry,
    s = PS().payCarry || {};
  return { amount: n(d && d.amount != null ? d.amount : s.amount), emp: (d && d.emp) || s.emp || "", done: false };
}
function payTotals(m) {
  const byNo = (a, b) => (parseFloat(a.e.no) || 1e9) - (parseFloat(b.e.no) || 1e9);
  const rows = staffActive()
    .map((e) => payRow(e, m))
    .concat(
      staffList()
        .filter((e) => e.active === false && salPaid(e.id, m))
        .map((e) => payRow(e, m)),
    )
    .sort(byNo);
  const sum = (L, k) => r2p(L.reduce((a, r) => a + n(r[k]), 0));
  const bank = rows.filter((r) => r.mode === "bank"),
    cash = rows.filter((r) => r.mode === "cash");
  const c = payCarry(m),
    carry = c.amount;
  return {
    rows,
    bank,
    cash,
    sum,
    carry,
    carryEmp: c.emp,
    carryDone: c.done,
    bankT: sum(bank, "net"),
    cashT: sum(cash, "net"),
    allT: r2p(sum(bank, "net") + sum(cash, "net")),
    fromCu: r2p(sum(bank, "net") + sum(cash, "net") - carry),
    total: r2p(sum(bank, "net") + sum(cash, "net") - carry),
  };
}
// GM's approval of a month: kept with a fingerprint of the sheet, so any later change needs a new approval
const isGM = () => !!S.user && /^(gm|المدير العام)$/i.test(String(S.user.name || "").trim());
// the payroll: Hesham and GM, and whoever holds the payroll right (perms-setup.sql); approving stays GM's
const payCan = () => (typeof hasPerm === "function" ? hasPerm("pay") : typeof cuEditor === "function" ? cuEditor() : isAdmin());
// notifications: Hosham asks GM to approve; GM's approval goes back to whoever asked
const gmIds = () =>
  (typeof users === "function" ? users() : []).filter((u) => /^(gm|المدير العام)$/i.test(String(u.name || "").trim())).map((u) => u.id);
function payNotify(ids, title, body, tag) {
  if (!ids.length || !window.__push || !window.__push.notify) return false;
  Promise.resolve(window.__push.notify(ids, title, body, tag)).catch((e) => console.warn("push", e));
  return true;
}
function paySig(m) {
  const T = payTotals(m);
  return JSON.stringify([
    T.rows.map((r) => [r.e.id, r.e.name, r.base, r.allow, r.adv, n(r.days), r.absDed, r.other, r.mode, r.net]),
    T.carry,
    T.carryEmp,
  ]);
}
function payAppr(m) {
  const a = (PS().payAppr || {})[m];
  if (!a) return null;
  return { ...a, ok: a.sig === paySig(m) };
}
function payMonths() {
  const out = [];
  let k = ym(+today().slice(0, 4), +today().slice(5, 7));
  for (let i = 0; i < 7; i++) {
    out.push(k);
    k = prevMonthOf(k + "-15");
  }
  return out;
}
const empLbl = (e) => `${e.no ? `<span class="num muted">${esc(e.no)}</span> ` : ""}<bdi>${esc(e.name)}</bdi>`;
function payRowHtml(r) {
  const id = r.e.id,
    dis = r.paid || S._payLock ? "disabled" : "";
  const d = (payDrafts()[S.payM || prevMonthOf(today())] || {})[id] || {};
  const inp = (k, v, ph, w) =>
    `<input class="${w || "pin"}" ${k === "note" ? "" : `type="number" inputmode="decimal" dir="ltr"`} data-pay="${esc(id)}" data-pk="${k}" value="${v !== "" && v != null && (r.paid || v !== 0) ? esc(v) : ""}" placeholder="${esc(ph ?? "")}" ${dis}>`;
  return `<tr class="payrow ${r.paid ? "paid" : ""}" data-emp="${esc(id)}"><td class="num">${esc(r.e.no || "")}</td><td class="pname"><bdi>${esc(r.e.name)}</bdi>${r.paid ? ` <span class="chip done" title="${esc(r.paid.date || "")}">✓ ${tr("صُرف")}</span>` : ""}</td>
   <td class="num">${money(r.base)}</td><td class="num">${money(r.allow)}</td><td class="num" data-adv>${money(r.adv)}</td>
   <td>${inp("days", r.days, "")}</td><td>${inp("absDed", r.paid || (d.absDed != null && d.absDed !== "") ? r.absDed : "", r.absDed || "0")}</td><td>${inp("other", r.paid ? r.other : (d.other ?? ""), "0")}</td>
   <td>${r.mode}</td><td class="num pnet ${r.net < 0 && !r.paid ? "neg" : ""}" data-net>${money(r.net)}</td><td>${inp("note", r.note, tr("ملاحظة"), "pnote")}</td></tr>`;
}
// the company's October 2026 sheet (names, numbers, basic, allowances, how paid; and that month's absence, other and notes)
const PAY_SHEET = {
  month: "2026-10",
  carry: { name: "HESHAM KHAIRELSEED", amount: 4000 },
  staff: [
    ["1", "HESHAM KHAIRELSEED", 5600, 400, "bank"],
    ["3", "VICTOR ASANTE", 900, 200, "bank", { other: 300 }],
    ["1", "MOHAM ADAM", 1600, 400, "cash"],
    ["2", "hesham almsre", 1400, 900, "cash", { absDed: 500 }],
    ["3", "nabil", 1400, 0, "cash"],
    ["4", "mohamed suliman", 1300, 400, "cash", { other: -50, note: "خصم 50 درهماً." }],
    ["5", "abd alla jad", 1300, 400, "cash", { days: 14, absDed: 800, note: "توقف عن العمل — عمل 16 يوماً، وصافي راتبه 900 درهم." }],
    ["6", "besmark", 800, 400, "cash"],
    ["7", "abd alla", 800, 400, "cash"],
  ],
};
const nmKey = (v) =>
  String(v || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
const paySheetPending = () => {
  const have = new Set(staffList().map((e) => nmKey(e.name)));
  return PAY_SHEET.staff.some((r) => !have.has(nmKey(r[1])));
};
function paySheetApply() {
  const L = staffList(),
    D = payDrafts()[PAY_SHEET.month] || (payDrafts()[PAY_SHEET.month] = {});
  for (const [no, name, salary, allow, mode, mon] of PAY_SHEET.staff) {
    let e = L.find((x) => nmKey(x.name) === nmKey(name));
    if (e) Object.assign(e, { no, salary, allow, mode, active: true });
    else {
      e = { id: uid(), no, name, salary, allow, mode, active: true };
      L.push(e);
    }
    if (mon && !salPaid(e.id, PAY_SHEET.month)) D[e.id] = { ...mon };
  }
  PS().staff = L;
  const c = L.find((x) => nmKey(x.name) === nmKey(PAY_SHEET.carry.name));
  if (c) PS().payCarry = { emp: c.id, amount: PAY_SHEET.carry.amount };
  staffSave();
  S.payM = PAY_SHEET.month;
}
function payDbNote() {
  return S.payDb === false
    ? `<div class="panel notice small"><b>${tr("المرتبات ما زالت في ملف الإعدادات المشترك.")}</b> ${tr("شغّل ملف payroll-setup.sql مرة واحدة في Supabase، لتصبح في جداول مستقلة ويُعتمد الكشف من الخادم.")}</div>`
    : "";
}
function payView() {
  if (!payCan())
    return (
      header("👔 " + tr("المرتبات")) +
      `<div class="panel"><p class="small muted" style="margin:0">${tr("قسم المرتبات لـ Hosham والمدير العام فقط.")}</p></div>`
    );
  const m = S.payM || prevMonthOf(today());
  const T = payTotals(m),
    A = payAppr(m),
    allPaid = T.rows.length && T.rows.every((r) => r.paid || r.net <= 0),
    lock = !!(A && A.ok) || allPaid;
  const apprBox = !staffActive().length
    ? ""
    : allPaid
      ? ""
      : A && A.ok
        ? `<div class="panel payappr ok"><b>✓ ${tr("اعتمد المدير العام كشف")} ${esc(monthName(m))}</b><span class="small muted">${esc(A.by)} · <span class="num">${esc(A.date)}</span></span>${isGM() ? `<button class="xs ghost" data-act="payunappr">${tr("إلغاء الاعتماد للتعديل")}</button>` : ""}</div>`
        : `<div class="panel payappr"><b>${A ? `⚠️ ${tr("تغيّر الكشف بعد اعتماده، يحتاج اعتماداً جديداً")}` : `⏳ ${tr("بانتظار اعتماد المدير العام")}`}</b>${
            isGM()
              ? `<button class="primary ${S.armed === "payappr" ? "armed" : ""}" data-act="payappr">${S.armed === "payappr" ? tr("اضغط مرة أخرى للتأكيد") : `✓ ${tr("اعتماد الكشف")} — ${money(T.total)}`}</button>`
              : `<span class="small muted">${tr("يعتمده المدير العام من حسابه، ثم يُفتح زر الصرف.")}</span>${(() => {
                  const q = (PS().payAsk || {})[m],
                    sent = q && q.sig === paySig(m);
                  return `<button class="${sent ? "ghost" : "primary"}" data-act="payask">🔔 ${sent ? `${tr("أُرسل للمدير العام")} <span class="num">${esc(q.time)}</span> · ${tr("إرسال مرة أخرى")}` : tr("إرسال تنبيه للمدير العام للاعتماد")}</button>`;
                })()}`
          }</div>`;
  return `<div class="top top-site"><div class="brand"><button class="backbtn" data-act="payback" aria-label="${tr("رجوع")}">${lang === "en" ? "←" : "→"}</button><span class="eyebrow u">${esc(coName())}</span><h1>👔 ${tr("المرتبات")}</h1></div><div class="row">${userChip()}</div></div>
  ${S.payDb === null ? `<div class="panel"><p class="small muted" style="margin:0">⏳ ${tr("جارٍ تحميل المرتبات…")}</p></div>` : payDbNote() + pdfNotice("pay") + payrollPanel(m, T, A, lock, apprBox)}`;
}
function payrollPanel(m, T, A, lock, apprBox) {
  S._payLock = lock;
  const unpaid = T.rows.filter((r) => !r.paid && r.net > 0),
    bankEmps = staffList().filter((e) => staffMode(e) === "bank");
  const head = [
    "رقم الموظف",
    "اسم الموظف",
    "الراتب الأساسي",
    "البدلات",
    "السلفيات",
    "أيام الغياب",
    "خصم الغياب",
    "أخرى ±",
    "النوع",
    "صافي الراتب",
    "ملاحظة",
  ];
  const grp = (L, lbl, k) =>
    L.length
      ? `<h4 class="paygh">${tr(lbl)}</h4><div class="tbl-wrap"><table class="paytbl"><thead><tr>${head.map((h) => `<th>${tr(h)}</th>`).join("")}</tr></thead><tbody>${L.map(payRowHtml).join("")}</tbody>
    <tfoot><tr><th colspan="9">${tr("المجموع")}</th><th class="num" data-tot="${k}">${money(T.sum(L, "net"))}</th><th></th></tr></tfoot></table></div>`
      : "";
  return `<div class="panel paybox">
   ${paySheetPending() && !isGM() && !Object.values(S.cu).some((x) => isExp(x) && x.cat === "salary" && x.salMonth === PAY_SHEET.month) ? `<div class="row" style="align-items:center"><button class="ghost" data-act="paysheet">📋 ${tr("إدخال موظفي كشف أكتوبر 2026")}</button><span class="small muted">${tr("يضيف الموظفين التسعة بأرقامهم ومرتباتهم ونوع الصرف، والمرحّل 4,000، وخصومات أكتوبر")}</span></div>` : ""}
   ${
     staffActive().length
       ? `${apprBox}<label>${tr("الشهر")}<select data-paym="1">${payMonths()
           .map((k) => `<option value="${k}" ${k === m ? "selected" : ""}>${esc(monthName(k))}</option>`)
           .join("")}</select></label>
   <div class="paylist">${grp(T.bank, "تحويل بنكي — BANK", "gbank")}${grp(T.cash, "نقداً — CASH", "gcash")}</div>
   <div class="paycarry"><b>${tr("مرحّل من راتب")}</b>
    <select data-paycarry="emp" ${T.carryDone || lock ? "disabled" : ""}><option value="">—</option>${bankEmps.map((e) => `<option value="${esc(e.id)}" ${e.id === T.carryEmp ? "selected" : ""}>${esc(e.name)}</option>`).join("")}</select>
    <input type="number" inputmode="decimal" dir="ltr" data-paycarry="amount" value="${T.carry || ""}" placeholder="0" ${T.carryDone || lock ? "disabled" : ""} aria-label="${tr("المبلغ المرحّل")}">
    <span class="small muted">${tr("جزء من راتب بنكي يُصرف للشباب نقداً")}</span></div>
   <table class="vatsum"><tbody>
    <tr><th>${tr("إجمالي البنك")}</th><td class="num" data-tot="bank">${money(T.bankT)}</td></tr>
    <tr><th>${tr("إجمالي الكاش")}</th><td class="num" data-tot="cash">${money(T.cashT)}</td></tr>
    <tr><th>${tr("المجموع")}</th><td class="num" data-tot="all">${money(T.allT)}</td></tr>
    <tr><th>− ${tr("مرحّل من راتب")} ${esc((staffById(T.carryEmp) || {}).name || "")}</th><td class="num" data-tot="carry">${money(T.carry)}</td></tr>
    <tr class="diff"><th>${tr("المرتبات")}</th><td class="num" data-tot="total">${money(T.total)}</td></tr></tbody></table>
   <p class="small muted" style="margin:0">${tr("يُخصم من العهدة الرئيسية عند الصرف")}: <b class="num" data-tot="fromcu">${money(T.fromCu)}</b> (${tr("البنك + الكاش − المرحّل")})</p>
   ${
     unpaid.some((r) => r.mode === "bank") && A && A.ok
       ? `<label class="payrcpt">📎 ${tr("إيصال تحويل رواتب البنك")} (<span class="num">${money(
           T.sum(
             unpaid.filter((r) => r.mode === "bank"),
             "net",
           ),
         )}</span>)<input type="file" id="pay-rcpt" accept="image/*,application/pdf"></label>${
           S.payRcpt
             ? `<span class="chip done">✓ ${esc(S.payRcpt.name || tr("الإيصال"))}</span>${payFeeBox(
                 T.sum(
                   unpaid.filter((r) => r.mode === "bank"),
                   "net",
                 ),
               )}`
             : ""
         }`
       : ""
   }
   <div class="row">${unpaid.length ? (A && A.ok ? `<button class="primary ${S.armed === "paygo" ? "armed" : ""}" data-act="paygo">${S.armed === "paygo" ? tr("اضغط مرة أخرى للتأكيد") : `✓ ${tr("صرف مرتبات")} ${esc(monthName(m))}`}</button>` : `<button class="primary" disabled>🔒 ${tr("الصرف بعد اعتماد المدير العام")}</button>`) : `<span class="chip done">✓ ${tr("صُرفت مرتبات الشهر")}</span>`}
    <button data-act="paypdf">📄 PDF</button><button data-act="payxlsx">📊 Excel</button></div>
   <p class="small muted" style="margin:0">${tr("عند الصرف يُسجَّل في العهدة قيد واحد بمبلغ «المرتبات»، ورسوم البنك قيداً منفصلاً.")}</p>`
       : `<p class="small muted" style="margin:0">${tr("أضف الموظفين ومرتباتهم أولاً.")}</p>`
   }
   <details ${S.staffOpen || !staffList().length ? "open" : ""}><summary style="cursor:pointer" data-act="staffopen">👥 ${tr("الموظفون والمرتبات")} <span class="num">${staffActive().length}</span></summary>
    <div class="list">${staffList()
      .map(
        (e) => `<div class="staffrow ${e.active === false ? "off" : ""}">
      <input class="sno" data-staff="${esc(e.id)}" data-sk="no" value="${esc(e.no || "")}" placeholder="${tr("رقم")}" aria-label="${tr("رقم الموظف")}" dir="ltr">
      <input data-staff="${esc(e.id)}" data-sk="name" value="${esc(e.name || "")}" placeholder="${tr("الاسم")}" aria-label="${tr("الاسم")}">
      <label>${tr("الأساسي")}<input type="number" inputmode="decimal" dir="ltr" data-staff="${esc(e.id)}" data-sk="salary" value="${esc(e.salary ?? "")}" placeholder="0"></label>
      <label>${tr("البدلات")}<input type="number" inputmode="decimal" dir="ltr" data-staff="${esc(e.id)}" data-sk="allow" value="${esc(e.allow ?? "")}" placeholder="0"></label>
      <label>${tr("النوع")}<select data-staff="${esc(e.id)}" data-sk="mode">${PAYMODES.map(([k, l]) => `<option value="${k}" ${staffMode(e) === k ? "selected" : ""}>${tr(l)}</option>`).join("")}</select></label>
      <div class="row"><button class="xs ghost" data-act="payemp" data-id="${esc(e.id)}">📄 ${tr("كشفه")}</button>
       <button class="xs ghost" data-act="staffoff" data-id="${esc(e.id)}">${e.active === false ? tr("إعادة تفعيل") : tr("إيقاف")}</button></div>
     </div>`,
      )
      .join("")}</div>
    <div class="staffnew"><label>${tr("موظف جديد")}<input id="staff-new" placeholder="${tr("الاسم")}"></label><label>${tr("رقم")}<input id="staff-no" dir="ltr" placeholder="—"></label>
     <label>${tr("الأساسي")}<input id="staff-sal" type="number" inputmode="decimal" dir="ltr" placeholder="0"></label><label>${tr("البدلات")}<input id="staff-allow" type="number" inputmode="decimal" dir="ltr" placeholder="0"></label>
     <label>${tr("النوع")}<select id="staff-mode">${PAYMODES.map(([k, l]) => `<option value="${k}" ${k === "cash" ? "selected" : ""}>${tr(l)}</option>`).join("")}</select></label><button data-act="staffadd">+ ${tr("إضافة")}</button></div>
   </details></div>${advPanel()}`;
}

// open advances: amount, instalments, what is left; postpone the sheet month's instalment
function advPanel() {
  const L = advList();
  if (!L.length) return "";
  const left = r2p(L.reduce((a, o) => a + o.left, 0));
  return `<button class="duealert duewarn" data-act="payadvpg" style="width:100%;text-align:start">💵 <b>${tr("السلف القائمة")}</b>: <span class="num">${L.length}</span> ${tr("موظفين")} · <b class="num">${money(left)}</b> ${tr("درهم")} ←</button>`;
}
// what the bank receipt says: total taken from the account, and the bank's charges (editable)
function payFeeBox(bankT) {
  const R = S.payRead || {};
  if (R.busy) return `<div class="payfee small muted">⏳ ${tr("جارٍ قراءة الإيصال…")}</div>`;
  const total = r2p(bankT + n(S.payFee));
  return `<table class="vatsum payfee"><tbody><tr><th>${tr("رواتب البنك في الكشف")}</th><td class="num">${money(bankT)}</td></tr>
   <tr><th>${tr("المخصوم من حسابك")}${R.ok ? ` <span class="small muted">(${tr("من الإيصال")})</span>` : ""}</th><td class="num" data-fee="total">${money(total)}</td></tr>
   <tr class="diff"><th>${tr("رسوم البنك والضريبة")}</th><td><input id="pay-fee" type="number" inputmode="decimal" dir="ltr" step="0.01" value="${S.payFee != null && S.payFee !== "" ? esc(S.payFee) : ""}" placeholder="0" style="max-width:120px"></td></tr></tbody></table>
   ${R.err ? `<p class="small muted" style="margin:0">${esc(R.err)}</p>` : R.ok && R.sug ? `<div class="row small" style="align-items:center">💡 ${tr("من الإيصال")}: ${R.total ? `${tr("المدفوع")} <b class="num">${money(R.total)}</b> − ${tr("رواتب البنك")} <b class="num">${money(bankT)}</b> = ` : ""}<b class="num">${money(R.sug)}</b>${n(S.payFee) !== R.sug ? `<button class="xs" data-act="payfeeok">✓ ${tr("اعتماد هذا الرقم")}</button>` : ""}</div>` : R.ok ? `<p class="small muted" style="margin:0">${tr("لم يظهر في الإيصال مبلغ أكبر من رواتب البنك. اكتب الرسوم بيدك إن وُجدت.")}</p>` : ""}
   <p class="small muted" style="margin:0">${tr("الرسوم تكتبها أنت، والقراءة اقتراح فقط.")}</p>`;
}
async function payReadRcpt(file, bankT) {
  S.payRead = { busy: true };
  S.payFee = "";
  render();
  if (!canRead || !sample) {
    S.payRead = { err: tr("القراءة الآلية غير متاحة، اكتب الرسوم إن وُجدت.") };
    render();
    return;
  }
  try {
    const d = await readBankDoc(file);
    let fee = bankFeeOf(d);
    if (!fee) {
      const t = n(d && d.total) || n(d && d.amount);
      if (t > bankT + 0.009 && t - bankT < bankT * 0.2) fee = r2p(t - bankT);
    }
    S.payRead = { ok: true, sug: fee || 0, total: n(d && d.total) || 0 };
  } catch (e) {
    S.payRead = { err: tr("تعذرت قراءة الإيصال") + aiWhy(e) + ". " + tr("اكتب الرسوم بيدك إن وُجدت.") };
  }
  if (S.payRcpt === file) render();
}
// the entry's text, like the sheet's totals box: bank + cash = total − carried = salaries
function salDescOf(m, bank, cash, carry, cname) {
  const all = r2p(bank + cash);
  return `${tr("مرتبات")} ${monthName(m)}: ${tr("بنك")} ${money(bank)} + ${tr("كاش")} ${money(cash)} = ${money(all)}${carry ? ` − ${tr("مرحّل من راتب")} ${cname} ${money(carry)} = ${money(r2p(all - carry))}` : ""}`;
}
// months paid before 6 Dec 2026 as two entries (bank, cash): merged into one, the bank receipt and the charges kept
// It only ever touches entries in the old formats (no longer created), and only from Hosham's account, so two phones
// never run it at once; once those entries are merged it has nothing left to do.
function payMergeBatches() {
  if (!S.cuLoaded || !payCan() || S.canWrite === false || isGM()) return;
  const by = {};
  Object.values(S.cu).forEach((x) => {
    if (isExp(x) && x.cat === "salary" && (x.salBatch === "bank" || x.salBatch === "cash") && x.salRows)
      (by[x.salMonth] = by[x.salMonth] || {})[x.salBatch] = x;
  });
  Object.entries(by).forEach(([m, g]) => {
    if (!g.bank || !g.cash) return;
    const b = g.bank,
      c = g.cash;
    b.salRows = [
      ...b.salRows.map((r) => ({ ...r, salMode: r.salMode || "bank" })),
      ...c.salRows.map((r) => ({ ...r, salMode: r.salMode || "cash" })),
    ];
    b.amount = r2p(n(b.amount) + n(c.amount));
    b.salBatch = "all";
    b.pay = "cash";
    b.supplier = `${tr("مرتبات")} ${monthName(m)}`;
    b.desc = `${tr("مرتبات")} ${monthName(m)} — ${b.salRows.length} ${tr("موظف")} (${tr("بنك")} ${money(n(b.amount) - n(c.amount))} + ${tr("كاش")} ${money(c.amount)})`;
    if (!b.fileId && c.fileId) {
      b.fileId = c.fileId;
      b.fileType = c.fileType;
    }
    b.updatedAt = Date.now();
    Object.values(S.cu).forEach((y) => {
      if (y.bankFeeOf === c.id) {
        y.bankFeeOf = b.id;
        cuPut(y, true);
      }
    });
    cuPut(b, true);
    cuDel(c.id);
  });
  // the carried amount, recorded then as a deposit, goes into the salaries entry: amount = the sheet's «المرتبات»
  Object.values(S.cu).forEach((x) => {
    if (!isExp(x) || x.cat !== "salary" || x.salBatch !== "all" || !x.salRows || x.salCarryAmt != null) return;
    const d = carryEntry(x.salMonth),
      bank = r2p(x.salRows.filter((r) => r.salMode === "bank").reduce((a, r) => a + n(r.amount), 0)),
      cash = r2p(x.salRows.filter((r) => r.salMode !== "bank").reduce((a, r) => a + n(r.amount), 0));
    const carry = d ? n(d.amount) : 0,
      ce = staffById(d && d.salEmp);
    x.salCarryAmt = carry;
    x.salCarryEmp = d ? d.salEmp || "" : "";
    x.amount = r2p(bank + cash - carry);
    x.desc = salDescOf(x.salMonth, bank, cash, carry, ce ? ce.name : "");
    x.updatedAt = Date.now();
    cuPut(x, true);
    if (d) cuDel(d.id);
  });
}
function staffSave() {
  S._pdT = null;
  S._stT = null;
  if (S.payDb === true) {
    payFlush();
    if (S._payQ) {
      const q = S._payQ;
      S._payQ = null;
      payMergeDb(q);
    }
  } else settingsSave();
}
async function payGo(m) {
  const T = payTotals(m);
  const rows = T.rows.filter((r) => !r.paid && r.net > 0);
  let k = 0,
    rc = null;
  if (rows.some((r) => r.mode === "bank")) {
    if (!S.payRcpt) {
      toast(tr("أرفق إيصال تحويل البنك أولاً"));
      return false;
    }
    const u = await cuUpload(S.payRcpt);
    if (!u) {
      toast(tr("تعذر رفع الإيصال"));
      return false;
    }
    rc = u.r;
  }
  // one entry for the month's salaries (bank + cash), the bank receipt attached; the bank's charges their own entry
  const bankL = rows.filter((r) => r.mode === "bank"),
    lbl = tr("مرتبات");
  const carry = T.carryDone ? 0 : T.carry,
    gross = r2p(rows.reduce((a, r) => a + r.net, 0)),
    ce = staffById(T.carryEmp);
  const x = {
    id: uid(),
    kind: "exp",
    by: cuMe,
    holder: "main",
    hv: 2,
    target: "gen",
    cat: "salary",
    pay: "cash",
    salBatch: "all",
    supplier: `${lbl} ${monthName(m)}`,
    amount: r2p(gross - carry),
    date: today(),
    desc: salDescOf(
      m,
      T.sum(bankL, "net"),
      T.sum(
        rows.filter((r) => r.mode === "cash"),
        "net",
      ),
      carry,
      ce ? ce.name : "",
    ),
    salCarryAmt: carry,
    salCarryEmp: carry ? T.carryEmp : "",
    salMonth: m,
    ok: true,
    fileId: rc ? rc.id : null,
    fileType: rc ? rc.type : null,
    createdAt: Date.now() + k++,
    salRows: rows.map((r) => ({
      salEmp: r.e.id,
      salMode: r.mode,
      supplier: r.e.name,
      amount: r.net,
      salGross: r.base,
      salAllow: r.allow,
      salAdvDed: r.adv,
      salAbs: n(r.days) || 0,
      salAbsDed: r.absDed,
      salOther: r.other,
      salNote: r.note,
    })),
  };
  S.cu[x.id] = x;
  cuPut(x, true);
  const fee = r2p(S.payFee);
  if (bankL.length && fee > 0) {
    const fx = bankFeeEntry(x, fee, `${tr("رسوم تحويل رواتب البنك")} ${monthName(m)}`, null);
    fx.supplier = `${tr("رسوم تحويل رواتب البنك")} ${monthName(m)}`;
    fx.ok = true;
    S.cu[fx.id] = fx;
    cuPut(fx, true);
  }
  if (carry > 0) {
    PS().payCarry = { emp: T.carryEmp, amount: carry };
    staffSave();
  }
  delete payDrafts()[m];
  staffSave();
  S.payRcpt = null;
  S.payFee = "";
  S.payRead = null;
  toast(`✓ ${tr("صُرفت مرتبات")} ${monthName(m)} · ${rows.length} ${tr("موظف")}`);
  return true;
}
// the sheet as the company's paper: logo, brown title, BANK and CASH tables, totals box, notes, signatures
const PAYHEAD = [
  "رقم الموظف",
  "اسم الموظف",
  "الراتب الأساسي",
  "البدلات",
  "السلفيات",
  "عدد أيام الغياب",
  "خصم الغياب",
  "أخرى",
  "النوع",
  "صافي الراتب",
];
function paySheetData(m) {
  const T = payTotals(m),
    ce = staffById(T.carryEmp),
    A = payAppr(m);
  const notes = T.rows.filter((r) => r.note).map((r) => [r.e.name, r.note]);
  const cells = (r) => [
    r.e.no || "",
    r.e.name + (r.note ? " *" : ""),
    r.base,
    r.allow,
    r.adv,
    r.mode === "bank" && !n(r.days) ? "" : n(r.days),
    r.mode === "bank" && !r.absDed ? "" : r.absDed,
    r.mode === "bank" && !r.other ? "" : r.other,
    r.mode,
    r.net,
  ];
  return { T, A, notes, cells, title: `${tr("كشف مرتبات شهر")} ${monthName(m)}`, carryLbl: `${tr("مرحّل من راتب")} ${ce ? ce.name : ""}` };
}
function paySheetHtml(m) {
  const D = paySheetData(m),
    T = D.T;
  const f = (v) => (typeof v === "number" ? money(v) : esc(v));
  const grp = (L, lbl) =>
    !L.length
      ? ""
      : `<h3 class="psg">${tr(lbl)}</h3><table class="pst"><thead><tr>${PAYHEAD.map((h) => `<th>${tr(h)}</th>`).join("")}</tr></thead><tbody>${L.map(
          (r) =>
            `<tr>${D.cells(r)
              .map((c, i) => `<td class="${i === 1 ? "nm" : i === 9 ? "net" : ""}">${f(c)}</td>`)
              .join("")}</tr>`,
        ).join("")}</tbody>
    <tfoot><tr><td colspan="9" class="blank"></td><td class="gt">${money(T.sum(L, "net"))}</td></tr></tfoot></table>`;
  return `<div class="psheet" dir="rtl"><div class="pshead"><img src="./logo.png" alt=""></div><div class="psline"></div><div class="pstitle">${esc(D.title)}</div>
   ${grp(T.bank, "تحويل بنكي — BANK")}${grp(T.cash, "نقداً — CASH")}
   <table class="psbox"><tbody><tr><th>${tr("إجمالي البنك")}</th><td>${money(T.bankT)}</td></tr><tr><th>${tr("إجمالي الكاش")}</th><td>${money(T.cashT)}</td></tr>
    <tr class="sub"><th>${tr("المجموع")}</th><td>${money(T.allT)}</td></tr><tr><th>− ${esc(D.carryLbl)}</th><td>${money(T.carry)}</td></tr><tr class="tot"><th>${tr("المرتبات")}</th><td>${money(T.total)}</td></tr></tbody></table>
   ${D.notes.length ? `<p class="psnote">${D.notes.map(([a, b]) => `* <b>${esc(a)}</b>: ${esc(b)}`).join(" &nbsp;|&nbsp; ")}</p>` : ""}
   <div class="pssig"><div>${tr("المحاسب")}</div><div>${D.A && D.A.ok ? `<span class="psok">✓ ${tr("معتمد")} — ${esc(D.A.by)} · ${esc(D.A.date)}</span>` : ""}${tr("المدير العام")}</div><div>${tr("الختم")}</div></div></div>`;
}
async function makePayPdf(m) {
  if (!window.html2canvas || !window.jspdf) throw new Error(tr("مكتبة التقرير لم تُحمّل"));
  let host = document.getElementById("dochost");
  if (!host) {
    host = document.createElement("div");
    host.id = "dochost";
    host.setAttribute("aria-hidden", "true");
    document.body.appendChild(host);
  }
  host.innerHTML = paySheetHtml(m);
  translate(host);
  await Promise.all(
    [...host.querySelectorAll("img")].map((im) =>
      im.complete
        ? 0
        : new Promise((r) => {
            im.onload = im.onerror = r;
          }),
    ),
  );
  try {
    await document.fonts.ready;
  } catch (e) {}
  const cv = await html2canvas(host.firstElementChild, { scale: 2, backgroundColor: "#ffffff", logging: false });
  host.innerHTML = "";
  const { jsPDF } = window.jspdf;
  const pdf = new jsPDF({ unit: "mm", format: "a4", orientation: "landscape" });
  const W = 297,
    H = 210;
  let w = W,
    h = (cv.height * W) / cv.width;
  if (h > H) {
    h = H;
    w = (cv.width * H) / cv.height;
  }
  pdf.addImage(cv.toDataURL("image/jpeg", 0.92), "JPEG", (W - w) / 2, 0, w, h);
  if (!downloads) throw new Error(tr("الحفظ غير متاح في هذا العرض"));
  try {
    await downloads.save({ filename: `${tr("كشف المرتبات")} ${m}.pdf`, data: pdf.output("blob") });
    S.lastPdf = "pay";
  } catch (err) {
    if (err && err.code === "declined") toast("لم يُحفظ الملف");
    else throw new Error((err && err.message) || "تعذر الحفظ");
  }
}
// ---- Excel (.xlsx written by hand: a small zip of XML parts, styled like the paper) ----
const xEsc = (v) => String(v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[i] = c >>> 0;
  }
  return t;
})();
const crc32 = (u) => {
  let c = 0xffffffff;
  for (let i = 0; i < u.length; i++) c = CRC[(c ^ u[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
function zipStore(files) {
  const te = new TextEncoder(),
    parts = [],
    cen = [];
  let off = 0;
  for (const [name, txt] of files) {
    const nm = te.encode(name),
      d = te.encode(txt),
      c = crc32(d);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true);
    h.setUint16(4, 20, true);
    h.setUint16(6, 0x0800, true);
    h.setUint32(14, c, true);
    h.setUint32(18, d.length, true);
    h.setUint32(22, d.length, true);
    h.setUint16(26, nm.length, true);
    parts.push(h.buffer, nm, d);
    const z = new DataView(new ArrayBuffer(46));
    z.setUint32(0, 0x02014b50, true);
    z.setUint16(4, 20, true);
    z.setUint16(6, 20, true);
    z.setUint16(8, 0x0800, true);
    z.setUint32(16, c, true);
    z.setUint32(20, d.length, true);
    z.setUint32(24, d.length, true);
    z.setUint16(28, nm.length, true);
    z.setUint32(42, off, true);
    cen.push(z.buffer, nm);
    off += 30 + nm.length + d.length;
  }
  const cs = cen.reduce((a, b) => a + (b.byteLength || b.length), 0),
    e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true);
  e.setUint16(8, files.length, true);
  e.setUint16(10, files.length, true);
  e.setUint32(12, cs, true);
  e.setUint32(16, off, true);
  return new Blob([...parts, ...cen, e.buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}
// styles: 1 title, 2 header, 3 text, 4 number, 5 net, 6 group total, 7 group label, 8 box label, 9 box number, 10 box total label, 11 box total number, 12 note
const XSTY = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.##"/></numFmts>
<fonts count="5"><font><sz val="11"/><name val="Arial"/></font><font><b/><sz val="16"/><color rgb="FF5A3A1E"/><name val="Arial"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Arial"/></font><font><b/><sz val="11"/><name val="Arial"/></font><font><b/><sz val="12"/><color rgb="FF5A3A1E"/><name val="Arial"/></font></fonts>
<fills count="6"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF5A3A1E"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF0E4D6"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFB07A3C"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF7F0E8"/></patternFill></fill></fills>
<borders count="2"><border/><border><left style="thin"><color rgb="FFC9B49A"/></left><right style="thin"><color rgb="FFC9B49A"/></right><top style="thin"><color rgb="FFC9B49A"/></top><bottom style="thin"><color rgb="FFC9B49A"/></bottom></border></borders>
<cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="13"><xf/>
<xf fontId="1" applyFont="1"><alignment horizontal="center"/></xf>
<xf fontId="2" fillId="2" borderId="1" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
<xf fontId="3" borderId="1" applyFont="1" applyBorder="1"/>
<xf numFmtId="164" borderId="1" applyNumberFormat="1" applyBorder="1"><alignment horizontal="center"/></xf>
<xf numFmtId="164" fontId="3" fillId="3" borderId="1" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="center"/></xf>
<xf numFmtId="164" fontId="2" fillId="4" borderId="1" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="center"/></xf>
<xf fontId="4" applyFont="1"/>
<xf fontId="3" fillId="5" borderId="1" applyFont="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="164" fontId="3" borderId="1" applyNumberFormat="1" applyFont="1" applyBorder="1"><alignment horizontal="center"/></xf>
<xf fontId="2" fillId="2" borderId="1" applyFont="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="164" fontId="2" fillId="2" borderId="1" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="center"/></xf>
<xf/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
function payXlsxParts(m) {
  const D = paySheetData(m),
    T = D.T,
    rows = [],
    merges = [];
  let R = 0;
  const col = (i) => String.fromCharCode(65 + i);
  const cell = (c, v, st, fm) => {
    const ref = col(c) + R;
    if (fm) return `<c r="${ref}" s="${st}"><f>${xEsc(fm)}</f><v>${n(v)}</v></c>`;
    if (v === "" || v == null) return `<c r="${ref}" s="${st}"/>`;
    return typeof v === "number"
      ? `<c r="${ref}" s="${st}"><v>${v}</v></c>`
      : `<c r="${ref}" s="${st}" t="inlineStr"><is><t>${xEsc(v)}</t></is></c>`;
  };
  const row = (cs, ht) => {
    R++;
    rows.push(`<row r="${R}"${ht ? ` ht="${ht}" customHeight="1"` : ""}>${cs.map((f) => f()).join("")}</row>`);
  };
  row([() => cell(0, tr("أصيل للألمنيوم والزجاج ذ م م — ASEEL ALUMINIUM & GLASS LLC"), 1)], 24);
  merges.push(`A${R}:J${R}`);
  row([() => cell(0, D.title, 1)], 22);
  merges.push(`A${R}:J${R}`);
  R++;
  const totRefs = {};
  const grp = (L, lbl, k) => {
    if (!L.length) return;
    row([() => cell(0, tr(lbl), 7)]);
    row(
      PAYHEAD.map((h, i) => () => cell(i, tr(h), 2)),
      30,
    );
    const first = R + 1;
    L.forEach((r) => {
      const c = D.cells(r);
      row(c.map((v, i) => () => (i === 9 ? cell(i, v, 5, `C${R}+D${R}-E${R}-G${R}+H${R}`) : cell(i, v, i < 2 || i === 8 ? 3 : 4))));
    });
    row([...Array(9)].map((_, i) => () => cell(i, "", 0)).concat([() => cell(9, T.sum(L, "net"), 6, `SUM(J${first}:J${R - 1})`)]));
    totRefs[k] = `J${R}`;
    R++;
  };
  grp(T.bank, "تحويل بنكي — BANK", "bank");
  grp(T.cash, "نقداً — CASH", "cash");
  const box = (l, v, f, tot) => {
    row([5, 6, 7, 8].map((i) => () => cell(i, i === 5 ? l : "", tot ? 10 : 8)).concat([() => cell(9, v, tot ? 11 : 9, f)]));
    merges.push(`F${R}:I${R}`);
  };
  box(tr("إجمالي البنك"), T.bankT, totRefs.bank || null);
  const rb = R;
  box(tr("إجمالي الكاش"), T.cashT, totRefs.cash || null);
  const rc = R;
  box(tr("المجموع"), T.allT, `J${rb}+J${rc}`);
  const ra = R;
  box("− " + D.carryLbl, T.carry);
  const rk = R;
  box(tr("المرتبات"), T.total, `J${ra}-J${rk}`, true);
  if (D.notes.length) {
    R++;
    D.notes.forEach(([a, b]) => {
      row([() => cell(0, `* ${a}: ${b}`, 12)]);
      merges.push(`A${R}:J${R}`);
    });
  }
  R++;
  row([
    () => cell(0, tr("المحاسب"), 7),
    () => cell(4, tr("المدير العام") + (D.A && D.A.ok ? ` — ✓ ${tr("معتمد")} ${D.A.by} ${D.A.date}` : ""), 7),
    () => cell(8, tr("الختم"), 7),
  ]);
  const widths = [11, 24, 13, 11, 11, 13, 12, 10, 9, 14];
  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView rightToLeft="1" workbookViewId="0"/></sheetViews>
<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols><sheetData>${rows.join("")}</sheetData><mergeCells count="${merges.length}">${merges.map((x) => `<mergeCell ref="${x}"/>`).join("")}</mergeCells>
<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="1"/></worksheet>`;
  return [
    [
      "[Content_Types].xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
    ],
    [
      "_rels/.rels",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    ],
    [
      "xl/workbook.xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView/></bookViews><sheets><sheet name="${xEsc(m)}" sheetId="1" r:id="rId1"/></sheets><calcPr fullCalcOnLoad="1"/></workbook>`,
    ],
    [
      "xl/_rels/workbook.xml.rels",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    ],
    ["xl/styles.xml", XSTY],
    ["xl/worksheets/sheet1.xml", sheet],
  ];
}
async function makePayXlsx(m) {
  const blob = zipStore(payXlsxParts(m));
  if (!downloads) throw new Error(tr("الحفظ غير متاح في هذا العرض"));
  try {
    await downloads.save({ filename: `${tr("كشف المرتبات")} ${m}.xlsx`, data: blob });
    S.lastPdf = "pay";
  } catch (err) {
    if (err && err.code === "declined") toast("لم يُحفظ الملف");
    else throw new Error((err && err.message) || "تعذر الحفظ");
  }
}
async function makeEmpPdf(id) {
  const e = staffById(id);
  if (!e) return;
  const L = salEntries(id).sort(
    (a, b) => (a.salMonth || "").localeCompare(b.salMonth || "") || String(a.date).localeCompare(String(b.date)),
  );
  const blocks = [
    `<div class="rb"><h2>${tr("كشف الموظف")}: ${esc(e.name)}${e.no ? ` (${esc(e.no)})` : ""}</h2><p style="margin:0 0 8px">${tr("الراتب الأساسي")}: <b class="num">${money(e.salary)}</b> · ${tr("البدلات")}: <b class="num">${money(e.allow)}</b> · ${staffMode(e) === "bank" ? "BANK" : "CASH"}</p>${tbl(
      [tr("الشهر"), tr("التاريخ"), tr("البيان"), tr("الأساسي + البدلات"), tr("السلفيات"), tr("خصم الغياب"), tr("أخرى"), tr("المبلغ")],
      L.map((x) => {
        const oth = x.salOther != null ? n(x.salOther) : r2p(n(x.salAdd) - n(x.salDed));
        return `<tr><td>${esc(monthName(x.salMonth || prevMonthOf(x.date)))}</td><td class="num">${esc(x.date || "")}</td><td>${x.salAdv ? tr("سلفة") : tr("راتب")}</td><td class="num">${x.salAdv ? "" : money(n(x.salGross) + n(x.salAllow))}</td><td class="num">${x.salAdv ? "" : money(x.salAdvDed)}</td><td class="num">${x.salAdv ? "" : n(x.salAbsDed) ? money(x.salAbsDed) : ""}</td><td class="num">${x.salAdv || !oth ? "" : money(oth)}</td><td class="num"><b>${money(x.amount)}</b></td></tr>`;
      }),
      `<tr><th colspan="7">${tr("مجموع ما استلمه")}</th><th class="num">${money(r2p(L.reduce((a, x) => a + n(x.amount), 0)))}</th></tr>`,
    )}</div>`,
  ];
  await cuPdf(`${tr("كشف الموظف")} — ${esc(e.name)}`, blocks, `${tr("كشف الموظف")} ${e.name}.pdf`, "pay");
}

function payLive(m) {
  const T = payTotals(m);
  T.rows.forEach((r) => {
    if (r.paid) return;
    const row = document.querySelector(`tr.payrow[data-emp="${CSS.escape(r.e.id)}"]`);
    if (!row) return;
    const nb = row.querySelector("[data-net]");
    if (nb) {
      nb.textContent = money(r.net);
      nb.classList.toggle("neg", r.net < 0);
    }
    const ad = row.querySelector('[data-pk="absDed"]');
    if (ad) ad.placeholder = String(r.absDed);
  });
  const set = (k, v) => {
    const el = document.querySelector(`[data-tot="${k}"]`);
    if (el) el.textContent = money(v);
  };
  set("bank", T.bankT);
  set("cash", T.cashT);
  set("carry", T.carry);
  set("fromcu", T.fromCu);
  set("total", T.total);
  set("all", T.allT);
  set("gbank", T.bankT);
  set("gcash", T.cashT);
}
app.addEventListener("input", (e) => {
  const t = e.target;
  if (t.id === "pay-adv") S.payAdvAmt = t.value;
  if (t.id === "pay-advn") S.payAdvN = t.value;
  const m = S.payM || prevMonthOf(today());
  if (t.id === "pay-fee") {
    S.payFee = t.value;
    const T = payTotals(m),
      el = document.querySelector('[data-fee="total"]');
    if (el)
      el.textContent = money(
        r2p(
          T.sum(
            T.rows.filter((r) => !r.paid && r.net > 0 && r.mode === "bank"),
            "net",
          ) + n(t.value),
        ),
      );
    return;
  }
  if (t.dataset.pay) {
    const D = payDrafts()[m] || (payDrafts()[m] = {});
    const d = D[t.dataset.pay] || (D[t.dataset.pay] = {});
    d[t.dataset.pk] = t.value;
    payLive(m);
    clearTimeout(S._pdT);
    S._pdT = setTimeout(staffSave, 800);
  } else if (t.dataset.paycarry) {
    const D = payDrafts()[m] || (payDrafts()[m] = {});
    const c = D._carry || (D._carry = { ...(PS().payCarry || {}) });
    c[t.dataset.paycarry] = t.dataset.paycarry === "amount" ? n(t.value) : t.value;
    payLive(m);
    clearTimeout(S._pdT);
    S._pdT = setTimeout(staffSave, 800);
  } else if (t.dataset.staff) {
    const L = staffList();
    const s = L.find((x) => x.id === t.dataset.staff);
    if (!s) return;
    const k = t.dataset.sk;
    s[k] = k === "salary" || k === "allow" ? (t.value === "" ? "" : n(t.value)) : t.value;
    PS().staff = L;
    clearTimeout(S._stT);
    S._stT = setTimeout(staffSave, 700);
  }
});
app.addEventListener("change", (e) => {
  const t = e.target;
  if (t.id === "pay-rcpt") {
    S.payRcpt = (t.files && t.files[0]) || null;
    S.payFee = "";
    S.payRead = null;
    if (S.payRcpt) {
      const m = S.payM || prevMonthOf(today()),
        T = payTotals(m);
      payReadRcpt(
        S.payRcpt,
        T.sum(
          T.rows.filter((r) => !r.paid && r.net > 0 && r.mode === "bank"),
          "net",
        ),
      );
    } else render();
    return;
  }
  if (t.dataset.paym) {
    S.payM = t.value;
    S.payOpen = true;
    render();
  } else if (t.dataset.staff && t.dataset.sk === "mode") {
    clearTimeout(S._stT);
    staffSave();
    S.payOpen = true;
    S.staffOpen = true;
    render();
  }
});
// one advance: taken from the custody now, deducted from the salary from next month's sheet, in N equal instalments
function payAdvRecord(s, v, A) {
    const N = A.length;
    const k = ym(+today().slice(0, 4), +today().slice(5, 7));
    const k2 = nextMonth(k);
    const x = {
      id: uid(),
      kind: "exp",
      by: cuMe,
      holder: "main",
      hv: 2,
      target: "gen",
      cat: "salary",
      pay: "cash",
      supplier: s.name,
      amount: v,
      date: today(),
      desc: `${tr("سلفة")} — ${s.name}${N > 1 ? ` (${N} ${tr("أقساط")})` : ""}`,
      salEmp: s.id,
      salMonth: k2,
      salInstN: N,
      salAmts: A,
      salAdv: 1,
      ok: true,
      fileId: null,
      fileType: null,
      createdAt: Date.now(),
    };
    S.cu[x.id] = x;
    cuPut(x, true);
    toast(`✓ ${tr("سُجّلت سلفة")} ${money(v)} — ${s.name}${N > 1 ? ` · ${N} × ${money(advSched(x)[k2])}` : ""}`);
}
app.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-act]");
  if (!b) return;
  const a = b.dataset.act;
  if (!/^(pay|staff)/.test(a)) return;
  if (a === "payopen" || a === "paygoto") {
    e.preventDefault();
    if (S.view !== "pay") S.payFrom = S.view;
    S.view = "pay";
    S.pick = null;
    if (b.dataset.m) S.payM = b.dataset.m;
    render();
    window.scrollTo(0, 0);
    return;
  }
  if (a === "payback") {
    S.view = S.payFrom && S.payFrom !== "pay" ? S.payFrom : "list";
    render();
    window.scrollTo(0, 0);
    return;
  }
  if (a === "staffopen") {
    e.preventDefault();
    S.staffOpen = !S.staffOpen;
    render();
    return;
  }
  if (!payCan()) return;
  const m = S.payM || prevMonthOf(today());
  const val = (id) => String((document.getElementById(id) || {}).value || "").trim();
  if (a === "paysheet") {
    paySheetApply();
    S.payOpen = true;
    render();
    toast(`✓ ${tr("اعتُمد كشف أكتوبر")}: ${staffActive().length} ${tr("موظف")}`);
    return;
  }
  if (a === "staffadd") {
    const nm = val("staff-new");
    if (!nm) {
      toast(tr("اكتب اسم الموظف"));
      return;
    }
    if (staffList().some((x) => String(x.name).trim() === nm)) {
      toast(tr("الاسم موجود"));
      return;
    }
    PS().staff = [
      ...staffList(),
      {
        id: uid(),
        no: val("staff-no"),
        name: nm,
        salary: n(val("staff-sal")),
        allow: n(val("staff-allow")),
        mode: val("staff-mode") === "bank" ? "bank" : "cash",
        active: true,
      },
    ];
    staffSave();
    S.staffOpen = true;
    S.payOpen = true;
    render();
  } else if (a === "staffoff") {
    const s = staffById(b.dataset.id);
    if (!s) return;
    s.active = s.active === false;
    PS().staff = staffList();
    staffSave();
    render();
  } else if (a === "payadv") {
    S.payAdv = S.payAdv === b.dataset.id ? null : b.dataset.id;
    S.staffOpen = true;
    render();
    setTimeout(() => {
      const i = document.getElementById("pay-adv");
      i && i.focus();
    }, 50);
  } else if (a === "payadvok") {
    const s = staffById(b.dataset.id),
      v = r2p((document.getElementById("pay-adv") || {}).value);
    if (!s || !(v > 0)) {
      toast(tr("اكتب مبلغ السلفة"));
      return;
    }
    if (!cuMe) {
      toast(tr("اكتب اسمك أولاً"));
      return;
    }
    const N = Math.min(24, Math.max(1, parseInt((document.getElementById("pay-advn") || {}).value) || 1));
    payAdvRecord(s, v, advSplit(v, N));
    S.payAdv = null; S.payAdvAmt = ""; S.payAdvN = "";
    render();
  } else if (a === "payadvpg") {
    e.preventDefault();
    S.view = "adv";
    S.advOpen = null;
    render();
    window.scrollTo(0, 0);
  } else if (a === "payadvback") {
    S.view = "ppl";
    render();
    window.scrollTo(0, 0);
  } else if (a === "payadvn") {
    S.advN = b.dataset.n;
    render();
  } else if (a === "payadvdel") {
    const x = S.cu[b.dataset.id];
    if (!x || !x.salAdv || !cuEditor() || advStarted(x, b.dataset.emp)) return;
    const k = "cu" + x.id;
    if (S.armed !== k) {
      S.armed = k;
      render();
      setTimeout(() => {
        if (S.armed === k) {
          S.armed = null;
          render();
        }
      }, 4000);
      return;
    }
    S.armed = null;
    const snap = cuSnap([x.id]);
    cuDel(x.id);
    undoToast("🗑️ " + tr("حُذفت السلفة وأُعيد مبلغها للعهدة"), snap);
    render();
  } else if (a === "payadvby") {
    S.advBy = b.dataset.by;
    render();
  } else if (a === "payadvedit") {
    S.advEd = S.advEd && S.advEd.id === b.dataset.id && S.advEd.k === b.dataset.k ? null : { id: b.dataset.id, k: b.dataset.k };
    render();
    setTimeout(() => {
      const i = document.getElementById("adv-ed");
      i && (i.focus(), i.select());
    }, 50);
  } else if (a === "payadvedok") {
    const E = S.advEd,
      x = E && S.cu[E.id];
    if (!x || !cuEditor()) return;
    const r = advEditMonth(x, E.k, (document.getElementById("adv-ed") || {}).value);
    if (r.err) return toast(r.err);
    x.salAmts = r.amts;
    x.salInstN = r.amts.length;
    cuPut(x, true);
    S.advEd = null;
    toast(`✓ ${tr("عُدّل القسط")} — ${monthName(E.k)}: ${money(r.v)}`);
    render();
  } else if (a === "payadvemp") {
    S.advOpen = S.advOpen === b.dataset.id ? null : b.dataset.id;
    render();
  } else if (a === "payadvnew") {
    const s = staffById((document.getElementById("adv-emp") || {}).value),
      v = r2p((document.getElementById("adv-amt") || {}).value);
    if (!s) return toast(tr("اختر الموظف"));
    if (!(v > 0)) return toast(tr("اكتب مبلغ السلفة"));
    if (S.advBy === "per" && !(n(S.advPer) > 0)) return toast(tr("اكتب مبلغ القسط"));
    if (!cuMe) return toast(tr("اكتب اسمك أولاً"));
    payAdvRecord(s, v, advPlanOf(v));
    S.advPer = "";
    S.advAmt = "";
    S.advEmp = "";
    S.advN = "1";
    S.advOpen = s.id;
    render();
  } else if (a === "payfeeok") {
    const R = S.payRead || {};
    if (R.sug) {
      S.payFee = String(R.sug);
      render();
    }
  } else if (a === "payskip") {
    const x = S.cu[b.dataset.id];
    if (!x) return;
    const k = b.dataset.m;
    const sk = new Set(x.salSkip || []);
    sk.has(k) ? sk.delete(k) : sk.add(k);
    x.salSkip = [...sk];
    cuPut(x, true);
    render();
  } else if (a === "payappr") {
    if (!isGM()) return;
    if (S.armed !== "payappr") {
      S.armed = "payappr";
      render();
      setTimeout(() => {
        if (S.armed === "payappr") {
          S.armed = null;
          render();
        }
      }, 5000);
      return;
    }
    S.armed = null;
    const rec = { total: payTotals(m).total, sig: paySig(m) };
    if (S.payDb === true) {
      try {
        const d = await window.__payApprove(m, rec);
        S.payStore.payAppr[m] = d || { ...rec, by: S.user.name, date: today() };
      } catch (err) {
        toast(tr("لم يُقبل الاعتماد") + ": " + String((err && err.message) || "").slice(0, 80));
        render();
        return;
      }
    } else {
      const ap = PS().payAppr || (PS().payAppr = {});
      ap[m] = { ...rec, by: S.user.name, date: today(), at: Date.now() };
      staffSave();
    }
    toast(`✓ ${tr("اعتُمد كشف")} ${monthName(m)}`);
    const q = (PS().payAsk || {})[m],
      back = [
        ...new Set(
          [q && q.uid]
            .concat(
              (typeof users === "function" ? users() : [])
                .filter((u) => /^(hosham|هشام)$/i.test(String(u.name || "").trim()))
                .map((u) => u.id),
            )
            .filter((x) => x && x !== (S.user && S.user.id)),
        ),
      ];
    payNotify(
      back,
      `✓ ${tr("اعتمد المدير العام كشف")} ${monthName(m)}`,
      `${tr("المرتبات")} ${money(payTotals(m).total)} ${tr("درهم")}. ${tr("يمكنك الصرف الآن.")}`,
      "payok-" + m,
    );
    render();
  } else if (a === "payask") {
    const T = payTotals(m),
      ids = gmIds();
    if (!ids.length) {
      toast(tr("لا يوجد حساب باسم GM في المستخدمين"));
      return;
    }
    if (
      !payNotify(
        ids,
        `👔 ${tr("كشف مرتبات")} ${monthName(m)} ${tr("بانتظار اعتمادك")}`,
        `${tr("المرتبات")} ${money(T.total)} ${tr("درهم")} · ${T.rows.length} ${tr("موظف")} — ${tr("من")} ${cuMe || ""}. ${tr("افتح التطبيق ← المرتبات ← اعتماد الكشف.")}`,
        "payask-" + m,
      )
    ) {
      toast(tr("الإشعارات غير متاحة الآن"));
      return;
    }
    const ak = PS().payAsk || (PS().payAsk = {});
    ak[m] = { by: cuMe || "", uid: S.user && S.user.id, time: new Date().toTimeString().slice(0, 5) + " " + today(), sig: paySig(m) };
    staffSave();
    toast(`✓ ${tr("أُرسل التنبيه للمدير العام")}`);
    render();
  } else if (a === "payunappr") {
    if (!isGM()) return;
    if (S.payDb === true) {
      try {
        await window.__payUnapprove(m);
        delete S.payStore.payAppr[m];
      } catch (err) {
        toast(String((err && err.message) || "").slice(0, 80));
      }
      render();
      return;
    }
    const ap = PS().payAppr || {};
    delete ap[m];
    PS().payAppr = ap;
    staffSave();
    render();
  } else if (a === "paygo") {
    const A = payAppr(m);
    if (!A || !A.ok) {
      toast(tr("الكشف يحتاج اعتماد المدير العام أولاً"));
      return;
    }
    if (!cuMe) {
      toast(tr("اكتب اسمك أولاً"));
      return;
    }
    if (S.armed !== "paygo") {
      S.armed = "paygo";
      render();
      setTimeout(() => {
        if (S.armed === "paygo") {
          S.armed = null;
          render();
        }
      }, 5000);
      return;
    }
    S.armed = null;
    b.classList.add("busy");
    try {
      await payGo(m);
    } catch (err) {
      toast((err && err.message) || tr("تعذر الصرف"));
    }
    render();
  } else if (a === "paypdf" || a === "payemp" || a === "payxlsx") {
    if (S.busy) return;
    S.busy = true;
    b.classList.add("busy");
    try {
      if (a === "paypdf") await makePayPdf(m);
      else if (a === "payxlsx") await makePayXlsx(m);
      else await makeEmpPdf(b.dataset.id);
    } catch (err) {
      toast((err && err.message) || tr("تعذر الحفظ"));
    }
    S.busy = false;
    render();
  }
});
