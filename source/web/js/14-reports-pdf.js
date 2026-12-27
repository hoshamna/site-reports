// a block taller than a page is cut between table rows into several blocks (title and column headings repeated),
// so a long table runs over several pages at full size instead of being shrunk onto one unreadable page
function splitTallBlocks(rep, pageMm, Wmm) {
  const maxPx = (pageMm * rep.offsetWidth) / Wmm;
  [...rep.children].forEach((el) => {
    if (el.offsetHeight <= maxPx) return;
    const t = el.querySelector(":scope > table");
    if (!t) return;
    const rows = [...t.rows];
    if (rows.length < 3) return;
    const head = rows[0],
      kids = [...el.children],
      ti = kids.indexOf(t);
    const fixed = el.offsetHeight - t.offsetHeight + head.offsetHeight;
    const chunks = [];
    let cur = [],
      h = fixed;
    rows.slice(1).forEach((r) => {
      const rh = r.offsetHeight;
      if (cur.length && h + rh > maxPx) {
        chunks.push(cur);
        cur = [];
        h = fixed;
      }
      cur.push(r);
      h += rh;
    });
    if (cur.length) chunks.push(cur);
    if (chunks.length < 2) return;
    const frag = document.createDocumentFragment();
    chunks.forEach((rs, i) => {
      const b = el.cloneNode(false),
        last = i === chunks.length - 1;
      kids.forEach((c, ci) => {
        if (c === t) {
          const nt = t.cloneNode(false),
            tb = document.createElement("tbody");
          tb.appendChild(head.cloneNode(true));
          rs.forEach((r) => tb.appendChild(r.cloneNode(true)));
          nt.appendChild(tb);
          b.appendChild(nt);
        } else if (c.tagName === "H2" && ci < ti) {
          const cc = c.cloneNode(true);
          if (i > 0) cc.textContent += " " + tr("(تابع)");
          b.appendChild(cc);
        } else if ((ci < ti && i === 0) || (ci > ti && last)) b.appendChild(c.cloneNode(true));
      });
      frag.appendChild(b);
    });
    el.replaceWith(frag);
  });
}
/* ---------- PDF ---------- */
function numWords(n) {
  n = Math.floor(n);
  if (n === 0) return "Zero";
  const a = [
      "",
      "One",
      "Two",
      "Three",
      "Four",
      "Five",
      "Six",
      "Seven",
      "Eight",
      "Nine",
      "Ten",
      "Eleven",
      "Twelve",
      "Thirteen",
      "Fourteen",
      "Fifteen",
      "Sixteen",
      "Seventeen",
      "Eighteen",
      "Nineteen",
    ],
    t = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
  const h = (x) => {
    let r = "";
    if (x >= 100) {
      r += a[Math.floor(x / 100)] + " Hundred";
      x %= 100;
      if (x) r += " ";
    }
    if (x >= 20) {
      r += t[Math.floor(x / 10)];
      if (x % 10) r += "-" + a[x % 10];
    } else if (x) r += a[x];
    return r;
  };
  const parts = [
    [1e9, "Billion"],
    [1e6, "Million"],
    [1e3, "Thousand"],
    [1, ""],
  ];
  let out = [];
  for (const [v, l] of parts) {
    const q = Math.floor(n / v);
    if (q) {
      out.push(h(q) + (l ? " " + l : ""));
      n %= v;
    }
  }
  return out.join(" ");
}
function amountWords(x) {
  const tot = Math.round(x * 100);
  const d = Math.floor(tot / 100),
    f = tot % 100;
  return `${numWords(d)} Dirham${d === 1 ? "" : "s"}${f ? ` and ${numWords(f)} Fils` : ""} Only.`;
}
const m2 = (x) => n(x).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
function vatSplit(gross, rate) {
  const g = Math.round(n(gross) * 100) / 100;
  const net = Math.round((g / (1 + rate / 100)) * 100) / 100;
  return { net, vat: Math.round((g - net) * 100) / 100, gross: g };
}
const ORD = ["First", "Second", "Third", "Fourth", "Fifth", "Sixth", "Seventh", "Eighth", "Ninth", "Tenth", "Eleventh", "Twelfth"];
function nextInvNo() {
  const y = new Date().getFullYear();
  const seq = (n(S.settings.invSeq) || 0) + 1;
  return { no: `${S.settings.invPrefix || "INV"}/${y}/${String(seq).padStart(3, "0")}`, seq };
}
function invSheetHtml(s) {
  const p = (s.payments || []).find((x) => x.id === S.inv.pid);
  if (!p) {
    S.inv = null;
    return "";
  }
  const d = S.inv.d;
  const sp = vatSplit(d.gross, n(d.rate));
  const issued = !!p.invoice;
  return `<div class="sheet" role="dialog" aria-label="فاتورة ضريبية"><div class="row" style="justify-content:space-between"><h3>🧾 فاتورة ضريبية ${issued ? `<bdi class="u" dir="ltr">${esc(p.invoice.no)}</bdi>` : ""}</h3><button class="ghost" data-act="invclose" aria-label="إغلاق">✕</button></div>
   <div class="grid2">
    <label>الفاتورة باسم<select id="iv-tt" data-iv="toType"><option value="Contractor" ${d.toType === "Contractor" ? "selected" : ""}>المقاول / العميل</option><option value="Owner" ${d.toType === "Owner" ? "selected" : ""}>مالك المبنى</option><option value="Company" ${d.toType === "Company" ? "selected" : ""}>شركة</option></select></label>
    <label>الاسم (بالإنجليزية)<input id="iv-to" data-iv="to" dir="ltr" value="${esc(d.to)}" placeholder="Khalid Almazmi"></label>
    <label>الرقم الضريبي للعميل (اختياري)<input id="iv-ttrn" data-iv="toTrn" dir="ltr" value="${esc(d.toTrn || "")}"></label>
    <label>المشروع (Project)<input id="iv-pr" data-iv="project" dir="ltr" value="${esc(d.project)}"></label>
    <label>البيان (Description)<input id="iv-ds" data-iv="desc" dir="ltr" value="${esc(d.desc)}"></label>
    <label>تاريخ الفاتورة<input id="iv-dt" data-iv="date" type="date" value="${esc(d.date)}"></label>
    <label>المبلغ شامل الضريبة (درهم)<input id="iv-g" data-iv="gross" type="number" inputmode="decimal" value="${esc(d.gross)}"></label>
    <label>نسبة الضريبة %<input id="iv-r" data-iv="rate" type="number" inputmode="decimal" value="${esc(d.rate)}"></label>
    <label>رقم الفاتورة<input id="iv-no" data-iv="no" dir="ltr" value="${esc(d.no)}" ${issued ? "" : ""}></label>
    <label style="flex-direction:row;align-items:center;gap:8px;align-self:end"><input type="checkbox" id="iv-paid" data-iv="paid" style="width:auto" ${d.paid ? "checked" : ""}> ختم «PAID» مدفوعة</label></div>
   <div class="ivsum"><div><span class="small muted">المبلغ قبل الضريبة</span><b class="num">${m2(sp.net)}</b></div><div><span class="small muted">الضريبة <span class="num">${n(d.rate)}%</span></span><b class="num">${m2(sp.vat)}</b></div><div class="hl"><span class="small">الإجمالي</span><b class="num">${m2(sp.gross)}</b></div></div>
   <div class="small" dir="ltr" style="text-align:left;font-style:italic">${esc(amountWords(sp.gross))}</div>
   <div class="row"><button class="primary big ${S.busy === "inv" ? "busy" : ""}" data-act="invgo">${S.busy === "inv" ? "جارٍ التجهيز…" : issued ? "⬇️ تنزيل الفاتورة PDF" : "✓ إصدار الفاتورة وتنزيل PDF"}</button></div>
   ${S.lastInv === p.id ? `<div class="notice small"><b>${window.__ios ? "✓ الفاتورة جاهزة." : "✓ تم حفظ ملف الفاتورة في التنزيلات."}</b> أرسلها للعميل بزر «مشاركة»، أو من الواتساب: 📎 ثم «مستند».</div>${window.__lastFile ? `<div class="row">${navigator.canShare ? `<button class="primary big" data-act="sharefile">📤 مشاركة (واتساب…)</button>` : ""}<button class="big" data-act="dlagain">${window.__ios ? "📥 حفظ في الملفات / فتح" : "⬇️ تحميل مرة أخرى"}</button></div>` : ""}` : ""}</div>`;
}
function openInv(s, p) {
  const idx = (s.payments || []).indexOf(p);
  const inv = p.invoice;
  const toType = inv ? inv.toType : s.owner && !s.client ? "Owner" : "Contractor";
  S.inv = {
    pid: p.id,
    d: inv
      ? { ...inv }
      : {
          toType,
          to: toType === "Owner" ? s.owner || "" : s.client || "",
          toTrn: "",
          project: s.location || s.name || "",
          desc: `${ORD[idx] || "No. " + (idx + 1)} Payment`,
          date: p.date || today(),
          gross: n(p.amount),
          rate: 5,
          no: nextInvNo().no,
          paid: true,
        },
  };
}
async function makeInvoicePdf(s, p, d) {
  if (!window.html2canvas || !window.jspdf) throw new Error(tr("مكتبة التقرير لم تُحمّل"));
  const co = S.settings;
  const sp = vatSplit(d.gross, n(d.rate));
  const logo = co.logoId ? await toDataUrl(co.logoId) : null;
  const stamp = co.stampId ? await toDataUrl(co.stampId) : null,
    sig = co.sigId ? await toDataUrl(co.sigId) : null;
  const dmy = (x) => {
    const [y, m, dd] = String(x || "").split("-");
    return dd ? `${dd}/${m}/${y}` : x;
  };
  const legal = co.legalName || co.companyEn || "";
  const host = document.getElementById("report");
  host.dir = "ltr";
  host.innerHTML = `<div class="tix">
   ${logo ? `<img class="tlogo" src="${logo}">` : `<div class="tco">${esc(legal)}</div>`}
   <div class="ttitle">TAX INVOICE</div>
   <div class="thead"><div><b>${esc(legal)}</b>${co.poBox ? `<br>P.O Box No. ${esc(co.poBox)}` : ""}${co.address ? `<br>${esc(co.address)}` : ""}${co.trn ? `<div class="ttrn"><b>TRN: ${esc(co.trn)}</b></div>` : ""}</div><div><b>Date: ${esc(dmy(d.date))}</b></div></div>
   <div class="tto">To,<br><b>${esc(d.toType)} : ${esc(d.to || "")}</b>${d.toTrn ? `<br>TRN: ${esc(d.toTrn)}` : ""}</div>
   <table class="tmeta"><tr><td>Invoice Number</td><td>: <b>${esc(d.no)}</b></td></tr><tr><td>Invoice Date</td><td>: <b>${esc(dmy(d.date))}</b></td></tr><tr><td>Project</td><td>: ${esc(d.project || "")}</td></tr><tr><td>RF. Quotation No</td><td>: ${esc(s.quoteNo || "")}</td></tr></table>
   <table class="titems"><tr><th style="width:70px">No.</th><th>Description</th><th style="width:225px;text-align:left">Total Amount in AED</th></tr>
    <tr><td class="c">1</td><td>${esc(d.desc)}</td><td class="r"><b>${m2(sp.net)}</b></td></tr>
    <tr><td colspan="2" class="r">VAT ${n(d.rate)}%</td><td class="r"><b>${m2(sp.vat)}</b></td></tr>
    <tr><td colspan="2" class="r"><b>Total Amount + VAT</b></td><td class="r"><b>${m2(sp.gross)}</b></td></tr>
    <tr><td colspan="3" class="c"><b>${esc(amountWords(sp.gross))}</b></td></tr></table>
   <div class="tsign"><div><b>For</b><br><br><b>${esc(legal)}</b><div class="tsig">${sig ? `<img src="${sig}">` : ""}</div>AUTHORISED SIGNATORY</div>
    <div class="tmid">${stamp ? `<img class="tstamp" src="${stamp}">` : ""}${d.paid ? `<div class="tpaid">PAID<small>${esc(dmy(d.date))}</small></div>` : ""}</div>
    <div class="trecv">RECEIVED BY</div></div>
   <div class="tfoot">${[co.poBox ? `P.O Box ${esc(co.poBox)}` : "", esc(co.address || ""), co.phone ? `☎ ${esc(co.phone)}` : "", co.email ? `✉ ${esc(co.email)}` : "", co.web ? `🌐 ${esc(co.web)}` : ""].filter(Boolean).join(" &nbsp; ")}</div></div>`;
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
    await document.fonts.load('400 14px "Noto Serif"');
    await document.fonts.load('700 14px "Noto Serif"');
    await document.fonts.ready;
  } catch (e) {}
  const cv = await html2canvas(host.firstElementChild, { scale: 2, backgroundColor: "#ffffff", logging: false });
  const { jsPDF } = window.jspdf;
  const pdf = new jsPDF({ unit: "mm", format: "a4" });
  pdf.addImage(cv.toDataURL("image/jpeg", 0.92), "JPEG", 0, 0, 210, Math.min(297, (cv.height * 210) / cv.width));
  host.innerHTML = "";
  const fname = `Tax Invoice ${d.no} - ${d.to || s.name}.pdf`.replace(/[\\/:*?"<>|]/g, "-");
  if (!downloads) throw new Error(tr("الحفظ غير متاح في هذا العرض"));
  try {
    await downloads.save({ filename: fname, data: pdf.output("blob") });
    S.lastInv = p.id;
  } catch (err) {
    if (err && err.code === "declined") toast("لم يُحفظ الملف");
    else throw new Error((err && err.message) || "تعذر الحفظ");
  }
}
async function toDataUrl(id) {
  try {
    const r = await mediaFetch(id);
    if (!r.ok) throw 0;
    const b = await r.blob();
    return await new Promise((res) => {
      const fr = new FileReader();
      fr.onload = () => res(fr.result);
      fr.readAsDataURL(b);
    });
  } catch (e) {
    return blobUrl(id);
  }
}
/* green contact band for the foot of every report page, like the tax invoice (no TRN) */
async function footBand(rep) {
  const co = S.settings;
  try {
    const fe = document.createElement("div");
    fe.className = "lhfoot";
    fe.innerHTML = [
      co.poBox ? `P.O Box ${esc(co.poBox)}` : "",
      co.address ? esc(co.address) : "",
      co.phone ? `☎ ${esc(co.phone)}` : "",
      co.email ? `✉ ${esc(co.email)}` : "",
      co.web ? `🌐 ${esc(co.web)}` : "",
    ]
      .filter(Boolean)
      .map((x) => `<span>${x}</span>`)
      .join("");
    if (!fe.innerHTML) return null;
    rep.appendChild(fe);
    translate(fe);
    const fc = await html2canvas(fe, { scale: 2, backgroundColor: "#ffffff", logging: false });
    fe.remove();
    return { d: fc.toDataURL("image/png"), r: fc.height / fc.width };
  } catch (e) {
    return null;
  }
}
// money in the financial and internal reports: always two decimals (63,900.90, 26,460.00), like the company's sheets
const money2 = (v) => n(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const moneyApp = money;
async function makePdf(s, kind) {
  const money = kind === "fin" || kind === "pur" || kind === "ipc" ? money2 : moneyApp;
  const I = kind === "ipc" ? ipcCalc(s) : null;
  const TR = kind === "trn" ? (s.subs || []).find((x) => x.id === S.trnSub) : null;
  if (kind === "trn" && !TR) throw new Error("no submittal");
  const trnNo = TR ? `TR-${(TR.code || "").replace(/[^A-Za-z0-9-]/g, "") || "X"}-R${n(TR.rev)}` : "";
  attachMarks(s);
  syncPlans(s);
  if (!window.html2canvas || !window.jspdf) throw new Error(tr("مكتبة التقرير لم تُحمّل"));
  const c = calc(s),
    co = S.settings;
  const imgs = {};
  const ids = [
    kind === "work" ? s.coverId : null,
    ...(kind !== "work" && kind !== "snag" ? [] : (s.issues || []).flatMap((x) => [x.fileId, kind === "snag" ? x.afterId : null])),
    ...floors(s).flatMap((fl) => [fl.fileId, ...FACES.map(([k]) => fl.faces[k].fileId)]),
    ...s.photos.map((p) => p.fileId),
    ...(kind === "pur" ? s.purchases.filter((p) => p.fileType === "image").map((p) => p.fileId) : []),
    ...s.payments.filter((p) => p.fileType === "image").map((p) => p.fileId),
    ...(s.quotes || []).filter((q) => q.fileType === "image").map((q) => q.fileId),
  ].filter(Boolean);
  await Promise.all(ids.map(async (id) => (imgs[id] = await toDataUrl(id))));
  const rep = document.getElementById("report");
  rep.dir = lang === "en" ? "ltr" : "rtl";
  const blocks = [];
  const logo = co.logoId ? await toDataUrl(co.logoId) : null;
  /* contact details go in the page footer; the TRN appears only on the tax invoice */
  blocks.push(`<div class="lh">${
    logo && co.logoWide
      ? `<div class="lhtop"><img class="lhbanner" src="${logo}"></div>`
      : `<div class="lhtop">
      <div class="lhname u">${lang === "en" ? `<div class="lhar" dir="ltr">${esc(co.companyEn || co.company)}</div>${co.companyEn ? `<div class="lhen">${esc(co.company)}</div>` : ""}` : `<div class="lhar">${esc(co.company)}</div>${co.companyEn ? `<div class="lhen" dir="ltr">${esc(co.companyEn)}</div>` : ""}`}</div>
      ${logo ? `<img class="lhlogo" src="${logo}">` : `<div class="lhmono">${esc([...String(co.companyEn || co.company || "A")][0])}</div>`}</div>`
  }
    <div class="lhband"></div>
    <div class="lhtitle"><h1>${kind === "work" ? `تقرير الأعمال رقم <span class="num">${repNo(s)}</span>${S.repInt ? " (داخلي)" : ""}` : kind === "snag" ? "تقرير ملاحظات التسليم" : kind === "trn" ? `خطاب تسليم <bdi dir="ltr">${trnNo}</bdi>` : kind === "ipc" ? `مستخلص رقم <span class="num">${I.no}</span>` : kind === "fin" ? "التقرير المالي" : kind === "pur" ? "التقرير الداخلي" : "تقرير الأعمال"}: ${U(s.name)}</h1><div class="lhdate">تاريخ التقرير <b class="num">${today()}</b></div></div></div>`);
  {
    // one row each for client, consultant and engineer (name with phone): long English names keep a whole line and read left to right
    const ph = String(s.engPhone || "").replace(/\s+/g, ""),
      m = ph.match(/^(\+?971|0)(5\d)(\d{3})(\d{4})$/),
      phone = m ? `${m[1] === "0" ? "0" : "+971 "}${m[2]} ${m[3]} ${m[4]}` : s.engPhone || "";
    const wide = (l, v) => `<div class="wide"><span>${l}</span><bdi dir="auto">${v}</bdi></div>`;
    blocks.push(`<div class="rb"><div class="info">
    <div><span>اسم المشروع: </span>${U(s.name)}</div><div><span>الموقع: </span>${U(s.location || "—")}</div><div><span>تاريخ البدء: </span><span class="num">${U(s.startDate || "—")}</span></div><div><span>الحالة: </span>${esc(s.status)}</div>
    ${wide("العميل", U(s.client || "—"))}${wide("الاستشاري", U(s.consultant || "—"))}
    <div class="wide"><span>المهندس</span><bdi dir="auto">${U(s.engineer || "—")}</bdi>${phone ? ` <span class="sep">·</span> <bdi dir="ltr" class="num">${U(phone)}</bdi>` : ""}</div></div></div>`);
  }
  if (kind === "snag") {
    // delivery notes: each with its photo before and after the repair, for the consultant to confirm and sign
    const SN = (s.issues || []).filter(isSnag),
      op = SN.filter((x) => x.status !== "done").length,
      BY = { cons: "الاستشاري", client: "العميل", int: "داخلي" };
    blocks.push(`<div class="rb"><h2>ملاحظات التسليم — مقفلة <span class="num">${SN.length - op}</span> من <span class="num">${SN.length}</span>${op ? ` · مفتوحة <span class="num">${op}</span>` : ""}</h2><table><tr><th>#</th><th>الملاحظة</th><th>المكان</th><th>طلبها</th><th>التاريخ</th><th>الحالة</th></tr>
    ${SN.map((x, i) => `<tr><td class="num">${i + 1}</td><td>${U(x.text || "—")}</td><td>${U([faceName(x.face), x.loc].filter(Boolean).join(" · ") || "—")}</td><td>${BY[x.by || "cons"]}</td><td class="num">${U(x.date || "")}</td><td><span class="chip ${x.status === "done" ? "done" : "bad"}">${x.status === "done" ? `مقفلة <span class="num">${U(x.doneDate || "")}</span>` : "مفتوحة"}</span></td></tr>`).join("")}</table></div>`);
    SN.forEach((x, i) => {
      if (!x.fileId && !x.afterId) return;
      blocks.push(`<div class="rb"><h3 style="margin:0 0 6px"><span class="num">${i + 1}</span>. ${U(x.text || "")}</h3><div class="ph">
      <figure>${x.fileId ? `<img src="${imgs[x.fileId]}">` : `<div style="height:120px;display:flex;align-items:center;justify-content:center;background:#f1f5f6">—</div>`}<figcaption>قبل</figcaption></figure>
      <figure>${x.afterId ? `<img src="${imgs[x.afterId]}">` : `<div style="height:120px;display:flex;align-items:center;justify-content:center;background:#f1f5f6">لم يُصلح بعد</div>`}<figcaption>بعد الإصلاح</figcaption></figure></div></div>`);
    });
    blocks.push(`<div class="rb"><div style="display:grid;grid-template-columns:repeat(2,1fr);gap:12px;margin-top:10px;font-size:13px">
    ${["أصيل للألمنيوم والزجاج — الاسم والتوقيع", "الاستشاري — تأكيد الإقفال: الاسم والتوقيع والتاريخ"].map((t) => `<div style="border:1px solid #d6e9dc;border-radius:8px;padding:10px;height:80px">${t}</div>`).join("")}</div></div>`);
  } else if (kind === "trn") {
    // transmittal letter sent with a submittal: what is sent, for what, and a receipt to sign
    const KN = { sd: "Shop Drawing — شوب درويننق", ms: "Sample — عينة", mat: "Material Submittal — اعتماد مادة", other: "Other — أخرى" };
    blocks.push(`<div class="rb"><table>
    <tr><td style="width:30%">إلى / To</td><td><b>${U(s.consultant || "—")}</b></td></tr>
    <tr><td>المشروع / Project</td><td>${U(s.name)}${s.client ? ` — ${U(s.client)}` : ""}</td></tr>
    <tr><td>رقم الخطاب / Transmittal No.</td><td class="num"><bdi dir="ltr">${trnNo}</bdi></td></tr>
    <tr><td>التاريخ / Date</td><td class="num">${today()}</td></tr></table></div>`);
    blocks.push(`<div class="rb"><h2>المرسل / Items sent</h2><table><tr><th>الرقم / Ref.</th><th>الموضوع / Description</th><th>النوع / Type</th><th>Rev.</th><th>النسخ / Copies</th></tr>
    <tr><td class="num"><bdi dir="ltr">${U(TR.code || "—")}</bdi></td><td>${U(TR.title || "—")}</td><td>${KN[TR.kind || "sd"]}</td><td class="num">${n(TR.rev)}</td><td class="num">1</td></tr></table>
    <p style="margin:10px 0 0;font-size:13px">الغرض / Purpose: ☑ للاعتماد / For approval &nbsp; ☐ للعلم / For information &nbsp; ☐ للتنفيذ / For construction</p>
    ${(TR.hist || []).length ? `<p style="margin:8px 0 0;font-size:13px">المراجعة السابقة / Previous: Rev.<span class="num">${U(String(TR.hist[TR.hist.length - 1].rev ?? ""))}</span> — ${U(TR.hist[TR.hist.length - 1].note || "")}</p>` : ""}</div>`);
    blocks.push(`<div class="rb"><div style="display:grid;grid-template-columns:repeat(2,1fr);gap:12px;margin-top:10px;font-size:13px">
    ${["المرسل / Sent by: أصيل للألمنيوم والزجاج", "المستلم / Received by: الاسم والتوقيع والتاريخ"].map((t) => `<div style="border:1px solid #d6e9dc;border-radius:8px;padding:10px;height:80px">${t}</div>`).join("")}</div></div>`);
  } else if (kind === "ipc") {
    // interim payment certificate: work done by progress, less retention, less what was received
    blocks.push(`<div class="rb"><h2>الأعمال المنجزة حتى تاريخه</h2><table><tr><th>العمل</th><th>القيمة</th><th>نسبة الإنجاز</th><th>قيمة المنجز</th></tr>
    ${I.rows.map((r) => `<tr><td>${U(r.name)}</td><td class="num">${money(r.total)}</td><td class="num">${r.pct}%</td><td class="num">${money(r.done)}</td></tr>`).join("")}
    <tr><th colspan="3">إجمالي المنجز</th><th class="num">${money(I.cum)}</th></tr></table></div>`);
    blocks.push(`<div class="rb"><h2>حساب المستخلص</h2><table>
    <tr><td>إجمالي المنجز حتى تاريخه</td><td class="num">${money(I.cum)}</td></tr>
    ${I.R ? `<tr><td>− المحتجز <span class="num">${r2s(I.R * 100)}%</span></td><td class="num"><bdi dir="ltr">−${money(I.ret)}</bdi></td></tr>` : ""}
    <tr><td>− المستلم حتى تاريخه</td><td class="num"><bdi dir="ltr">−${money(I.recv)}</bdi></td></tr>
    <tr><th>المستحق بهذا المستخلص</th><th class="num">${money(I.amount)}</th></tr>
    <tr><td>منها قبل الضريبة</td><td class="num">${money(I.net)}</td></tr>
    <tr><td>منها ضريبة القيمة المضافة 5%</td><td class="num">${money(I.vat)}</td></tr></table>
    ${I.R ? `<p style="margin:8px 0 0;font-size:13px">المحتجزات المتراكمة حتى تاريخه <b class="num">${money(I.ret)}</b> درهم، تُسترد ${retLabel(s)}.</p>` : ""}</div>`);
    if ((s.ipcs || []).length)
      blocks.push(`<div class="rb"><h2>المستخلصات السابقة</h2><table><tr><th>رقم</th><th>التاريخ</th><th>المنجز</th><th>المستحق</th></tr>
    ${s.ipcs.map((x) => `<tr><td class="num">${x.no}</td><td class="num">${U(x.date)}</td><td class="num">${money(x.cum)}</td><td class="num">${money(x.amount)}</td></tr>`).join("")}</table></div>`);
    blocks.push(`<div class="rb"><div style="display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin-top:10px;font-size:13px">
    ${["إعداد: أصيل للألمنيوم والزجاج", "اعتماد الاستشاري", "اعتماد العميل"].map((t) => `<div style="border:1px solid #d6e9dc;border-radius:8px;padding:10px;height:70px">${t}<br><span style="color:#5d6b73">التوقيع والتاريخ</span></div>`).join("")}</div></div>`);
  } else if (kind === "fin") {
    const coll = c.total ? Math.round((c.received / c.total) * 100) : 0;
    blocks.push(`<div class="rb"><h2>ملخص الحساب</h2><div class="kv" style="grid-template-columns:repeat(3,1fr)">
    <div>إجمالي قيمة المشروع<b class="num">${money(c.total)}</b></div><div>المبلغ المستلم<b class="num">${money(c.received)}</b></div>
    <div class="hl">المتبقي للسداد<b class="num">${money(c.remaining)}</b></div></div>
    <div style="margin-top:12px;display:flex;align-items:center;gap:10px;font-size:13px"><span>نسبة التحصيل</span><span class="pbar" style="width:240px;height:10px"><i style="width:${Math.min(100, coll)}%"></i></span><b class="num">${coll}%</b>
      <span style="margin-inline-start:auto">نسبة إنجاز الأعمال</span><span class="pbar" style="width:160px;height:10px"><i style="width:${c.pct}%;background:#2f9e55"></i></span><b class="num">${c.pct}%</b></div>
    <p style="font-size:12px;color:#5d6b73;margin:8px 0 0">${Object.entries(PM)
      .map(([k, [l]]) => {
        const v = s.payments.filter((p) => pmOf(p) === k).reduce((a, p) => a + n(p.amount), 0);
        return v ? `${l}: <b class="num">${money(v)}</b>` : "";
      })
      .filter(Boolean)
      .join(" &nbsp;·&nbsp; ")} &nbsp; — جميع المبالغ بالدرهم الإماراتي.</p></div>`);
    if (hasScopes(s)) {
      // the works, as one table like the company's own summary sheet, then each work's schedule
      const C = scopeCalc(s),
        stl = (sc) =>
          tr((SCOPE_ST.find((x) => x[0] === (sc.status || "wait")) || SCOPE_ST[0])[1]) +
          (sc.status === "make" || sc.status === "install" ? ` ${n(sc.pct)}%` : "");
      // a work with its «counted» tick removed is hidden from the client's report altogether
      const IN = C.rows.filter((r) => !r.out);
      const T = IN.reduce(
        (a, r) => ({ net: a.net + r.net, vat: a.vat + r.vat, total: a.total + r.total, recv: a.recv + r.recv, left: a.left + r.left }),
        { net: 0, vat: 0, total: 0, recv: 0, left: 0 },
      );
      blocks.push(`<div class="rb"><h2>الأعمال</h2><table><tr><th>العمل</th><th>عرض السعر</th><th>الحالة</th><th>قبل الضريبة</th><th>الضريبة</th><th>الإجمالي</th><th>المستلم</th><th>الباقي</th></tr>
    ${IN.map((r) => `<tr><td>${U(r.sc.name || "—")}</td><td class="num"><bdi dir="ltr">${U(r.sc.quoteNo || "—")}</bdi></td><td>${stl(r.sc)}</td><td class="num">${money(r.net)}</td><td class="num">${r.vat ? money(r.vat) : "—"}</td><td class="num">${money(r.total)}</td><td class="num">${r.recv ? money(r.recv) : "—"}</td><td class="num"><b>${money(r.left)}</b></td></tr>`).join("")}
    ${C.looseSum ? `<tr><td colspan="6">دفعات غير موزعة على عمل</td><td class="num">${money(C.looseSum)}</td><td class="num">−${money(C.looseSum)}</td></tr>` : ""}
    <tr><th colspan="3">المجموع</th><th class="num">${money(T.net)}</th><th class="num">${money(T.vat)}</th><th class="num">${money(T.total)}</th><th class="num">${money(T.recv + C.looseSum)}</th><th class="num">${money(T.left - C.looseSum)}</th></tr></table></div>`);
      const dues = dueAlerts(s);
      if (dues.length)
        blocks.push(
          `<div class="rb"><h2>المستحق الآن</h2><table>${dues.map((m) => `<tr><td>${U(m.name)}</td><td class="num">${money(m.left)}</td></tr>`).join("")}<tr><th>المجموع</th><th class="num">${money(dues.reduce((a, m) => a + m.left, 0))}</th></tr></table></div>`,
        );
      C.rows
        .filter((r) => r.ms.length && !r.out)
        .forEach((r) =>
          blocks.push(`<div class="rb"><h2>جدول دفعات: ${U(r.sc.name || "—")}</h2><table><tr><th>#</th><th>الدفعة</th><th>النسبة</th><th>تستحق</th><th>المبلغ</th><th>المدفوع</th><th>الباقي</th><th>الحالة</th></tr>
    ${r.ms.map((m, i) => `<tr><td class="num">${i + 1}</td><td>${U(m.name || "دفعة")}</td><td class="num">${n(m.pct)}%</td><td>${m.trigger === "ret" ? retLabel(s) : tr((SCOPE_TRIG.find((t) => t[0] === m.trigger) || SCOPE_TRIG[2])[1])}${m.trigger === "progress" ? ` <span class="num">${n(m.at)}%</span>` : ""}</td><td class="num">${money(m.amt)}</td><td class="num">${money(m.paid)}</td><td class="num">${money(m.left)}</td><td><span class="chip ${m.st === "paid" ? "done" : m.st === "due" || m.st === "partdue" ? "bad" : "ex"}">${SCST[m.st][0]}</span></td></tr>`).join("")}</table></div>`),
        );
    }
    if ((s.extras || []).length) {
      // extras: the contract, plus the approved extras, is the full value; those awaiting approval are listed apart
      const E = extrasCalc(s);
      blocks.push(`<div class="rb"><h2>الإضافات</h2><table><tr><th>التاريخ</th><th>البيان</th><th>المرجع</th><th>الحالة</th><th>المبلغ</th><th>المستلم</th><th>الباقي</th></tr>
    ${E.rows.map((r) => `<tr><td class="num">${U(r.x.date || "—")}</td><td>${U(r.x.desc || "—")}${r.x.scope && (s.scopes || []).find((w) => w.id === r.x.scope) ? ` <span style="color:#5d6b73">(${U(s.scopes.find((w) => w.id === r.x.scope).name || "")})</span>` : ""}</td><td class="num"><bdi dir="ltr">${U(r.x.ref || "—")}</bdi></td><td>${r.ok ? "معتمدة" : "بانتظار الموافقة"}</td><td class="num">${money(r.total)}</td><td class="num">${r.recv ? money(r.recv) : "—"}</td><td class="num"><b>${r.ok ? money(r.left) : "—"}</b></td></tr>`).join("")}
    <tr><th colspan="4">قيمة العقد</th><th class="num" colspan="3">${money(baseTotal(s))}</th></tr>
    <tr><th colspan="4">+ الإضافات المعتمدة</th><th class="num" colspan="3">${money(E.okSum)}</th></tr>
    <tr><th colspan="4">= القيمة الكاملة للمشروع</th><th class="num" colspan="3">${money(siteTotal(s))}</th></tr>
    ${E.waitSum ? `<tr><td colspan="4">إضافات بانتظار موافقة العميل (غير داخلة في المطلوب)</td><td class="num" colspan="3">${money(E.waitSum)}</td></tr>` : ""}</table></div>`);
    }
    {
      const sc = schedule(s);
      if (sc.length)
        blocks.push(`<div class="rb"><h2>جدول الدفعات المتفق عليها</h2><table><tr><th>#</th><th>الدفعة</th><th>النسبة</th><th>تستحق</th><th>المبلغ</th><th>المدفوع</th><th>الباقي</th><th>الحالة</th></tr>
    ${sc.map((m, i) => `<tr><td class="num">${i + 1}</td><td>${U(m.name || "دفعة")}</td><td class="num">${n(m.pct)}%</td><td>${m.trigger === "ret" ? retLabel(s) : (TRIG.find((t) => t[0] === m.trigger) || [])[1] || ""}${m.trigger === "progress" ? ` <span class="num">${n(m.at)}%</span>` : ""}</td><td class="num">${money(m.amt)}</td><td class="num">${money(m.paid)}</td><td class="num">${money(m.left)}</td><td><span class="chip ${m.st === "paid" ? "done" : m.st === "due" || m.st === "partdue" ? "bad" : "ex"}">${SCST[m.st][0]}</span></td></tr>`).join("")}</table></div>`);
    }
    if (s.payments.length)
      blocks.push(`<div class="rb"><h2>الدفعات المستلمة</h2><table><tr><th>#</th><th>التاريخ</th><th>طريقة الدفع</th><th>رقم الشيك / المرجع</th><th>البنك</th><th>${payTargets(s).length ? "العمل" : "البيان"}</th><th>المبلغ</th></tr>
    ${s.payments.map((p, i) => `<tr><td class="num">${i + 1}</td><td class="num">${U(p.date)}</td><td>${PM[pmOf(p)][0]}</td><td class="num">${U((pmOf(p) === "cheque" ? p.chequeNo : p.ref) || "—")}</td><td>${U(pmOf(p) === "cash" ? "—" : p.bank || "—")}</td><td>${payTargets(s).length ? U((payTargets(s).find(([k]) => k === p.scope) || [0, hasScopes(s) ? "غير موزعة" : "العقد"])[1]) : U(p.note || "—")}</td><td class="num">${money(p.amount)}</td></tr>`).join("")}
    <tr><th colspan="6">الإجمالي المستلم</th><th class="num">${money(c.received)}</th></tr><tr><th colspan="6">المتبقي من قيمة المشروع</th><th class="num">${money(c.remaining)}</th></tr></table></div>`);
    {
      const auto =
        s.finAuto === false
          ? []
          : [
              lang === "en"
                ? `<bdi class="u">Received <b class="num">AED ${money(c.received)}</b>, which is <b class="num">${coll}%</b> of the project value.</bdi>`
                : `<bdi class="u">تم استلام <b class="num">${money(c.received)}</b> درهم، بنسبة <b class="num">${coll}%</b> من قيمة المشروع.</bdi>`,
              !(c.total > 0)
                ? lang === "en"
                  ? `<bdi class="u">The project value has not been set yet.</bdi>`
                  : `<bdi class="u">لم تُحدد قيمة المشروع بعد.</bdi>`
                : c.remaining > 0
                  ? lang === "en"
                    ? `<bdi class="u">The balance due is <b class="num">AED ${money(c.remaining)}</b>.</bdi>`
                    : `<bdi class="u">المبلغ المتبقي للسداد <b class="num">${money(c.remaining)}</b> درهم.</bdi>`
                  : lang === "en"
                    ? `<bdi class="u">The full project value has been paid. Thank you.</bdi>`
                    : `<bdi class="u">تم سداد كامل قيمة المشروع. شكراً لكم.</bdi>`,
              lang === "en"
                ? `<bdi class="u">Site work progress to date is <b class="num">${c.pct}%</b>.</bdi>`
                : `<bdi class="u">نسبة إنجاز الأعمال في الموقع حتى تاريخه <b class="num">${c.pct}%</b>.</bdi>`,
              ...dueAlerts(s).map((m) =>
                lang === "en"
                  ? `<bdi class="u">Payment now due: ${esc(dEN(m.name || "دفعة"))}, amount <b class="num">AED ${money(m.left)}</b>.</bdi>`
                  : `<bdi class="u">الدفعة المستحقة حالياً: ${esc(m.name || "دفعة")} بمبلغ <b class="num">${money(m.left)}</b> درهم.</bdi>`,
              ),
            ];
      const own = String(s.finNotes || "")
        .split(/\n+/)
        .map((x) => x.trim())
        .filter(Boolean)
        .map((x) => U(x));
      const all = [...auto, ...own];
      if (all.length)
        blocks.push(`<div class="rb"><div class="notebox"><div class="nbh">ملاحظات</div><ul>${all.map((x) => `<li>${x}</li>`).join("")}</ul>
      <div class="nbf"><bdi class="u">${lang === "en" ? `With regards, ${esc(co.companyEn || co.company)}` : `مع تحيات ${esc(co.company)}`}</bdi></div></div></div>`);
    }
    {
      const ch = s.payments.filter((p) => p.fileType === "image" && p.fileId);
      for (let i = 0; i < ch.length; i += 2)
        blocks.push(
          `<div class="rb">${i === 0 ? "<h2>صور الشيكات وإشعارات التحويل</h2>" : ""}<div class="ph">${ch
            .slice(i, i + 2)
            .map(
              (p) =>
                `<figure><img src="${imgs[p.fileId]}" style="object-fit:contain;background:#f1f5f6"><figcaption><span class="num">${U(p.chequeNo || "")}</span> — <span class="num">${money(p.amount)}</span></figcaption></figure>`,
            )
            .join("")}</div></div>`,
        );
    }
    {
      const qs = (s.quotes || []).filter((q) => q.fileType === "image" && q.fileId);
      qs.forEach((q, i) =>
        blocks.push(
          `<div class="rb">${i === 0 ? "<h2>عرض السعر</h2>" : ""}<img src="${imgs[q.fileId]}" style="width:100%;display:block;border:1px solid #dfe5e8;border-radius:6px"></div>`,
        ),
      );
    }
  } else if (kind === "pur") {
    {
      const k = costs(s);
      blocks.push(`<div class="rb"><h2>ربح المشروع</h2><div class="kv" style="grid-template-columns:repeat(3,1fr)">
    <div>قيمة المشروع<b class="num">${money(c.total)}</b></div><div>المشتريات<b class="num">${money(k.pur)}</b></div><div>أجور العمال<b class="num">${money(k.lab)}</b></div>
    <div>مصاريف أخرى<b class="num">${money(k.oth)}</b></div><div class="hl" style="background:${k.profit >= 0 ? "#2f7d4f" : "#b23a3a"}">صافي الربح المتوقع<b class="num">${money(k.profit)}</b><span style="font-size:12px">هامش <span class="num">${k.margin}%</span></span></div><div>الرصيد النقدي الآن<b class="num">${money(k.cash)}</b><span style="font-size:11px;color:#5d6b73">المستلم − المصروف</span></div></div></div>`);
      if ((s.labor || []).length)
        blocks.push(
          `<div class="rb"><h2>أجور العمال</h2><table><tr><th>التاريخ</th><th>البيان</th><th>التفاصيل</th><th>المبلغ</th></tr>${s.labor.map((l) => `<tr><td class="num">${U(l.date)}</td><td>${U(l.desc || "—")}</td><td class="num">${l.mode === "amount" ? "—" : `${n(l.workers)} × ${n(l.days)} × ${money(l.rate)}`}</td><td class="num">${money(laborAmt(l))}</td></tr>`).join("")}<tr><th colspan="3">الإجمالي</th><th class="num">${money(k.lab)}</th></tr></table></div>`,
        );
      if ((s.otherCosts || []).length)
        blocks.push(
          `<div class="rb"><h2>مصاريف أخرى</h2><table><tr><th>التاريخ</th><th>البيان</th><th>المبلغ</th></tr>${s.otherCosts.map((o) => `<tr><td class="num">${U(o.date)}</td><td>${U(o.desc || "—")}</td><td class="num">${money(o.amount)}</td></tr>`).join("")}<tr><th colspan="2">الإجمالي</th><th class="num">${money(k.oth)}</th></tr></table></div>`,
        );
    }
    blocks.push(`<div class="rb"><div class="kv" style="grid-template-columns:repeat(3,1fr)"><div>عدد الفواتير<b class="num">${s.purchases.length}</b></div><div>عدد الموردين<b class="num">${new Set(s.purchases.map((p) => (p.supplier || "").trim()).filter(Boolean)).size}</b></div><div class="hl">إجمالي المشتريات<b class="num">${money(c.spent)}</b></div></div>
    <p style="font-size:12px;color:#5d6b73;margin:8px 0 0">تقرير داخلي. جميع المبالغ بالدرهم الإماراتي.</p></div>`);
    if (s.purchases.length) {
      blocks.push(`<div class="rb"><h2>تفاصيل المشتريات</h2><table><tr><th>#</th><th>التاريخ</th><th>المورد</th><th>البيان</th><th>ملاحظة / إضافة</th><th>المبلغ</th></tr>
    ${s.purchases.map((p, i) => `<tr><td class="num">${i + 1}</td><td class="num">${U(p.date)}</td><td>${U(p.supplier || "—")}</td><td>${U(p.desc || "—")}${p.fileType === "pdf" ? " (فاتورة PDF)" : ""}</td><td>${U(p.note || "—")}</td><td class="num">${money(p.amount)}</td></tr>`).join("")}
    <tr><th colspan="5">إجمالي المشتريات</th><th class="num">${money(c.spent)}</th></tr></table></div>`);
      const bySup = {};
      s.purchases.forEach((p) => {
        const k = (p.supplier || "").trim() || "—";
        bySup[k] = (bySup[k] || 0) + n(p.amount);
      });
      const rows = Object.entries(bySup).sort((a, b) => b[1] - a[1]);
      blocks.push(
        `<div class="rb"><h2>الإجمالي حسب المورد</h2><table><tr><th>المورد</th><th>المبلغ</th><th>النسبة</th></tr>${rows.map(([k, v]) => `<tr><td>${U(k)}</td><td class="num">${money(v)}</td><td><span class="pbar"><i style="width:${c.spent ? Math.round((v / c.spent) * 100) : 0}%"></i></span> <span class="num">${c.spent ? Math.round((v / c.spent) * 100) : 0}%</span></td></tr>`).join("")}</table></div>`,
      );
    } else blocks.push(`<div class="rb"><p>لا توجد مشتريات مسجلة.</p></div>`);
    {
      const own = String(s.purNotes || "")
        .split(/\n+/)
        .map((x) => x.trim())
        .filter(Boolean);
      if (own.length)
        blocks.push(
          `<div class="rb"><div class="notebox"><div class="nbh">ملاحظات وإضافات</div><ul>${own.map((x) => `<li>${U(x)}</li>`).join("")}</ul></div></div>`,
        );
    }
    {
      const inv = s.purchases.filter((p) => p.fileType === "image" && p.fileId);
      for (let i = 0; i < inv.length; i += 2)
        blocks.push(
          `<div class="rb">${i === 0 ? "<h2>صور الفواتير</h2>" : ""}<div class="invs">${inv
            .slice(i, i + 2)
            .map(
              (p) =>
                `<figure style="margin:0"><img src="${imgs[p.fileId]}"><figcaption>${U(p.supplier || "")} — <span class="num">${money(p.amount)}</span></figcaption></figure>`,
            )
            .join("")}</div></div>`,
        );
    }
  } else {
    // the glance: the first page alone tells what changed, what is next and what holds the work up
    const INT = !!S.repInt,
      prev = repPrev(s),
      from = repFrom(s),
      done = repDone(s),
      blk = repBlockers(s),
      snOpen = (s.issues || []).filter((x) => isSnag(x) && x.status !== "done").length,
      plan = String(s.repPlan || "")
        .split(/\n+/)
        .map((t) => t.trim())
        .filter(Boolean),
      dp = prev ? c.pct - n(prev.pct) : null;
    blocks.push(`<div class="rb"><h2>لمحة</h2>
    <div style="display:grid;grid-template-columns:repeat(${n(s.repCrew) ? 3 : 2},1fr);gap:10px;margin-bottom:10px">
     <div style="background:#eaf5ee;border-radius:8px;padding:10px"><div style="font-size:12px;color:#46524b">نسبة الإنجاز</div><b style="font-size:24px;color:#0f5c34" class="num">${c.pct}%</b>${dp != null ? ` <span style="font-size:13px;color:${dp > 0 ? "#0f5c34" : "#5d6b73"}">(${dp > 0 ? "↑" : dp < 0 ? "↓" : ""}<span class="num">${Math.abs(dp)}%</span> منذ التقرير <span class="num">${prev.no}</span>)</span>` : ""}</div>
     <div style="background:#f1f5f6;border-radius:8px;padding:10px"><div style="font-size:12px;color:#46524b">فترة التقرير</div><b class="num" style="font-size:14px">${U(from || "بداية المشروع")} ← ${today()}</b></div>
     ${n(s.repCrew) ? `<div style="background:#f1f5f6;border-radius:8px;padding:10px"><div style="font-size:12px;color:#46524b">العمالة</div><b style="font-size:18px"><span class="num">${n(s.repCrew)}</span> عمال يومياً</b></div>` : ""}</div>
    <table><tr><th style="width:30%">أُنجز ${prev ? "في الفترة" : "حتى الآن"}</th><td>${done.length ? done.map((x) => `${x.stage}: <b class="num">${x.d}</b> × ${U(x.item)}`).join("<br>") : "—"}</td></tr>
    <tr><th>الخطة للفترة القادمة</th><td>${plan.length ? plan.map(U).join("<br>") : "—"}</td></tr>
    <tr><th>معوّقات خارج سيطرتنا</th><td>${blk.length ? blk.map((t) => `⚠️ ${U(t)}`).join("<br>") : "لا توجد"}</td></tr>
    ${snOpen ? `<tr><th>ملاحظات التسليم</th><td>مفتوحة <b class="num">${snOpen}</b></td></tr>` : ""}</table></div>`);
    if (s.coverId) blocks.push(`<div class="rb"><img class="rcover" src="${imgs[s.coverId]}"></div>`);
    blocks.push(`<div class="rb"><h2>مطلوبات الموقع ونسبة الإنجاز — <span class="num">${c.pct}%</span></h2><table><tr><th>البند</th><th>العدد</th>${STAGES.map(([, l]) => `<th>${l}</th>`).join("")}<th>الإنجاز</th></tr>
    ${s.items
      .map((it) => {
        const q = n(it.qty);
        const p = itemPct(s, it);
        return `<tr><td>${U(it.name)}</td><td class="num">${q}</td>${STAGES.map(([k]) => `<td class="num">${n(it[k])} / ${q}</td>`).join("")}<td><span class="pbar"><i style="width:${p}%"></i></span> <span class="num">${p}%</span></td></tr>`;
      })
      .join("")}</table></div>`);
    floors(s).forEach((fl) => {
      const fr = activeFaces(fl)
        .map(([k, l]) => ({ k, l, f: fl.faces[k], rows: faceRows(s, fl.faces[k]) }))
        .filter((x) => x.rows.length || x.f.fileId);
      if (!fr.length && !fl.fileId) return;
      blocks.push(`<div class="rb"><h2><bdi class="u">${esc(dEN(fl.name))}</bdi> — ملخص الواجهات</h2><table><tr><th>الواجهة</th><th>البند</th><th>المطلوب</th><th>المعلّم</th>${STAGES.map(([, l], i) => `<th style="color:${MCOL[i + 1]}">${l}</th>`).join("")}<th>المتبقي للإنهاء</th><th>مقارنة الخريطة بالمطلوب</th></tr>
      ${fr.map((x) => x.rows.map((r, j) => `<tr><td>${j === 0 ? x.l : ""}</td><td>${U(r.it.name)}</td><td class="num">${r.q}</td><td class="num">${r.marked}</td>${r.st.map((v, i) => `<td class="num" style="color:${v ? MCOL[i + 1] : "#9aa5ab"};font-weight:600">${v} / ${Math.max(r.q, r.marked)}</td>`).join("")}<td class="num" style="font-weight:700">${Math.max(r.q, r.marked) - r.st[2]}</td><td>${diffChip(r)}</td></tr>`).join("")).join("")}</table></div>`);
      const shr = activeFaces(fl).filter(([k]) => !fl.faces[k].fileId);
      const lists = (
        ms,
      ) => `<table style="margin-top:10px"><tr><th>المرحلة</th><th>ما تم إنجازه (حسب الترقيم في الرسم)</th><th>المتبقي</th></tr>
      ${STAGES.map(([k, l], i) => {
        const d = ms.filter((m) => mf(m)[k]),
          r = ms.filter((m) => !mf(m)[k]);
        return `<tr><td><span class="dot" style="background:${MCOL[i + 1]}"></span> ${l}</td><td><bdi class="u">${esc(d.map((m) => mLabel(s, m, ms)).join("، ") || "—")}</bdi></td><td><bdi class="u">${esc(r.map((m) => mLabel(s, m, ms)).join("، ") || "—")}</bdi></td></tr>`;
      }).join("")}</table>`;
      if (fl.fileId) {
        const all = shr.flatMap(([k]) => fl.faces[k].marks || []);
        blocks.push(`<div class="rb"><h2>خريطة <bdi class="u">${esc(dEN(fl.name))}</bdi> — كل الواجهات</h2><div class="rplan">${planHtml(s, fl, fl.fileId, imgs[fl.fileId], all.map((m) => markHtml(s, m, false)).join(""), { full: true })}</div>
      <div class="legend" style="margin-top:8px;font-size:12px">${legendHtml(s, all)}</div></div>`);
        shr.forEach(([k, l]) => {
          const ms = fl.faces[k].marks || [];
          if (!ms.length) return;
          blocks.push(`<div class="rb"><h3 style="margin:0 0 4px">${l}</h3>${lists(ms)}</div>`);
        });
      }
      FACES.filter(([k]) => fl.faces[k].fileId).forEach(([k, l]) => {
        const f = fl.faces[k];
        const ms = f.marks || [];
        blocks.push(`<div class="rb"><h2>${l} — <bdi class="u">${esc(dEN(fl.name))}</bdi></h2><div class="rplan">${planHtml(s, fl, f.fileId, imgs[f.fileId], ms.map((m) => markHtml(s, m, false, ms)).join(""), {})}</div>
      <div class="legend" style="margin-top:8px;font-size:12px">${legendHtml(s, ms)}</div>${ms.length ? lists(ms) : ""}</div>`);
      });
    });
    // the period's photos only, unless all are asked for
    const phFrom = s.repAllPh ? "" : repFrom(s);
    [["", "صور الموقع"], ...usedFaces(s).map(([k, l]) => [k, "صور " + l])].forEach(([k, title]) => {
      const ph = s.photos.filter((p) => (p.face || "") === k && (!phFrom || (p.date || "") >= phFrom));
      for (let i = 0; i < ph.length; i += 2)
        blocks.push(
          `<div class="rb">${i === 0 ? `<h2>${title}</h2>` : ""}<div class="ph">${ph
            .slice(i, i + 2)
            .map((p) => `<figure><img src="${imgs[p.fileId]}"><figcaption>${U(p.caption || "")}</figcaption></figure>`)
            .join("")}</div></div>`,
        );
    });
    {
      const vf = repFrom(s);
      const vn = S.repInt ? (s.voiceNotes || []).filter((x) => !vf || (x.date || "") >= vf).slice(0, 10) : [];
      if (vn.length)
        blocks.push(
          `<div class="rb"><h2>ملاحظات الموقع</h2>${vn
            .map(
              (n) =>
                `<div style="margin:0 0 10px"><b class="num">${U(n.date || "")}</b>${n.by ? ` — ${U(n.by)}` : ""}${n.summary ? `<div><b>${U(n.summary)}</b></div>` : ""}${
                  NOTE_KEYS.some(([k]) => (n[k] || []).length)
                    ? NOTE_KEYS.filter(([k]) => (n[k] || []).length)
                        .map(([k, l]) => `<div>${l}<ul style="margin:2px 0 4px">${n[k].map((t) => `<li>${U(t)}</li>`).join("")}</ul></div>`)
                        .join("")
                    : `<p style="margin:2px 0;white-space:pre-wrap">${U(n.text || "")}</p>`
                }</div>`,
            )
            .join("")}</div>`,
        );
    }
    {
      const subs = s.subs || [];
      if (subs.length)
        blocks.push(`<div class="rb"><h2>سجل الاعتمادات</h2><table><tr><th>الرقم</th><th>الموضوع</th><th>Rev.</th><th>التقديم</th><th>الرد</th><th>الحالة</th><th>ملاحظات</th></tr>
      ${subs.map((x) => `<tr><td class="num"><bdi dir="ltr">${U(x.code || "—")}</bdi></td><td>${U(x.title || "—")}</td><td class="num">${U(String(x.rev ?? ""))}</td><td class="num">${U(x.subDate || "—")}</td><td class="num">${U(x.replyDate || "—")}</td><td><span class="chip ${x.status === "ok" ? "done" : x.status === "rej" || subLate(x) ? "bad" : "ex"}">${(SUB_ST.find((t) => t[0] === x.status) || SUB_ST[0])[1]}${subLate(x) ? ` · <span class="num">${daysSince(x.subDate)}</span> يوماً` : ""}</span></td><td>${U(x.note || "")}</td></tr>`).join("")}</table></div>`);
      // technical issues only (delivery notes have their own report); «who / what» only in the internal copy
      const iss = (s.issues || []).filter((x) => !isSnag(x)),
        INTR = !!S.repInt;
      const ip = iss.map((x, i) => ({ x, i })).filter((o) => o.x.fileId);
      const pno = (x) => ip.findIndex((o) => o.x === x) + 1;
      if (iss.length) {
        blocks.push(`<div class="rb"><h2>المشاكل الفنية — مفتوحة <span class="num">${iss.filter((x) => x.status !== "done").length}</span> / <span class="num">${iss.length}</span></h2><table><tr><th>التاريخ</th><th>الواجهة</th><th>المشكلة</th>${INTR ? "<th>المسؤول / الإجراء</th>" : ""}<th>الحالة</th></tr>
      ${iss.map((x) => `<tr><td class="num">${U(x.date)}</td><td>${U([faceName(x.face), x.loc].filter(Boolean).join(" · "))}</td><td>${U(x.text || "—")}${x.ext ? " ⚠️" : ""}${x.fileId ? ` <span class="num">(صورة ${pno(x)})</span>` : ""}</td>${INTR ? `<td>${U(x.action || "—")}</td>` : ""}<td><span class="chip ${x.status === "done" ? "done" : "ex"}">${x.status === "done" ? "تم الحل" : "مفتوحة"}</span></td></tr>`).join("")}</table>${iss.some((x) => x.ext) ? `<p style="margin:6px 0 0;font-size:12px">⚠️ خارج سيطرتنا</p>` : ""}</div>`);
        for (let j = 0; j < ip.length; j += 2)
          blocks.push(
            `<div class="rb">${j === 0 ? '<h3 style="margin:0 0 6px">صور المشاكل الفنية</h3>' : ""}<div class="ph">${ip
              .slice(j, j + 2)
              .map(
                (o) =>
                  `<figure><img src="${imgs[o.x.fileId]}"><figcaption>صورة <span class="num">${pno(o.x)}</span> — ${U(o.x.text || "")}</figcaption></figure>`,
              )
              .join("")}</div></div>`,
          );
      }
    }
    {
      const SN = (s.issues || []).filter(isSnag);
      if (SN.length)
        blocks.push(
          `<div class="rb"><h2>ملاحظات التسليم — مقفلة <span class="num">${SN.filter((x) => x.status === "done").length}</span> من <span class="num">${SN.length}</span></h2>${
            SN.some((x) => x.status !== "done")
              ? `<table><tr><th>المفتوحة</th><th>المكان</th><th>التاريخ</th></tr>${SN.filter((x) => x.status !== "done")
                  .map(
                    (x) =>
                      `<tr><td>${U(x.text || "—")}</td><td>${U([faceName(x.face), x.loc].filter(Boolean).join(" · ") || "—")}</td><td class="num">${U(x.date || "")}</td></tr>`,
                  )
                  .join("")}</table>`
              : `<p style="margin:0">✓ كلها مقفلة — التفاصيل بالصور في «تقرير التسليم».</p>`
          }</div>`,
        );
    }
    if (s.notes && S.repInt)
      blocks.push(`<div class="rb"><h2>ملاحظات</h2><p style="margin:0;white-space:pre-wrap">${U(s.notes)}</p></div>`);
  }
  rep.innerHTML = blocks.join("");
  translate(rep);
  await Promise.all(
    [...rep.querySelectorAll("img")].map((im) =>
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
  const { jsPDF } = window.jspdf;
  const pdf = new jsPDF({ unit: "mm", format: "a4" });
  const W = 210,
    H = 297,
    M = 0,
    bottom = 18;
  let y = 0;
  splitTallBlocks(rep, H - bottom - 6, W);
  for (const el of rep.children) {
    const cv = await html2canvas(el, { scale: 2, backgroundColor: "#ffffff", useCORS: true, logging: false });
    let w = W - 2 * M,
      h = (cv.height * w) / cv.width;
    if (h > H - bottom) {
      h = H - bottom;
      w = (cv.width * h) / cv.height;
    }
    if (y + h > H - bottom && y > 0) {
      pdf.addPage();
      y = 6;
    }
    pdf.addImage(cv.toDataURL("image/jpeg", 0.86), "JPEG", (W - w) / 2, y, w, h);
    y += h;
  }
  const pages = pdf.getNumberOfPages();
  const foot = await footBand(rep);
  for (let p = 1; p <= pages; p++) {
    pdf.setPage(p);
    /* green contact band across the foot of every page, like the tax invoice */
    const fh = foot ? W * foot.r : 0;
    if (foot) pdf.addImage(foot.d, "PNG", 0, H - fh, W, fh);
    pdf.setFontSize(8);
    pdf.setTextColor(120);
    pdf.text(`${p} / ${pages}`, W / 2, H - fh - 2, { align: "center" });
  }
  rep.innerHTML = "";
  const fname =
    `${kind === "snag" ? tr("ملاحظات التسليم") : kind === "trn" ? `Transmittal ${trnNo}` : kind === "ipc" ? `${tr("مستخلص")} ${I.no}` : tr(kind === "fin" ? "التقرير المالي" : kind === "pur" ? "التقرير الداخلي" : "تقرير الأعمال")} ${s.name} ${today()}.pdf`.replace(
      /[\\/:*?"<>|]/g,
      "-",
    );
  const blob = pdf.output("blob");
  if (!downloads) throw new Error(tr("الحفظ غير متاح في هذا العرض"));
  try {
    await downloads.save({ filename: fname, data: blob });
    S.lastPdf = s.id;
    if (kind === "work") {
      // number this report and keep what it showed, for the next one to compare
      repRecord(s, c.pct, S.repInt);
      save(s);
    }
    if (kind === "ipc") {
      // keep each issued certificate, so the next one takes the next number
      s.ipcs = (s.ipcs || []).concat({ no: I.no, date: today(), cum: I.cum, ret: I.ret, recv: I.recv, amount: I.amount });
      save(s);
      toast(`✓ ${tr("صدر المستخلص")} ${I.no}`);
    }
  } catch (err) {
    if (err && err.code === "declined") toast("لم يُحفظ الملف");
    else throw new Error((err && err.message) || "تعذر الحفظ");
  }
}

app.addEventListener(
  "load",
  (e) => {
    const im = e.target;
    if (!im || im.id !== "planImg" || !im.naturalWidth) return;
    const s = site();
    if (!s) return;
    const fl = floors(s).find((x) => x.id === im.dataset.fl);
    if (!fl) return;
    const a = +(im.naturalHeight / im.naturalWidth).toFixed(5);
    if (Math.abs((fl.aspect || 0) - a) > 0.0005) {
      fl.aspect = a;
      save(s);
      render();
    }
  },
  true,
);
