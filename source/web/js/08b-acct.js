/* ---------- the accountant's rules (Dec 2026) ----------
   1 dates: none in the future; older than 30 days asked to confirm. 2 a tax invoice of the threshold (500) or more is
   «tax-incomplete» without its number, VAT, the supplier's TRN or the buyer, or when net + VAT ≠ total: kept, but its VAT
   is not counted. 3 the document's type: a statement or a refused transaction is no expense. 4 a record without its
   document needs a reason or a signed payment voucher. 5 where deposited money and the GM's direct payments came from.
   6 a VAT quarter, once locked, takes no change dated inside it. Old records are never changed: they are listed to fix by
   hand. The same rules run on the server (accountant-setup.sql, ledger-setup.sql). */
const RULES_FROM = 1798387200000; // 27 Dec 2026 20:00 Dubai: the no-document and money-source rules apply to records made after this
const NOCOST = ["stmt", "rej"];
const DOCT = [
  ["", "— النوع —"],
  ["tax", "فاتورة ضريبية"],
  ["rcpt", "إيصال"],
  ["vch", "سند صرف"],
  ["stmt", "كشف حساب (لا يُحسب مصروفاً)"],
  ["rej", "عملية مرفوضة (لا تُحسب)"],
];
const SRC = [
  ["owner", "مال المالك"],
  ["company", "مال الشركة"],
  ["client", "تحصيل من عميل"],
  ["loan", "قرض"],
];
const isCost = (x) => isExp(x) && !NOCOST.includes(x.docType);
const dayFuture = (d) => isDay(d) && d > today();
const dayOld = (d) => isDay(d) && daysSince(d) > 30;
const ACCT_D0 = "2026-11-02"; // the accountant asked for the records dated before this
const vatMin = () => (String(S.settings.vatMin ?? "").trim() === "" ? 500 : n(S.settings.vatMin));
const netGiven = (x) => x.net !== undefined && x.net !== null && String(x.net).trim() !== "";
const netOff = (x) => netGiven(x) && Math.abs(Math.round((n(x.net) + n(x.vat) - n(x.amount)) * 100)) > 5;
// what a tax invoice of the threshold or more still lacks (nothing for one out of VAT: fuel, salaries, fees)
function taxGaps(x) {
  if (!isCost(x) || x.reading || vatOut(x) || n(x.amount) < vatMin()) return [];
  const g = [];
  if (!String(x.invNo || "").trim()) g.push("رقم الفاتورة");
  if (!vatKnown(x)) g.push("الضريبة");
  if (digits(x.supTrn).length !== 15) g.push("TRN المورد");
  // «invoice in the company's name: yes» (chosen after looking at the invoice) stands for the buyer's name (Jan 2027)
  if (x.vatCo !== "yes" && !String(x.buyer || "").trim() && !digits(x.buyerTrn)) g.push("اسم المشتري");
  if (netOff(x)) g.push("الصافي + الضريبة ≠ الإجمالي");
  return g;
}
const needsSrc = (x) => x.kind === "dep" || (isExp(x) && x.pay === "gm") || (x.kind === "spay" && x.method === "transfer");
const srcOk = (x) => SRC.some((s) => s[0] === x.src);
const vchOk = (x) => !!(x.vch && String(x.vch.name || "").trim() && x.vch.sig);
const noFileOk = (x) => !!x.fileId || x.cat === "salary" || !!String(x.noFileWhy || "").trim() || vchOk(x);
const newRules = (x) => n(x.createdAt) >= RULES_FROM;
/* ---- VAT quarter locks (from the server; only Hesham and GM lock and reopen) ---- */
S.vatLocks = [];
const lockOf = (d) => (isDay(d) && (S.vatLocks || []).find((q) => d >= q.from && d <= q.to)) || null;
async function vatLocksLoad() {
  try {
    if (!window.__vatLocks) return;
    const L = await window.__vatLocks.list();
    // redrawn only when the list changed, so a form being typed in is not wiped
    if (Array.isArray(L) && JSON.stringify(L) !== JSON.stringify(S.vatLocks || [])) {
      S.vatLocks = L;
      render();
    }
  } catch (e) {}
}
setTimeout(vatLocksLoad, 1500);
const rowLocked = (x) => x.kind !== "close" && !!lockOf(dateOf(x));
// what stops «✓ save», in order; null when it may be saved. A dated-in-a-locked-quarter invoice moves to the open period.
function acctCheck(x) {
  const d = x.date;
  if (dayFuture(d)) return tr("التاريخ في المستقبل. اكتب تاريخ الفاتورة الفعلي.");
  if (lockOf(d)) {
    if (!isExp(x)) return tr("هذا التاريخ داخل ربع ضريبي مقفل. اختر تاريخاً في الفترة المفتوحة.");
    x.origDate = d;
    x.date = today();
    x.lateRev = true;
    toast(tr("الربع الضريبي مقفل: سُجّلت الفاتورة في الفترة المفتوحة، وحُفظ تاريخها الأصلي، وعليها علامة «للمراجعة»."));
  }
  if (newRules(x) && isExp(x) && n(x.amount) > 0 && !noFileOk(x))
    return tr("لا توجد صورة للفاتورة: اكتب السبب، أو أنشئ سند صرف باسم المستلم وتوقيعه.");
  if (newRules(x) && needsSrc(x) && n(x.amount) > 0 && !srcOk(x))
    return tr("اختر مصدر المال: مال المالك، أو مال الشركة، أو تحصيل من عميل، أو قرض.");
  return null;
}
// the review lists for the accountant: each item opens its record; nothing is changed by itself
function acctLists() {
  const all = Object.values(S.cu).filter((x) => x.kind !== "close" && !x.reading);
  const by = (f) => all.filter(f).sort((a, b) => dateOf(a).localeCompare(dateOf(b)));
  return [
    ["d0", tr("مؤرخة قبل 2 نوفمبر 2026"), by((x) => isDay(x.date) && x.date < ACCT_D0)],
    ["gap", `${tr("ناقصة ضريبياً")} (${money(vatMin())} ${tr("فأكثر")})`, by((x) => taxGaps(x).length > 0)],
    ["nofile", tr("بلا صورة"), by((x) => isExp(x) && !x.fileId && x.cat !== "salary" && n(x.amount) > 0)],
    ["src", tr("إيداعات ودفع مباشر بلا مصدر"), by((x) => needsSrc(x) && !srcOk(x))],
    ["late", tr("فواتير متأخرة للمراجعة"), by((x) => x.lateRev && !x.lateOk)],
  ];
}
function acctPanel() {
  if (!isAdmin()) return "";
  const L = acctLists(),
    cur = S.acctL || "d0";
  const sel = L.find((l) => l[0] === cur) || L[0];
  const why = (x) =>
    sel[0] === "gap"
      ? taxGaps(x)
          .map((g) => tr(g))
          .join("، ")
      : sel[0] === "nofile"
        ? x.noFileWhy
          ? tr("السبب") + ": " + x.noFileWhy
          : vchOk(x)
            ? tr("سند صرف") + ": " + x.vch.name
            : tr("بلا سبب ولا سند")
        : sel[0] === "late"
          ? tr("تاريخها الأصلي") + " " + (x.origDate || "")
          : sel[0] === "src"
            ? x.kind === "dep"
              ? tr("إيداع")
              : tr("دفع مباشر من المدير العام")
            : "";
  const tot = sel[2].reduce((a, x) => a + n(x.amount), 0);
  return `<div class="panel acctbox"><h2>${tr("مراجعة المحاسب")}</h2>
   <div class="tabs" role="tablist">${L.map(([k, l, a]) => `<button role="tab" aria-selected="${k === sel[0]}" data-act="cuacl" data-k="${k}">${l} <span class="num">${a.length}</span></button>`).join("")}</div>
   <p class="small" style="margin:6px 0">${tr("العدد")} <b class="num">${sel[2].length}</b> · ${tr("الإجمالي")} <b class="num">${money(tot)}</b> ${tr("درهم")}</p>
   <div class="list">${
     sel[2]
       .map(
         (x) =>
           `<button class="entry docrow" data-act="cuacopen" data-id="${esc(x.id)}"><span class="docno num">${esc(dateOf(x))}</span><span class="docp"><b><bdi>${esc(x.kind === "dep" ? tr("توريد من المدير العام") : x.kind === "xfer" ? tr("تحويل إلى ") + (x.to || "") : x.kind === "spay" ? tr("سداد للمورد: ") + (x.supplier || "") : cuName(x))}</bdi></b><span class="small muted">${esc(why(x))}</span></span><span class="docamt"><b class="num">${money(x.amount)}</b></span></button>`,
       )
       .join("") || `<div class="empty">${tr("لا شيء هنا.")}</div>`
   }</div>
   <div class="grid2" style="margin-top:8px"><label>${tr("حد الفاتورة الضريبية الكاملة (درهم)")}<input type="number" inputmode="numeric" min="0" data-set="vatMin" value="${esc(vatMin())}"></label></div>
   <h3>📊 ${tr("Excel للمحاسب")}</h3>
   <div class="grid2"><label>${tr("من")}<input type="date" id="ax-from" value="${esc(S.axFrom || today().slice(0, 8) + "01")}"></label><label>${tr("إلى")}<input type="date" id="ax-to" value="${esc(S.axTo || today())}"></label></div>
   <button class="${S.busy === "ax" ? "busy" : ""}" data-act="cuacxls">${tr("تنزيل Excel: المشتريات والمبيعات والإيداعات وسداد الموردين")}</button></div>`;
}
/* ---- the accountant's Excel: four sheets, fixed columns, the record number, a total that matches the app ---- */
function acctRows(from, to) {
  const inR = (d) => d >= from && d <= to;
  const cu = Object.values(S.cu).filter((x) => x.kind !== "close" && !x.reading && inR(dateOf(x)));
  const pur = cu
    .filter(isCost)
    .sort((a, b) => dateOf(a).localeCompare(dateOf(b)))
    .map((x) => {
      const gaps = taxGaps(x),
        vat = vatOut(x) || gaps.length || x.vatCo !== "yes" ? 0 : n(x.vat);
      return [
        x.id,
        dateOf(x),
        x.origDate || "",
        cuName(x),
        digits(x.supTrn),
        x.invNo || "",
        tr((DOCT.find((t) => t[0] === (x.docType || "")) || DOCT[0])[1]).replace(/^— .* —$/, ""),
        cuTargetName(x).replace(/^\S+\s/, ""),
        payLbl(x),
        r2(n(x.amount) - vat),
        vat,
        n(x.amount),
        gaps.map((g) => tr(g)).join("، "),
      ];
    });
  const P = { from, to };
  const sal = vatData(P).sales.map((s) => [s.no, s.date, s.to, s.site, s.net, s.vat, s.gross]);
  const dep = cu
    .filter((x) => x.kind === "dep")
    .sort((a, b) => dateOf(a).localeCompare(dateOf(b)))
    .map((x) => [x.id, dateOf(x), tr((SRC.find((s) => s[0] === x.src) || ["", "—"])[1]), x.desc || "", n(x.amount)]);
  const spay = Object.values(cuSuppliers())
    .flatMap((s) => s.pay.map((p) => ({ s, p })))
    .filter(({ p }) => inR(dateOf(p)))
    .sort((a, b) => dateOf(a.p).localeCompare(dateOf(b.p)))
    .map(({ s, p }) => [
      p.virt || p.id,
      dateOf(p),
      s.name,
      p.virt ? tr("مع الفاتورة نقداً من العهدة") : tr(PAYM[p.method] || ""),
      tr((SRC.find((v) => v[0] === p.src) || ["", ""])[1]),
      p.desc || "",
      n(p.amount),
    ]);
  return { pur, sal, dep, spay };
}
function acctXlsxParts(from, to) {
  const R = acctRows(from, to);
  const sheets = [
    [
      tr("المشتريات"),
      [
        tr("رقم السجل"),
        tr("التاريخ"),
        tr("التاريخ الأصلي"),
        tr("المورد"),
        "TRN",
        tr("رقم الفاتورة"),
        tr("النوع"),
        tr("على حساب"),
        tr("الدفع"),
        tr("قبل الضريبة"),
        tr("الضريبة"),
        tr("الإجمالي"),
        tr("ناقصة ضريبياً"),
      ],
      R.pur,
      [9, 10, 11],
    ],
    [
      tr("المبيعات"),
      [tr("رقم المستند"), tr("التاريخ"), tr("العميل"), tr("الموقع"), tr("قبل الضريبة"), tr("الضريبة"), tr("الإجمالي")],
      R.sal,
      [4, 5, 6],
    ],
    [tr("الإيداعات"), [tr("رقم السجل"), tr("التاريخ"), tr("المصدر"), tr("البيان"), tr("المبلغ")], R.dep, [4]],
    [
      tr("سداد الموردين"),
      [tr("رقم السجل"), tr("التاريخ"), tr("المورد"), tr("طريقة السداد"), tr("المصدر"), tr("البيان"), tr("المبلغ")],
      R.spay,
      [6],
    ],
  ];
  const col = (i) => String.fromCharCode(65 + i);
  const files = [];
  sheets.forEach(([, head, rows, nums], si) => {
    const out = [];
    const cell = (r, c, v, st) =>
      typeof v === "number"
        ? `<c r="${col(c)}${r}" s="${st || 4}"><v>${v}</v></c>`
        : `<c r="${col(c)}${r}" s="${st || 3}" t="inlineStr"><is><t>${xEsc(v ?? "")}</t></is></c>`;
    out.push(`<row r="1">${head.map((h, c) => cell(1, c, String(h), 2)).join("")}</row>`);
    rows.forEach((row, i) =>
      out.push(`<row r="${i + 2}">${row.map((v, c) => cell(i + 2, c, nums.includes(c) ? r2(v) : String(v ?? ""))).join("")}</row>`),
    );
    const t = rows.length + 2;
    out.push(
      `<row r="${t}">${head
        .map((h, c) =>
          c === 0
            ? cell(t, 0, tr("الإجمالي"), 6)
            : nums.includes(c)
              ? `<c r="${col(c)}${t}" s="6"><f>SUM(${col(c)}2:${col(c)}${t - 1})</f><v>${r2(rows.reduce((a, r) => a + n(r[c]), 0))}</v></c>`
              : cell(t, c, "", 6),
        )
        .join("")}</row>`,
    );
    files.push([
      `xl/worksheets/sheet${si + 1}.xml`,
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView rightToLeft="1" workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${head.map((h, i) => `<col min="${i + 1}" max="${i + 1}" width="${i === 0 ? 16 : 14}" customWidth="1"/>`).join("")}</cols><sheetData>${out.join("")}</sheetData></worksheet>`,
    ]);
  });
  const ov = sheets
    .map(
      (s, i) =>
        `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
    )
    .join("");
  return [
    [
      "[Content_Types].xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${ov}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
    ],
    [
      "_rels/.rels",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    ],
    [
      "xl/workbook.xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView/></bookViews><sheets>${sheets.map((s, i) => `<sheet name="${xEsc(s[0])}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets><calcPr fullCalcOnLoad="1"/></workbook>`,
    ],
    [
      "xl/_rels/workbook.xml.rels",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((s, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    ],
    ["xl/styles.xml", XSTY],
    ...files,
  ];
}
/* ---- payment voucher (سند صرف): the recipient's name and finger signature, as a PDF ---- */
async function makeVchPdf(x) {
  const B = [
    `<div class="rb"><div class="kv" style="grid-template-columns:repeat(2,1fr)"><div>${tr("رقم السجل")}<b class="num">${esc(x.id)}</b></div><div>${tr("التاريخ")}<b class="num">${esc(dateOf(x))}</b></div><div>${tr("المبلغ")}<b class="num">${money(x.amount)} ${tr("درهم")}</b></div><div>${tr("على حساب")}<b>${esc(cuTargetName(x))}</b></div></div>
    <p style="margin:12px 0 4px">${tr("البيان")}: ${esc(x.desc || cuName(x))}</p><p style="margin:4px 0">${tr("صُرف إلى")}: <b>${esc((x.vch && x.vch.name) || "")}</b></p>
    <p style="margin:4px 0">${tr("صرفه")}: ${esc(x.by || "")}</p><div style="margin-top:10px">${tr("توقيع المستلم")}:<br>${x.vch && x.vch.sig ? `<img src="${x.vch.sig}" style="height:90px;border-bottom:1px solid #999">` : ""}</div></div>`,
  ];
  await cuPdf(tr("سند صرف"), B, `${tr("سند صرف")} ${dateOf(x)} ${(x.vch && x.vch.name) || ""}.pdf`, "cust");
}
// the finger signature pad: strokes drawn on the canvas, kept as a small image once the finger lifts
let sigDraw = null;
app.addEventListener("pointerdown", (e) => {
  const cv = e.target.closest && e.target.closest("canvas.sigpad");
  if (!cv) return;
  e.preventDefault();
  const r = cv.getBoundingClientRect(),
    g = cv.getContext("2d");
  g.lineWidth = 2.4;
  g.lineCap = "round";
  g.strokeStyle = "#111";
  g.beginPath();
  g.moveTo(((e.clientX - r.left) * cv.width) / r.width, ((e.clientY - r.top) * cv.height) / r.height);
  sigDraw = { cv, g, r };
  try {
    cv.setPointerCapture(e.pointerId);
  } catch (x) {}
});
app.addEventListener("pointermove", (e) => {
  if (!sigDraw) return;
  const { cv, g, r } = sigDraw;
  g.lineTo(((e.clientX - r.left) * cv.width) / r.width, ((e.clientY - r.top) * cv.height) / r.height);
  g.stroke();
});
const sigEnd = () => {
  if (!sigDraw) return;
  const { cv } = sigDraw;
  sigDraw = null;
  const x = S.cu[cv.dataset.id];
  if (!x) return;
  if (!cuOrig[x.id]) cuOrig[x.id] = JSON.parse(JSON.stringify(x));
  x.vch = { ...(x.vch || {}), sig: cv.toDataURL("image/png") };
  const card = cv.closest(".cuent");
  card && card.querySelectorAll(".cunsaved,.cucx").forEach((el) => (el.hidden = false));
};
app.addEventListener("pointerup", sigEnd);
app.addEventListener("pointercancel", sigEnd);
const acctBadge = () => {
  try {
    const k = acctLists().reduce((a, l) => a + l[2].length, 0);
    return k ? `<span class="secb warn"><span class="num">${k}</span> ${tr("للمراجعة")}</span>` : "";
  } catch (e) {
    return "";
  }
};
