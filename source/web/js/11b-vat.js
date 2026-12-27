/* ---------- quarterly VAT report (Nov 2026) ----------
   Quarters follow the calendar: Jan–Mar, Apr–Jun, Jul–Sep, Oct–Dec.
   Sales = tax invoices issued on site payments, less credit notes. Purchases = every custody invoice (cash, credit or direct transfer) by invoice date.
   Left out of purchases, as the general manager asked: fuel, salaries, and government services (residence and labour card renewals and other fees). */
const VAT_GOVRE =
  /إقامة|اقامة|الإقامة|residen|visa|فيزا|تأشير|تاشير|بطاقة عمل|بطاقة العمل|labou?r card|work permit|تصريح عمل|tasheel|تسهيل|amer|آمر|emirates id|الهوية|هوية|immigration|الجنسية|mohre|وزارة الموارد/i;
function vatOut(x) {
  const t = `${x.supplier || ""} ${x.desc || ""}`;
  if (x.cat === "fuel" || (!x.cat && FUELRE.test(t))) return "fuel";
  if (x.cat === "salary") return "salary";
  if (x.cat === "gov" || VAT_GOVRE.test(t)) return "gov";
  return "";
}
const VAT_WHY = { fuel: "وقود", salary: "مرتبات", gov: "رسوم حكومية" };
// purchase VAT counts only on invoices made out to the company (its name or TRN as the buyer), 26 Nov 2026
const coKey = (s) =>
  String(s || "")
    .toLowerCase()
    .replace(/[^a-z0-9\u0621-\u064a]+/g, "")
    .replace(/[أإآ]/g, "ا");
function coMatch(buyer, buyerTrn) {
  const b = coKey(buyer),
    trn = String(S.settings.trn || "").replace(/\D/g, ""),
    bt = String(buyerTrn || "").replace(/\D/g, "");
  if (trn && bt && bt === trn) return true;
  if (!b) return false;
  if (/aseel|اصيل/.test(b)) return true;
  return [S.settings.company, S.settings.companyEn, S.settings.legalName]
    .map(coKey)
    .some((k) => k.length >= 4 && b.includes(k.slice(0, Math.min(k.length, 12))));
}
// from a reading: who the invoice is made out to; a choice made by hand (vatCoHand) is kept
function vatBuyerFrom(x, d) {
  if (!d || typeof d !== "object" || !("buyer" in d)) return;
  x.buyer = String(d.buyer || "").slice(0, 120);
  const bt = String(d.buyerTrn || "").replace(/\D/g, "");
  if (bt) x.buyerTrn = bt.slice(0, 15);
  if (d.taxInvoice !== undefined) x.taxInv = !!d.taxInvoice;
  if (!x.vatCoHand) x.vatCo = coMatch(x.buyer, x.buyerTrn) ? "yes" : "no";
}
const vatKnown = (x) => x.vat !== undefined && x.vat !== null && String(x.vat).trim() !== "";
const vat5 = (a) => Math.round(((n(a) * 5) / 105) * 100) / 100;
function vatQuarters(count) {
  const t = today();
  let y = +t.slice(0, 4),
    q = Math.floor((+t.slice(5, 7) - 1) / 3);
  const out = [];
  for (let i = 0; i < count; i++) {
    const m0 = q * 3 + 1,
      last = new Date(y, m0 + 2, 0).getDate();
    out.push({
      key: `${y}-Q${q + 1}`,
      from: `${y}-${pad2(m0)}-01`,
      to: `${y}-${pad2(m0 + 2)}-${pad2(last)}`,
      label: `${tr("الربع")} ${q + 1} · ${monthName(y + "-" + pad2(m0))} – ${monthName(y + "-" + pad2(m0 + 2))}`,
    });
    q--;
    if (q < 0) {
      q = 3;
      y--;
    }
  }
  return out;
}
function vatData(P) {
  const inR = (d) => d >= P.from && d <= P.to;
  const sales = [];
  Object.values(S.docs || {}).forEach((x) => {
    if (x.kind === "rv" || x.status !== "issued" || !inR(x.invoiceDate || "")) return;
    const c = docCalc(x);
    if (!c.vat) return;
    // a credit note takes its amount and VAT off the sales of the quarter it is issued in (same rounding, then negated)
    const sg = x.kind === "cn" ? -1 : 1;
    sales.push({
      date: x.invoiceDate,
      no: x.no || "",
      to: x.to || "",
      site: (S.sites[x.siteId] || {}).name || x.project || "",
      net: sg * c.sub,
      vat: sg * c.vat,
      gross: sg * c.total,
      cn: sg < 0,
    });
  });
  Object.values(S.sites).forEach((s) =>
    (s.payments || []).forEach((p) => {
      const v = p.invoice;
      if (!v || v.docId) return;
      const d = /^\d{4}-\d{2}-\d{2}$/.test(v.date || "") ? v.date : p.date || "";
      if (!inR(d)) return;
      const sp = vatSplit(v.gross, n(v.rate));
      sales.push({ date: d, no: v.no || "", to: v.to || "", site: s.name || "", net: sp.net, vat: sp.vat, gross: sp.gross });
    }),
  );
  const pur = [],
    out = [],
    miss = [],
    notCo = [],
    unchk = [],
    inc = [];
  Object.values(S.cu)
    .filter((x) => isCost(x) && inR(dateOf(x)))
    .forEach((x) => {
      const why = vatOut(x);
      const row = {
        id: x.id,
        date: dateOf(x),
        supplier: cuName(x),
        invNo: x.invNo || "",
        trn: x.supTrn || "",
        buyer: x.buyer || "",
        gross: n(x.amount),
        why,
      };
      if (why) {
        out.push(row);
        return;
      }
      if (x.vatCo === "no") {
        notCo.push(row);
        return;
      }
      if (x.vatCo !== "yes") {
        unchk.push(row);
        return;
      }
      // tax-incomplete (the threshold or more without its number, VAT, TRN or buyer, or net + VAT ≠ total): not counted
      if (taxGaps(x).length) {
        row.gaps = taxGaps(x);
        inc.push(row);
        return;
      }
      if (!vatKnown(x)) {
        miss.push(row);
        row.vat = 0;
        row.net = row.gross;
        pur.push(row);
        return;
      }
      row.vat = n(x.vat);
      row.net = Math.round((row.gross - row.vat) * 100) / 100;
      pur.push(row);
    });
  const S_ = (k) => (a) => Math.round(a.reduce((t, r) => t + n(r[k]), 0) * 100) / 100;
  sales.sort((a, b) => a.date.localeCompare(b.date));
  pur.sort((a, b) => a.date.localeCompare(b.date));
  out.sort((a, b) => a.date.localeCompare(b.date));
  notCo.sort((a, b) => a.date.localeCompare(b.date));
  unchk.sort((a, b) => a.date.localeCompare(b.date));
  const r = {
    sales,
    pur,
    out,
    miss,
    notCo,
    unchk,
    inc,
    incGross: S_("gross")(inc),
    ncGross: S_("gross")(notCo),
    ucGross: S_("gross")(unchk),
    sNet: S_("net")(sales),
    sVat: S_("vat")(sales),
    sGross: S_("gross")(sales),
    pNet: S_("net")(pur),
    pVat: S_("vat")(pur),
    pGross: S_("gross")(pur),
    oGross: S_("gross")(out),
  };
  r.due = Math.round((r.sVat - r.pVat) * 100) / 100;
  r.dNet = Math.round((r.sNet - r.pNet) * 100) / 100;
  r.dGross = Math.round((r.sGross - r.pGross) * 100) / 100;
  return r;
}
// sales, purchases and the difference: before VAT, VAT, total
const vatSumRows = (d) => [
  ["المبيعات", d.sNet, d.sVat, d.sGross, ""],
  ["المشتريات", d.pNet, d.pVat, d.pGross, ""],
  ["الفرق", d.dNet, d.due, d.dGross, "diff"],
];
function vatSumTable(d, money_) {
  const mm = money_ || money;
  return `<table class="vatsum"><thead><tr><th></th><th>${tr("قبل الضريبة")}</th><th>${tr("الضريبة")}</th><th>${tr("الإجمالي")}</th></tr></thead><tbody>
   ${vatSumRows(d)
     .map(
       ([l, a, b, c, k]) =>
         `<tr class="${k}"><th>${tr(l)}</th><td class="num">${mm(a)}</td><td class="num">${mm(b)}</td><td class="num">${mm(c)}</td></tr>`,
     )
     .join("")}</tbody></table>`;
}
function vatPanel() {
  if (!isAdmin()) return "";
  const Q = vatQuarters(6);
  const P = Q.find((q) => q.key === S.vatQ) || Q[1] || Q[0];
  const d = vatData(P);
  return `<details class="panel vatbox" ${S.vatOpen ? "open" : ""}><summary style="cursor:pointer;font-weight:600" data-act="vatopen">🧾 تقرير الضريبة (كل 3 أشهر)</summary>
   <label>الفترة<select id="vat-q" data-vatq="1">${Q.map((q) => `<option value="${q.key}" ${q.key === P.key ? "selected" : ""}>${esc(q.label)}</option>`).join("")}</select></label>
   <div class="stats"><div class="stat"><span class="small muted">ضريبة المبيعات</span><b class="num">${money(d.sVat)}</b><span class="small muted"><span class="num">${d.sales.length}</span> فاتورة ضريبية</span></div>
    <div class="stat"><span class="small muted">ضريبة المشتريات</span><b class="num">${money(d.pVat)}</b><span class="small muted"><span class="num">${d.pur.length}</span> فاتورة</span></div>
    <div class="stat ${d.due >= 0 ? "hl" : "good"}" style="grid-column:1/-1"><span class="small">${d.due >= 0 ? "المستحق للهيئة" : "المسترد من الهيئة"}</span><b class="num">${money(Math.abs(d.due))} <small>درهم</small></b></div></div>
   ${vatSumTable(d)}
   <p class="small muted" style="margin:0">لا تدخل في المشتريات: الوقود، والمرتبات، والرسوم الحكومية (تجديد الإقامة وبطاقة العمل وغيرها) — <span class="num">${d.out.length}</span> فاتورة بقيمة <span class="num">${money(d.oGross)}</span> درهم.</p>
   <p class="small muted" style="margin:0">${tr("ضريبة المشتريات تُحسب فقط على الفواتير الصادرة باسم الشركة.")}${d.notCo.length ? ` ${tr("ليست باسم الشركة")}: <span class="num">${d.notCo.length}</span> ${tr("فاتورة بقيمة")} <span class="num">${money(d.ncGross)}</span> ${tr("درهم")}.` : ""}</p>
   ${
     d.unchk.length
       ? `<div class="notice small dupbox"><b>🔎 <span class="num">${d.unchk.length}</span> ${tr("فاتورة لم يُعرف بعد إن كانت باسم الشركة")} (<span class="num">${money(d.ucGross)}</span> ${tr("درهم")})</b><span>${tr("لا تُحسب ضريبتها حتى يُعرف ذلك. يقرأ التطبيق اسم المشتري والضريبة من صورها، أو حدّد ذلك في كل فاتورة من «فاتورة باسم الشركة؟».")}</span>
     <div class="row">${cuEditor() ? `<button class="primary ${S.vatReading ? "busy" : ""}" data-act="vatread" data-q="${P.key}">${S.vatReading ? `${tr("جارٍ القراءة")} <span class="num">${S.vatReading}</span>` : "🔄 " + tr("قراءتها من الصور")}</button>` : ""}<button class="ghost" data-act="vatunchk" data-q="${P.key}">${tr("عرضها")}</button></div></div>`
       : ""
   }
   ${
     d.miss.length
       ? `<div class="notice small dupbox"><b>⚠️ <span class="num">${d.miss.length}</span> فاتورة لم تُسجَّل ضريبتها</b><span>تُحسب ضريبتها صفراً حتى تُدخلها. افتح الفاتورة واكتب مبلغ الضريبة كما هو مكتوب فيها، أو احسب 5% للكل إذا كانت كلها من موردين مسجّلين في الضريبة.</span>
     <div class="row"><button class="${S.armed === "vat5" ? "danger armed" : ""}" data-act="vat5" data-q="${P.key}">${S.armed === "vat5" ? "اضغط مرة أخرى للتأكيد" : "احسب 5% لهذه الفواتير"}</button><button class="ghost" data-act="vatmiss" data-q="${P.key}">عرضها</button></div></div>`
       : ""
   }
   ${
     d.inc.length
       ? `<div class="notice small dupbox"><b>🧾 <span class="num">${d.inc.length}</span> ${tr("فاتورة ناقصة ضريبياً")} (<span class="num">${money(d.incGross)}</span> ${tr("درهم")})</b><span>${tr("لا تُحتسب ضريبتها حتى تكتمل: رقم الفاتورة، والضريبة، وTRN المورد، واسم المشتري، وأن يساوي الصافي مع الضريبة الإجمالي.")}</span><div class="row"><button class="ghost" data-act="cuacopenl" data-k="gap">${tr("عرضها")}</button></div></div>`
       : ""
   }
   <div class="row"><button class="primary" data-act="vatpdf" data-q="${P.key}">📄 PDF</button><button data-act="vatxls" data-q="${P.key}">📊 Excel</button></div>
   ${pdfNotice("vat")}${vatLockBox(P)}</details>`;
}
// locking a quarter once its return is filed (Hesham and GM): nothing dated inside it changes after; reopening needs a reason
function vatLockBox(P) {
  const L = (S.vatLocks || []).find((q) => q.key === P.key);
  if (L)
    return `<div class="notice small vatlock"><b>🔒 ${tr("الربع مقفل")}</b><span>${tr("أقفله")} ${esc(L.by || "")} · <span class="num">${esc(String(L.at || "").slice(0, 10))}</span>. ${tr("لا يُضاف ولا يُعدَّل ولا يُحذف شيء بتاريخ داخله. الفاتورة المتأخرة تُسجَّل في الفترة المفتوحة.")}</span>
     ${cuEditor() ? `<label>${tr("سبب إعادة الفتح")}<input id="vat-why" value="${esc(S.vatWhy || "")}"></label><button class="ghost danger ${S.armed === "vatopen" + P.key ? "armed" : ""}" data-act="vatreopen" data-q="${P.key}">${S.armed === "vatopen" + P.key ? tr("اضغط مرة أخرى لإعادة الفتح") : tr("↩️ إعادة فتح الربع")}</button>` : ""}</div>`;
  if (!cuEditor() || P.to >= today())
    return P.to >= today() ? `<p class="small muted" style="margin:6px 0 0">${tr("يُقفل الربع بعد انتهائه وتقديم الإقرار.")}</p>` : "";
  return `<button class="${S.armed === "vatlock" + P.key ? "danger armed" : ""}" data-act="vatlock" data-q="${P.key}" style="margin-top:8px">${S.armed === "vatlock" + P.key ? tr("اضغط مرة أخرى: بعد الإقفال لا تعديل بتاريخ داخل الربع") : "🔒 " + tr("إقفال الربع بعد تقديم الإقرار")}</button>`;
}
async function makeVatPdf(P) {
  const d = vatData(P);
  const co = S.settings;
  const m = (v) => `<td class="num">${money(v)}</td>`;
  const blocks = [];
  blocks.push(`<div class="rb"><div class="info" style="grid-template-columns:1fr 1fr"><div><span>${tr("الفترة")}: </span><b class="num">${fmtD(P.from)} – ${fmtD(P.to)}</b></div>${co.trn ? `<div><span>TRN: </span><b class="num">${esc(co.trn)}</b></div>` : ""}</div>
   <h2>${tr("ملخص الضريبة")}</h2><div class="kv" style="grid-template-columns:repeat(3,1fr)"><div>${tr("ضريبة المبيعات")}<b class="num">${money(d.sVat)}</b></div><div>${tr("ضريبة المشتريات")}<b class="num">${money(d.pVat)}</b></div><div class="hl">${d.due >= 0 ? tr("المستحق للهيئة") : tr("المسترد من الهيئة")}<b class="num">${money(Math.abs(d.due))}</b></div></div>
   <h2>${tr("المجاميع")}</h2>${tbl(
     ["", tr("قبل الضريبة"), tr("الضريبة"), tr("الإجمالي")],
     vatSumRows(d).map(([l, a, b, c, k]) => `<tr${k ? ' style="font-weight:700"' : ""}><td>${tr(l)}</td>${m(a)}${m(b)}${m(c)}</tr>`),
   )}</div>`);
  blocks.push(
    `<div class="rb"><h2>${tr("المبيعات (الفواتير الضريبية)")}</h2>${
      d.sales.length
        ? tbl(
            [tr("التاريخ"), tr("رقم الفاتورة"), tr("العميل"), tr("المشروع"), tr("المبلغ قبل الضريبة"), tr("الضريبة"), tr("الإجمالي")],
            d.sales.map(
              (r) =>
                `<tr><td class="num">${fmtD(r.date)}</td><td class="num">${esc(r.no)}</td><td class="u">${esc(r.to)}</td><td class="u">${esc(r.site)}</td>${m(r.net)}${m(r.vat)}${m(r.gross)}</tr>`,
            ),
            `<tr><th colspan="4">${tr("الإجمالي")}</th><th class="num">${money(d.sNet)}</th><th class="num">${money(d.sVat)}</th><th class="num">${money(d.sGross)}</th></tr>`,
          )
        : `<p>${tr("لا توجد فواتير ضريبية في هذه الفترة.")}</p>`
    }</div>`,
  );
  blocks.push(`<div class="rb"><h2>${tr("المشتريات")}</h2>${
    d.pur.length
      ? tbl(
          [tr("التاريخ"), tr("المورد"), tr("رقم الفاتورة"), "TRN", tr("المبلغ قبل الضريبة"), tr("الضريبة"), tr("الإجمالي")],
          d.pur.map(
            (r) =>
              `<tr><td class="num">${fmtD(r.date)}</td><td class="u">${esc(r.supplier)}${d.miss.includes(r) ? " ⚠️" : ""}</td><td class="num">${esc(r.invNo)}</td><td class="num">${esc(r.trn)}</td>${m(r.net)}${m(r.vat)}${m(r.gross)}</tr>`,
          ),
          `<tr><th colspan="4">${tr("الإجمالي")}</th><th class="num">${money(d.pNet)}</th><th class="num">${money(d.pVat)}</th><th class="num">${money(d.pGross)}</th></tr>`,
        )
      : `<p>${tr("لا توجد مشتريات في هذه الفترة.")}</p>`
  }
   ${d.miss.length ? `<p style="font-size:12px;color:#a86a12">⚠️ ${tr("فواتير لم تُسجَّل ضريبتها، وحُسبت ضريبتها صفراً")}: <b class="num">${d.miss.length}</b></p>` : ""}</div>`);
  if (d.notCo.length || d.unchk.length)
    blocks.push(
      `<div class="rb"><h2>${tr("مشتريات لا تُحسب ضريبتها")}</h2>${tbl(
        [tr("التاريخ"), tr("المورد"), tr("المشتري في الفاتورة"), tr("السبب"), tr("المبلغ")],
        [...d.notCo.map((r) => [r, tr("ليست باسم الشركة")]), ...d.unchk.map((r) => [r, tr("لم يُتحقق من اسم المشتري")])].map(
          ([r, why]) =>
            `<tr><td class="num">${fmtD(r.date)}</td><td class="u">${esc(r.supplier)}</td><td class="u">${esc(r.buyer || "—")}</td><td>${why}</td>${m(r.gross)}</tr>`,
        ),
        `<tr><th colspan="4">${tr("الإجمالي")}</th><th class="num">${money(d.ncGross + d.ucGross)}</th></tr>`,
      )}</div>`,
    );
  if (d.out.length)
    blocks.push(
      `<div class="rb"><h2>${tr("لا تدخل في الضريبة")}</h2>${tbl(
        [tr("التاريخ"), tr("المورد"), tr("السبب"), tr("المبلغ")],
        d.out.map(
          (r) =>
            `<tr><td class="num">${fmtD(r.date)}</td><td class="u">${esc(r.supplier)}</td><td>${tr(VAT_WHY[r.why])}</td>${m(r.gross)}</tr>`,
        ),
        `<tr><th colspan="3">${tr("الإجمالي")}</th><th class="num">${money(d.oGross)}</th></tr>`,
      )}</div>`,
    );
  await cuPdf(`${tr("تقرير الضريبة")} — ${esc(P.label)}`, blocks, `${tr("تقرير الضريبة")} ${P.key}.pdf`, "vat");
}
async function makeVatXls(P) {
  const d = vatData(P);
  const q = (v) => {
    const s = String(v ?? "");
    return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const L = [];
  const row = (...a) => L.push(a.map(q).join(","));
  row(tr("تقرير الضريبة"), P.label);
  row(tr("الفترة"), P.from, P.to);
  if (S.settings.trn) row("TRN", S.settings.trn);
  row("");
  row(tr("ضريبة المبيعات"), d.sVat);
  row(tr("ضريبة المشتريات"), d.pVat);
  row(d.due >= 0 ? tr("المستحق للهيئة") : tr("المسترد من الهيئة"), Math.abs(d.due));
  row("");
  row(tr("المجاميع"), tr("قبل الضريبة"), tr("الضريبة"), tr("الإجمالي"));
  vatSumRows(d).forEach(([l, a, b, c]) => row(tr(l), a, b, c));
  row("");
  row(tr("المبيعات (الفواتير الضريبية)"));
  row(tr("التاريخ"), tr("رقم الفاتورة"), tr("العميل"), tr("المشروع"), tr("المبلغ قبل الضريبة"), tr("الضريبة"), tr("الإجمالي"));
  d.sales.forEach((r) => row(r.date, r.no, r.to, r.site, r.net, r.vat, r.gross));
  row(tr("الإجمالي"), "", "", "", d.sNet, d.sVat, d.sGross);
  row("");
  row(tr("المشتريات"));
  row(tr("التاريخ"), tr("المورد"), tr("رقم الفاتورة"), "TRN", tr("المبلغ قبل الضريبة"), tr("الضريبة"), tr("الإجمالي"), tr("ملاحظة"));
  d.pur.forEach((r) => row(r.date, r.supplier, r.invNo, r.trn, r.net, r.vat, r.gross, d.miss.includes(r) ? tr("لم تُسجَّل الضريبة") : ""));
  row(tr("الإجمالي"), "", "", "", d.pNet, d.pVat, d.pGross);
  row("");
  row(tr("مشتريات لا تُحسب ضريبتها"));
  row(tr("التاريخ"), tr("المورد"), tr("المشتري في الفاتورة"), tr("السبب"), tr("المبلغ"));
  d.notCo.forEach((r) => row(r.date, r.supplier, r.buyer, tr("ليست باسم الشركة"), r.gross));
  d.unchk.forEach((r) => row(r.date, r.supplier, r.buyer, tr("لم يُتحقق من اسم المشتري"), r.gross));
  row("");
  row(tr("لا تدخل في الضريبة"));
  row(tr("التاريخ"), tr("المورد"), tr("السبب"), tr("المبلغ"));
  d.out.forEach((r) => row(r.date, r.supplier, tr(VAT_WHY[r.why]), r.gross));
  row(tr("الإجمالي"), "", "", d.oGross);
  if (!downloads) throw new Error(tr("الحفظ غير متاح في هذا العرض"));
  const blob = new Blob(["﻿" + L.join("\r\n")], { type: "text/csv;charset=utf-8" });
  await downloads.save({ filename: `${tr("تقرير الضريبة")} ${P.key}.csv`.replace(/[\\/:*?"<>|]/g, "-"), data: blob });
  S.lastPdf = "vat";
}
// read again only who the invoice is made out to, its VAT and the supplier TRN (amount, date and supplier are left as they are)
async function vatReadOne(x) {
  if (!x || !x.fileId || !canRead || !sample || !window.__mediaBlob) return null;
  const blob = await window.__mediaBlob(x.fileId);
  const img = await compress(new File([blob], "inv.jpg", { type: blob.type || "image/jpeg" }), 1400);
  const d = await sample.json(
    `هذه صورة فاتورة مشتريات (ألمنيوم/زجاج/سيليكون/مواد/وقود). استخرج منها: اسم المورد (البائع الذي أصدر الفاتورة، وليس المشتري)، والمبلغ الإجمالي النهائي شامل الضريبة كرقم فقط، ومبلغ ضريبة القيمة المضافة VAT المكتوب في الفاتورة كرقم فقط (0 إن لم تُذكر ضريبة)، والرقم الضريبي للمورد TRN إن وُجد، واسم المشتري المكتوب في الفاتورة (العميل: Bill To / Customer / Sold To / اسم العميل) كما هو مكتوب، والرقم الضريبي للمشتري إن وُجد، وهل عنوان المستند «فاتورة ضريبية / Tax Invoice»، وتاريخ الفاتورة بصيغة YYYY-MM-DD. أجب بـ JSON فقط بهذا الشكل: {"vat":0,"trn":"","buyer":"","buyerTrn":"","taxInvoice":false,"supplier":"","amount":0,"date":"","desc":"","invoiceNo":"","plate":"","payment":""}. اترك أي حقل فارغاً إذا لم يكن واضحاً.`,
    { images: [img], cache: false },
  );
  const y = S.cu[x.id];
  if (!y || !d || typeof d !== "object") return null;
  if (!("buyer" in d)) throw new Error(tr("دالة القراءة على الخادم قديمة: انشر read-doc من جديد"));
  if (d.vat !== undefined && d.vat !== null && d.vat !== "" && !vatKnown(y) && n(d.vat) >= 0 && n(d.vat) < n(y.amount || Infinity))
    y.vat = Math.round(n(d.vat) * 100) / 100;
  if (d.trn && !y.supTrn) {
    const tn = String(d.trn).replace(/\D/g, "");
    if (tn.length >= 15) y.supTrn = tn.slice(0, 15);
  }
  vatBuyerFrom(y, d);
  cuPut(y, true);
  return d;
}
app.addEventListener("change", (e) => {
  const t = e.target;
  if (t.dataset && t.dataset.vatq) {
    S.vatQ = t.value;
    S.vatOpen = true;
    render();
  }
});
app.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-act]");
  if (!b) return;
  const a = b.dataset.act;
  if (!/^vat/.test(a)) return;
  const P = vatQuarters(6).find((q) => q.key === b.dataset.q);
  if (a === "vatopen") {
    S.vatOpen = !S.vatOpen;
    return;
  }
  if (!P || !isAdmin()) return;
  if (a === "vatmiss") {
    const ids = new Set(vatData(P).miss.map((r) => r.id));
    S.cuF = "all";
    S.vatShow = ids;
    render();
    const el = document.querySelector(".cuent");
    el && el.scrollIntoView({ block: "start", behavior: "smooth" });
    return;
  }
  if (a === "vatunchk") {
    const ids = new Set(vatData(P).unchk.map((r) => r.id));
    S.cuF = "all";
    S.vatShow = ids;
    render();
    const el = document.querySelector(".cuent");
    el && el.scrollIntoView({ block: "start", behavior: "smooth" });
    return;
  }
  if (a === "vatread") {
    if (S.vatReading || !cuEditor()) return;
    const rows = vatData(P).unchk.filter((r) => {
      const x = S.cu[r.id];
      return x && x.fileId && x.fileType === "image";
    });
    if (!rows.length) {
      toast(tr("لا توجد صور لهذه الفواتير، حدّدها يدوياً"));
      return;
    }
    let ok = 0,
      fail = 0,
      i = 0;
    S.vatReading = `0/${rows.length}`;
    render();
    for (const r of rows) {
      i++;
      S.vatReading = `${i}/${rows.length}`;
      const btn = document.querySelector('[data-act="vatread"]');
      if (btn) btn.innerHTML = `${tr("جارٍ القراءة")} <span class="num">${S.vatReading}</span>`;
      try {
        const d = await vatReadOne(S.cu[r.id]);
        if (d) ok++;
        else fail++;
      } catch (err) {
        fail++;
        console.warn("vat read", err);
      }
    }
    S.vatReading = null;
    toast(`✓ ${tr("قُرئت")} ${ok}${fail ? ` · ${tr("تعذرت")} ${fail}` : ""}`);
    render();
    return;
  }
  if (a === "vat5") {
    if (!armTwice("vat5")) return;
    const miss = vatData(P).miss;
    miss.forEach((r) => {
      const x = S.cu[r.id];
      if (x) {
        x.vat = vat5(x.amount);
        cuPut(x, true);
      }
    });
    toast("✓ " + tr("حُسبت ضريبة 5% لـ ") + miss.length + tr(" فاتورة"));
    render();
    return;
  }
  if (a === "vatlock" || a === "vatreopen") {
    if (!cuEditor() || !window.__vatLocks) return;
    const why = String((document.getElementById("vat-why") || {}).value || "").trim();
    if (a === "vatreopen" && why.length < 3) {
      toast(tr("اكتب سبب إعادة الفتح"));
      return;
    }
    if (!armTwice((a === "vatlock" ? "vatlock" : "vatopen") + P.key, 6000)) return;
    try {
      if (a === "vatlock") await window.__vatLocks.lock(P.key, P.from, P.to);
      else await window.__vatLocks.reopen(P.key, why);
      S.vatWhy = "";
      toast(a === "vatlock" ? tr("🔒 أُقفل الربع") : tr("↩️ أُعيد فتح الربع، وسُجّل السبب"));
    } catch (err) {
      toast(tr("تعذر: ") + ((err && err.message) || ""));
    }
    await vatLocksLoad();
    render();
    return;
  }
  if (a === "vatpdf" || a === "vatxls") {
    if (S.busy) return;
    S.busy = true;
    b.classList.add("busy");
    try {
      if (a === "vatpdf") await makeVatPdf(P);
      else await makeVatXls(P);
    } catch (err) {
      toast((err && err.message) || tr("تعذر الحفظ"));
    }
    S.busy = false;
    render();
  }
});
