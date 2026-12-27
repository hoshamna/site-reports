/* ---------- تقرير المواقع كل ١٥ يوماً (Dec 2026) ----------
   For Hesham and GM (full access): for each site, what the client paid and what was spent in the period, and since the
   start up to the end of the period. Spent = purchases (custody invoices put on the site are among them) + labour +
   other costs, as costs(). Entries without a date count only in the «since the start» figures.
   Periods are halves of a month: 1–15 and 16–end. On the 1st and the 16th the server sends a notification for the half
   just ended (push.ts «sites-report», scheduled in reminders-setup.sql); it opens this report. The server computes the
   same figures (sites_report in ledger-setup.sql) and the app compares them, as for the other ledger figures. */
S.srep = null; // {from, to}
S.srepWant = null; // a report asked for by a notification, opened once signed in
const isoDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
// the half-month that holds a date, and the one before it
function srepHalf(dayStr) {
  const [y, m, d] = dayStr.split("-").map(Number),
    last = new Date(y, m, 0).getDate(),
    k = ym(y, m);
  return d <= 15 ? { from: `${k}-01`, to: `${k}-15` } : { from: `${k}-16`, to: `${k}-${String(last).padStart(2, "0")}` };
}
function srepPrev(p) {
  const d = new Date(p.from + "T12:00:00");
  d.setDate(d.getDate() - 1);
  return srepHalf(isoDay(d));
}
const srepDefault = () => srepPrev(srepHalf(isoDay(new Date())));
const isDay = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d || "");
function siteReport(from, to) {
  const inP = (d) => isDay(d) && d >= from && d <= to,
    upTo = (d) => !(isDay(d) && d > to),
    r2 = (v) => Math.round(v * 100) / 100;
  const rows = Object.values(S.sites)
    .map((s) => {
      const ins = payList(s).map((p) => [n(p.amount), p.date]),
        outs = [
          ...(s.purchases || []).map((p) => [n(p.amount), p.date]),
          ...(s.labor || []).map((l) => [laborAmt(l), l.date]),
          ...(s.otherCosts || []).map((o) => [n(o.amount), o.date]),
        ];
      const sum = (L, f) => L.reduce((a, [v, d]) => a + (f(d || "") ? v : 0), 0);
      const total = siteTotal(s),
        recvAll = sum(ins, upTo),
        spentAll = sum(outs, upTo);
      return {
        id: s.id,
        name: s.name || "",
        status: s.status || "",
        total: r2(total),
        recvP: r2(sum(ins, inP)),
        spentP: r2(sum(outs, inP)),
        recvAll: r2(recvAll),
        spentAll: r2(spentAll),
        remaining: r2(total - recvAll),
        profit: r2(total - spentAll),
        // a site split into works: what each work got in the period and what is left on it
        works: hasScopes(s)
          ? scopeCalc(s)
              .rows.filter((w) => !w.out)
              .map((w) => ({
                name: w.sc.name || tr("عمل"),
                recvP: r2(w.pays.filter((p) => inP(p.date || "")).reduce((a, p) => a + n(p.amount), 0)),
                left: w.left,
              }))
          : null,
      };
    })
    .filter((x) => x.status !== "منتهي" || x.recvP || x.spentP)
    .sort((a, b) => b.recvP + b.spentP - (a.recvP + a.spentP) || a.name.localeCompare(b.name));
  return {
    from,
    to,
    recvP: r2(rows.reduce((a, x) => a + x.recvP, 0)),
    spentP: r2(rows.reduce((a, x) => a + x.spentP, 0)),
    sites: rows.map(({ status, works, ...x }) => x),
    works: Object.fromEntries(rows.filter((x) => x.works).map((x) => [x.id, x.works])),
  };
}
const srepLabel = (p) => {
  const [y, m, d1] = p.from.split("-"),
    d2 = p.to.slice(8);
  return `${+d1} – ${+d2} ${monthName(y + "-" + m)}`;
};
function srepBody(R, forPdf) {
  const line = (l, v, cls) =>
    `<tr><td class="muted">${tr(l)}</td><td class="num ${cls || ""}" style="text-align:left">${money(v)}</td></tr>`;
  return `<div class="srepsum"><div><span class="small muted">${tr("استلمنا في الفترة")}</span><b class="num pos">${money(R.recvP)}</b></div>
     <div><span class="small muted">${tr("صرفنا في الفترة")}</span><b class="num neg">${money(R.spentP)}</b></div></div>
   ${
     R.sites.length
       ? R.sites
           .map(
             (
               x,
             ) => `<div class="srepsite"><div class="row" style="justify-content:space-between"><b><bdi>${esc(x.name)}</bdi></b><span class="small muted">${tr("العقد")} <span class="num">${money(x.total)}</span></span></div>
       <table style="width:100%">${line("استلمنا في الفترة", x.recvP, "pos")}${line("صرفنا في الفترة", x.spentP, "neg")}${line("المستلم حتى نهاية الفترة", x.recvAll)}${line("المصروف حتى نهاية الفترة", x.spentAll)}${line("الباقي عند العميل", x.remaining)}${line("الربح التقديري", x.profit)}</table>${
         (R.works || {})[x.id]
           ? `<table style="width:100%;margin-top:6px" class="small"><tr><th style="text-align:right">${tr("العمل")}</th><th>${tr("في الفترة")}</th><th>${tr("الباقي")}</th></tr>${R.works[x.id].map((w) => `<tr><td><bdi>${esc(w.name)}</bdi></td><td class="num" style="text-align:center">${money(w.recvP)}</td><td class="num" style="text-align:left">${money(w.left)}</td></tr>`).join("")}</table>`
           : ""
       }</div>`,
           )
           .join("")
       : `<p class="muted">${tr("لا توجد مواقع في هذه الفترة.")}</p>`
   }
   <p class="small muted" style="margin:8px 0 0">${tr("المصروف: مشتريات الموقع (ومنها فواتير العهدة على الموقع)، والعمالة، والمصاريف الأخرى.")}</p>`;
}
function srepView() {
  if (!S.srep) S.srep = srepDefault();
  const P = S.srep,
    R = siteReport(P.from, P.to),
    cur = srepHalf(isoDay(new Date())),
    prev = srepPrev(cur);
  const chip = (p, l) =>
    `<button aria-pressed="${p.from === P.from && p.to === P.to}" data-act="srepper" data-from="${p.from}" data-to="${p.to}">${tr(l)}</button>`;
  return `<div class="top top-site"><div class="brand"><button class="backbtn" data-act="srepback" aria-label="${tr("رجوع")}">${lang === "en" ? "←" : "→"}</button><span class="eyebrow u">${esc(coName())}</span><h1>📊 ${tr("تقرير المواقع")}</h1></div><div class="row">${userChip()}</div></div>
   <div class="panel">
    <div class="fchips" role="group" aria-label="${tr("الفترة")}">${chip(prev, "النصف السابق")}${chip(cur, "النصف الحالي")}${chip(srepPrev(prev), "قبله")}</div>
    <div class="row" style="gap:8px;margin-top:8px"><label class="small">${tr("من")}<input type="date" id="srep-from" value="${P.from}" dir="ltr"></label><label class="small">${tr("إلى")}<input type="date" id="srep-to" value="${P.to}" dir="ltr"></label></div>
   </div>
   <div class="panel" id="srep-card"><div class="row" style="justify-content:space-between"><div><b>${tr("تقرير المواقع")}</b><br><span class="small muted">${esc(srepLabel(P))}</span></div><button data-act="sreppdf">📄 PDF</button></div>
    ${srepBody(R)}</div>`;
}
function srepSheetHtml(R) {
  return `<div class="docsheet" dir="rtl" style="width:760px;padding:28px;background:#fff;color:#111;font-family:inherit">
   <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #1d6b46;padding-bottom:10px;margin-bottom:14px">
    <div><b style="font-size:20px">${tr("تقرير المواقع")}</b><br><span>${esc(srepLabel(R))}</span></div>
    <div style="text-align:left"><img src="./logo.png" alt="" style="height:48px"><br><span style="font-size:12px">${esc(coName())}</span></div></div>
   ${srepBody(R, true)}</div>`;
}
async function makeSrepPdf() {
  if (!window.html2canvas || !window.jspdf) throw new Error(tr("مكتبة التقرير لم تُحمّل"));
  const P = S.srep || srepDefault(),
    R = siteReport(P.from, P.to);
  let host = document.getElementById("dochost");
  if (!host) {
    host = document.createElement("div");
    host.id = "dochost";
    host.setAttribute("aria-hidden", "true");
    document.body.appendChild(host);
  }
  host.innerHTML = srepSheetHtml(R);
  translate(host);
  try {
    await document.fonts.ready;
  } catch (e) {}
  const cv = await html2canvas(host.firstElementChild, { scale: 2, backgroundColor: "#ffffff", logging: false });
  host.innerHTML = "";
  const { jsPDF } = window.jspdf;
  const pdf = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait" });
  const W = 210,
    H = 297,
    pagePx = Math.floor((cv.width * H) / W);
  // a long report goes on as many pages as it needs
  for (let y = 0, first = true; y < cv.height; y += pagePx, first = false) {
    const part = document.createElement("canvas");
    part.width = cv.width;
    part.height = Math.min(pagePx, cv.height - y);
    part.getContext("2d").drawImage(cv, 0, y, cv.width, part.height, 0, 0, cv.width, part.height);
    if (!first) pdf.addPage();
    pdf.addImage(part.toDataURL("image/jpeg", 0.92), "JPEG", 0, 0, W, (part.height * W) / cv.width);
  }
  if (!downloads) throw new Error(tr("الحفظ غير متاح في هذا العرض"));
  try {
    await downloads.save({ filename: `${tr("تقرير المواقع")} ${P.from} - ${P.to}.pdf`, data: pdf.output("blob") });
  } catch (err) {
    if (err && err.code === "declined") toast("لم يُحفظ الملف");
    else throw new Error((err && err.message) || "تعذر الحفظ");
  }
}
// a report asked for by a notification (?open=srep&from=…&to=…), opened once signed in as full access
function srepAsk(url) {
  try {
    const q = new URL(url, location.href).searchParams;
    if (q.get("open") !== "srep") return;
    const from = q.get("from"),
      to = q.get("to");
    S.srepWant = isDay(from) && isDay(to) ? { from, to } : srepDefault();
  } catch (e) {}
}
function srepMaybeOpen() {
  if (!S.srepWant || !S.user || !isAdmin()) return;
  S.srep = S.srepWant;
  S.srepWant = null;
  S.view = "srep";
  try {
    if (/[?&]open=srep/.test(location.search)) history.replaceState(null, "", location.pathname);
  } catch (e) {}
}
srepAsk(location.href);
if (navigator.serviceWorker)
  navigator.serviceWorker.addEventListener("message", (e) => {
    if (e.data && e.data.open) {
      srepAsk(e.data.open);
      if (S.srepWant) render();
    }
  });
app.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-act]");
  if (!b) return;
  const a = b.dataset.act;
  if (a === "duesopen") {
    S.view = "dues";
    render();
    window.scrollTo(0, 0);
  } else if (a === "duesback") {
    S.view = "list";
    render();
  } else if (a === "duesgo") {
    goSite(b.dataset.id);
    S.tab = "money";
    render();
    window.scrollTo(0, 0);
  } else if (a === "srepopen") {
    S.pick = null;
    S.srep = S.srep || srepDefault();
    S.view = "srep";
    render();
    window.scrollTo(0, 0);
  } else if (a === "srepback") {
    S.view = "list";
    render();
  } else if (a === "srepper") {
    S.srep = { from: b.dataset.from, to: b.dataset.to };
    render();
  } else if (a === "sreppdf") {
    if (S.busy) return;
    S.busy = true;
    b.classList.add("busy");
    try {
      await makeSrepPdf();
    } catch (err) {
      toast(tr("تعذر إنشاء التقرير") + ": " + String((err && err.message) || err).slice(0, 80));
    } finally {
      S.busy = false;
      b.classList.remove("busy");
    }
  }
});
app.addEventListener("change", (e) => {
  const t = e.target;
  if (t.id !== "srep-from" && t.id !== "srep-to") return;
  const from = document.getElementById("srep-from").value,
    to = document.getElementById("srep-to").value;
  if (isDay(from) && isDay(to) && from <= to) {
    S.srep = { from, to };
    render();
  } else toast(tr("اختر تاريخين صحيحين، البداية قبل النهاية"));
});

Object.entries({
  "تقرير المواقع": "Sites report",
  "في الفترة": "In the period",
  العمل: "Work",
  "تقرير المواقع — كل المواقع": "Sites report — all sites",
  "المستلم والمصروف كل ١٥ يوماً": "Received and spent, every 15 days",
  "استلمنا في الفترة": "Received in the period",
  "صرفنا في الفترة": "Spent in the period",
  "المستلم حتى نهاية الفترة": "Received up to the period's end",
  "المصروف حتى نهاية الفترة": "Spent up to the period's end",
  "الباقي عند العميل": "Still due from the client",
  "الربح التقديري": "Estimated profit",
  العقد: "Contract",
  "النصف السابق": "Last half-month",
  الفترة: "Period",
  "النصف الحالي": "This half-month",
  قبله: "The one before",
  من: "From",
  إلى: "To",
  "لا توجد مواقع في هذه الفترة.": "No sites in this period.",
  "المصروف: مشتريات الموقع (ومنها فواتير العهدة على الموقع)، والعمالة، والمصاريف الأخرى.":
    "Spent: the site's purchases (custody invoices put on the site among them), labour and other costs.",
  "تعذر إنشاء التقرير": "Could not make the report",
  "اختر تاريخين صحيحين، البداية قبل النهاية": "Choose two valid dates, the start before the end",
  "قيمة المشروع = مجموع الأعمال أدناه.": "The project value is the sum of the works below.",
  "قيمة عرض السعر (المطلوب من العميل)": "Quotation value (what the client pays)",
  الإضافات: "Extras",
  إضافة: "Extra",
  المعتمدة: "Approved",
  "بانتظار الموافقة": "Awaiting approval",
  "أعمال أو مبالغ أُضيفت بعد عرض السعر. المعتمدة من العميل تُضاف إلى قيمة المشروع وتُستحق كاملة؛ التي بانتظار الموافقة تبقى خارج المطلوب.":
    "Work or amounts added after the quotation. Those the client approved add to the project value and are due in full; those awaiting approval stay out of what is asked.",
  "معتمدة — مستحقة": "Approved — due",
  "مدفوعة ✓": "Paid ✓",
  "المبلغ (المطلوب من العميل)": "Amount (what the client pays)",
  "مثلاً: نافذة إضافية في غرفة الخادمة": "e.g. an extra window in the maid's room",
  المرجع: "Reference",
  "معتمدة من العميل": "Approved by the client",
  "تخص عمل": "For work",
  "— الموقع كله —": "— Whole site —",
  "— العقد —": "— Contract —",
  "القيمة تشمل الإضافات المعتمدة": "The value includes approved extras",
  "يُحسب في إجمالي المشروع": "Counted in the project total",
  "مخفي عن العميل في التقرير، ولا يدخل في الإجمالي ولا المستحق": "Hidden from the client's report; not in the total or what is due",
  "خارج الإجمالي": "Not in total",
  "رابط اعتماد للعميل": "Approval link for the client",
  "يفتحه العميل بدون تسجيل دخول، ويعتمد أو يرفض باسمه": "The client opens it without signing in and approves or rejects in their name",
  "✓ اعتمدها العميل": "✓ Approved by the client",
  "✕ رفضها العميل": "✕ Rejected by the client",
  "المبلغ يشمل ضريبة 5%": "The amount includes 5% VAT",
  "قبل الضريبة": "Before VAT",
  الضريبة: "VAT",
  "هذه الدفعة لأي عمل؟": "Which work is this payment for?",
  "— غير موزعة —": "— Not assigned —",
  "تقسيم على عملين": "Split over two works",
  الأعمال: "Works",
  اختياري: "Optional",
  "إذا كان للموقع أكثر من عرض سعر (مثلاً: النوافذ، الدرابزين، اللوفر)، قسّمه إلى أعمال: لكل عمل قيمته وضريبته وحالته وجدول دفعاته، وكل دفعة تُنسب لعملها. القيمة الحالية والدفعات المسجلة تنتقل إلى العمل الأول.":
    "If the site has more than one quotation (windows, handrail, louvers…), split it into works: each with its value, VAT, status and payment schedule, and each payment assigned to its work. The current value and recorded payments move to the first work.",
  "تقسيم الموقع إلى أعمال": "Split the site into works",
  أعمال: "works",
  "دفعات غير موزعة على عمل": "Payments not assigned to a work",
  "اختر عملها من «الدفعات المستلمة» أدناه.": "Choose their work under «Payments received» below.",
  عمل: "Work",
  "اسم العمل": "Work name",
  "مثلاً: النوافذ والفريم الثابت": "e.g. Windows and fixed frames",
  "رقم عرض السعر": "Quotation no.",
  "القيمة قبل الضريبة": "Value before VAT",
  "عليه ضريبة 5%": "VAT 5% applies",
  "نسبة الإنجاز %": "Progress %",
  "جدول دفعات هذا العمل": "This work's payment schedule",
  "اسم الدفعة": "Payment name",
  "النسبة %": "Percent %",
  "عند إنجاز %": "At progress %",
  تأكيد: "Confirm",
  "تأكيد — دفعاته تصبح غير موزعة": "Confirm — its payments become unassigned",
  "حذف العمل": "Delete work",
  "إضافة عمل": "Add work",
  "لم يبدأ": "Not started",
  تصنيع: "Fabrication",
  تركيب: "Installation",
  منجز: "Completed",
  "عند التوقيع (مقدم)": "On signing (advance)",
  "عند نسبة إنجاز": "At a progress level",
  "عند التسليم": "On handover",
  "العقد الأساسي": "Main contract",
  "دفعة مقدمة": "Advance payment",
  "عند التوريد": "On delivery",
  جزء: "part",
  "أُضيف سطر ثانٍ لنفس الدفعة: اكتب مبلغه واختر عمله، وأنقص مبلغ السطر الأول بالقدر نفسه":
    "A second line was added for the same payment: type its amount and choose its work, and reduce the first line by the same amount",
}).forEach(([k, v]) => {
  if (EN[k] === undefined) EN[k] = v;
});
