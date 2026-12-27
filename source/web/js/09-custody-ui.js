/* ---- UI ---- */
const cf = (x, k, l, t = "text", extra = "") =>
  `<label>${l}<input id="cu-${x.id}-${k}" data-cu="${x.id}.${k}" type="${t}" ${t === "number" ? 'inputmode="decimal" min="0"' : ""} value="${esc(x[k] ?? "")}" ${extra}></label>`;
const csel = (x, k, l, opts) =>
  `<label>${l}<select id="cu-${x.id}-${k}" data-cu="${x.id}.${k}">${opts.map(([v, t]) => `<option value="${esc(v)}" ${String(x[k] || "") === v ? "selected" : ""}>${esc(t)}</option>`).join("")}</select></label>`;
function targetOpts(x) {
  const o = [
    ["", "— اختر —"],
    ...activeSites().map((s) => [s.id, "🏗️ " + (s.name || "")]),
    ...cuCars().map((c) => ["car:" + c, "🚗 " + c]),
    ["gen", "🏢 عام (الشركة)"],
  ];
  if (x.target && !o.some((v) => v[0] === x.target)) o.splice(1, 0, [x.target, cuTargetName(x)]);
  return o;
}
function catOpts() {
  return [["", "— بدون بند —"], ...cuCats().map((c) => [c.k, c.l])];
}
function cuThumb(x) {
  return x.fileId
    ? x.fileType === "image"
      ? `<button class="invbtn" data-act="cuview" data-id="${x.id}" aria-label="فتح الصورة"><img class="inv" src="${blobUrl(x.fileId)}" alt="الصورة"><span>🔍 فتح</span></button>`
      : `<span class="chip">ملف PDF مرفق</span>`
    : "";
}
// every entry's button row: its history (Hosham and GM) then delete
function delBtn(x) {
  return (x && x.id ? auditBtn("custody", x.id) : "") + delBtn0(x) + (x && x.id ? auditBox("custody", x.id) : "");
}
function delBtn0(x) {
  if ((isExp(x) && !cuEditor()) || (x.ok && rowLocked(x))) return "";
  const k = "cu" + x.id;
  return `<button class="ghost danger ${S.armed === k ? "armed" : ""}" data-act="cudel" data-id="${x.id}">${S.armed === k ? (x.purId ? "تأكيد الحذف (ومن مشتريات الموقع)" : "تأكيد الحذف") : "حذف"}</button>`;
}
const revMark = (x) =>
  !cuEditor() || !isExp(x)
    ? ""
    : x.rev
      ? `<span class="chip done" title="${esc(x.rev.by || "")}">✓ ${tr("رُوجعت")} <span class="num">${esc(String(x.rev.at || "").slice(0, 10))}</span></span>`
      : unrev(x)
        ? `<button class="small revbtn" data-act="curev" data-id="${x.id}">✓ ${tr("راجعتها")}</button>`
        : "";
function cuCompact(x) {
  const miss = isExp(x) ? cuMissing(x) : [],
    dup = isExp(x) && cuDupOf(x),
    c = isExp(x) && cuCat(x.cat);
  const title =
    x.kind === "dep"
      ? tr("📥 توريد من المدير العام")
      : x.kind === "xfer"
        ? x.dir === "back"
          ? tr("↩️ إرجاع من ") + (x.to || "")
          : tr("↔️ تحويل إلى ") + (x.to || "")
        : x.kind === "spay"
          ? tr("💳 سداد للمورد: ") + (x.supplier || "")
          : cuName(x);
  const sub = isExp(x)
    ? [cuTargetName(x), c && c.l, holderOf(x) !== "main" ? tr("عهدة ") + holderOf(x) : ""].filter(Boolean).join(" · ")
    : x.desc || "";
  return `<div class="entry cuent compact ${x.kind === "dep" ? "dep" : x.kind === "xfer" ? "xfer" : x.kind === "spay" ? "spay" : ""} ${miss.length || dup ? "miss" : ""} ${x.pay === "credit" ? "cred" : ""}">
    <div class="full row" style="justify-content:space-between;flex-wrap:nowrap;gap:8px"><b style="min-width:0"><bdi>${esc(title)}</bdi></b><span class="num" style="white-space:nowrap"><b>${money(x.amount)}</b></span></div>
    <div class="full row" style="justify-content:space-between;gap:6px"><span class="small muted" style="min-width:0"><span class="num">${esc(x.date || "")}</span>${sub ? " · " + esc(sub) : ""}</span>
      <span class="row" style="gap:4px">${miss.length ? `<span class="chip bad">${tr("ناقصة")}</span>` : ""}${dup ? `<span class="chip bad">${tr("مكررة؟")}</span>` : ""}${acctChips(x)}${isExp(x) ? `<span class="chip ${x.pay === "credit" ? "ex" : "done"}">${payLbl(x)}</span>` : ""}${needsXfer(x) ? `<span class="chip ex">${tr("لم تُحوَّل")}</span>` : ""}${revMark(x)}${cuLocked(x) ? (cuEditor() || !x.rev ? `<span class="chip">🔒 ${tr("مقفلة")}</span>` : `<span class="chip done">✓ ${tr("رُوجعت")}</span>`) : `<button class="ghost small" data-act="cuedit" data-id="${x.id}">✏️ تعديل</button>`}</span></div></div>`;
}
const okBtn = (x) =>
  `<span class="chip bad cunsaved" ${cuOrig[x.id] ? "" : "hidden"}>${tr("✏️ لم يُحفظ — اضغط ✓ موافق")}</span><button class="primary" data-act="cuok2" data-id="${x.id}">✓ موافق</button><button class="ghost cucx" data-act="cucancel" data-id="${x.id}" ${cuOrig[x.id] || S.cuEdit === x.id ? "" : "hidden"}>${tr("إلغاء التعديل")}</button>`;
// invoices: only Hesham and GM change, delete or review them; others complete their own until «✓ حفظ» or 24 hours (also enforced in the database)
// a saved movement dated inside a locked VAT quarter changes for nobody (also refused by the server)
const cuLocked = (x) => (isExp(x) && !cuEditor() && !cuMineOpen(x)) || (!!x.ok && rowLocked(x));
function cuCard(x) {
  if ((x.ok && S.cuEdit !== x.id) || cuLocked(x)) return cuCompact(x);
  if (x.kind === "xfer") {
    const back = x.dir === "back";
    const invs = (x.inv || []).map((i) => S.cu[i]).filter(Boolean);
    return `<div class="entry cuent xfer">
    <div class="full row" style="justify-content:space-between"><b>${back ? "↩️ إرجاع إلى العهدة الرئيسية من" : "↔️ تحويل من العهدة الرئيسية إلى"} <bdi class="u">${esc(x.to || "…")}</bdi></b><span class="num"><b>${money(x.amount)}</b> درهم</span></div>
    ${invs.length ? `<div class="full small muted">مقابل: ${invs.map((i) => `<bdi class="u">${esc(cuName(i))}</bdi> <span class="num">${money(i.amount)}</span>`).join(" · ")}</div>` : ""}
    ${csel(x, "to", "الشخص", [["", "— اختر —"], ...[...new Set([...holders(), ...users().map((u) => u.name)])].filter((v) => v !== mainHolder() || x.to === v).map((v) => [v, v])])}${cf(x, "amount", "المبلغ (درهم)", "number")}
    ${cf(x, "date", "التاريخ", "date")}${cf(x, "desc", "ملاحظة")}
    <div class="full row">${cuThumb(x)}<button data-act="cufile" data-id="${x.id}">${x.fileId ? "تغيير الإثبات" : "إرفاق إشعار التحويل"}</button>${okBtn(x)}${delBtn(x)}</div></div>`;
  }
  if (x.kind === "dep")
    return `<div class="entry cuent dep">
    <div class="full row" style="justify-content:space-between"><b>📥 توريد من المدير العام</b><span class="num"><b>${money(x.amount)}</b> درهم</span></div>
    ${cf(x, "date", "التاريخ", "date")}${cf(x, "amount", "المبلغ (درهم)", "number")}
    ${srcSel(x)}
    <div class="full">${cf(x, "desc", "ملاحظة", "text", 'placeholder="مثال: تحويل من المدير العام"')}</div>
    <div class="full row">${cuThumb(x)}${x.reading ? `<span class="chip ex">جارٍ قراءة الإشعار…</span>` : okBtn(x)}${delBtn(x)}</div></div>`;
  if (x.kind === "spay")
    return `<div class="entry cuent spay">
    <div class="full row" style="justify-content:space-between"><b>💳 سداد للمورد: ${esc(x.supplier || "")}</b><span class="num"><b>${money(x.amount)}</b> درهم</span></div>
    ${csel(x, "method", "طريقة السداد", Object.entries(PAYM))}${cf(x, "amount", "المبلغ (درهم)", "number")}
    ${cf(x, "date", "التاريخ", "date")}${cf(x, "desc", "ملاحظة / رقم الشيك")}${x.method === "transfer" ? srcSel(x) : ""}
    <div class="full row">${cuThumb(x)}<button data-act="cufile" data-id="${x.id}">${x.fileId ? "تغيير الإثبات" : "إرفاق صورة الشيك / التحويل"}</button>${okBtn(x)}${delBtn(x)}</div></div>`;
  const miss = cuMissing(x);
  const c = cuCat(x.cat);
  const dup = cuDupOf(x);
  return `<div class="entry cuent ${miss.length || dup ? "miss" : ""} ${x.pay === "credit" ? "cred" : ""}">
    <div class="full row" style="justify-content:space-between"><span><b><bdi>${esc(cuName(x))}</bdi></b> · <span class="num">${money(x.amount)}</span> درهم</span>
      <span class="row" style="gap:4px">${x.reading ? `<span class="chip ex">جارٍ القراءة…</span>` : ""}${miss.length ? `<span class="chip bad">ناقصة: ${miss.map((m) => tr(m)).join("، ")}</span>` : ""}<span class="chip ${x.pay === "credit" ? "ex" : "done"}">${payLbl(x)}</span>${acctChips(x)}${revMark(x)}</span></div>
    <div class="full small muted">${esc(cuTargetName(x))}${x.autoCar && x.target === "car:" + x.autoCar ? " (" + tr("من رقم اللوحة") + ")" : ""}${c ? " · " + esc(c.l) : ""}${x.by ? ` · صوّرها: <b>${esc(x.by)}</b>` : ""}${x.plate && !String(x.target || "").startsWith("car:") ? ` · 🚗 لوحة <bdi dir="ltr">${esc(x.plate)}</bdi> غير مسجّلة في السيارات` : ""}</div>
    ${dup ? `<div class="full notice small dupbox"><b>⚠️ قد تكون مكررة</b><span>تشبه فاتورة <bdi class="u">${esc(dup.supplier || "")}</bdi> بمبلغ <span class="num">${money(dup.amount)}</span> بتاريخ <span class="num">${esc(dup.date || "")}</span>${dup.by ? " — " + tr("صوّرها: ") + esc(dup.by) : ""}.</span><div class="row">${delBtn(x)}<button class="ghost" data-act="cudupok" data-id="${x.id}">ليست مكررة</button></div></div>` : ""}
    ${csel(x, "target", "على حساب", targetOpts(x))}${csel(x, "cat", "البند", catOpts())}
    ${csel(
      x,
      "docType",
      tr("نوع المستند"),
      DOCT.map(([v, l]) => [v, tr(l)]),
    )}
    ${cf(x, "supplier", "المورد")}${csel(x, "pay", "من دفع؟", [["cash", "💵 نقداً (من العهدة)"], ["credit", "🤝 آجل، كله أو جزء منه (على حساب المورد)"], ["gm", "🏦 تحويل مباشر من المدير العام (لا يُخصم من العهدة)"], ...(x.pay === "bank" ? [["bank", "🏦 تحويل بنكي من العهدة"]] : [])])}
    ${cf(x, "amount", "المبلغ شامل الضريبة (درهم)", "number")}${cf(x, "date", "التاريخ", "date")}
    ${x.pay === "credit" ? creditBox(x) : ""}
    ${cf(x, "invNo", "رقم الفاتورة", "text", 'dir="ltr"')}${cf(x, "desc", "البيان")}
    ${
      vatOut(x)
        ? `<div class="full small muted">🧾 ${tr("لا تدخل في تقرير الضريبة")} (${tr(VAT_WHY[vatOut(x)])})</div>`
        : `${cf(x, "net", tr("الصافي قبل الضريبة (درهم)"), "number")}${cf(x, "vat", "الضريبة VAT (درهم)", "number")}${cf(x, "supTrn", "TRN المورد", "text", 'dir="ltr" inputmode="numeric"')}${cf(x, "buyer", tr("اسم المشتري في الفاتورة"))}
    ${
      taxGaps(x).length
        ? `<div class="full notice small"><b>🧾 ${tr("ناقصة ضريبياً")}:</b> ${taxGaps(x)
            .map((g) => esc(tr(g)))
            .join("، ")}<span>${tr("تُحفظ، لكن ضريبتها لا تُحتسب حتى تكتمل.")}</span></div>`
        : ""
    }
    ${!vatKnown(x) && n(x.amount) > 0 ? `<div class="full row"><button class="ghost small" data-act="cuvat5" data-id="${x.id}">${tr("احسب 5%")} = <span class="num">${money(vat5(x.amount))}</span></button></div>` : ""}`
    }
    ${
      isAdmin() && !vatOut(x)
        ? `${csel(x, "vatCo", tr("فاتورة باسم الشركة؟ (للضريبة)"), [
            ["", "— لم يُحدد —"],
            ["yes", "✓ نعم، باسم الشركة"],
            ["no", "✗ لا، ليست باسم الشركة"],
          ])}${x.buyer ? `<span class="small muted full">${tr("المشتري المكتوب في الفاتورة")}: <bdi>${esc(x.buyer)}</bdi></span>` : ""}`
        : ""
    }
    ${x.pay === "gm" ? srcSel(x) : ""}
    ${!x.fileId && x.cat !== "salary" ? noFileBox(x) : ""}
    ${cuEditor() && isCost(x) && x.pay !== "credit" && !x.purId ? `<div class="full row"><button class="ghost small" data-act="cutospay" data-id="${x.id}">↪️ ${tr("هذا سداد لفواتير قديمة للمورد")}</button></div>` : ""}
    ${cuEditor() && x.pay !== "gm" && (x.pay !== "credit" || paidNow(x) > 0) && (holders().length || holderOf(x) !== "main") ? csel(x, "holder", "دُفعت من", [["main", "💼 العهدة الرئيسية"], ...holders().map((h) => [h, "🧾 " + tr("عهدة ") + h])]) : ""}
    ${needsXfer(x) ? `<div class="full notice small xferbox"><b>⏳ ${tr("عهدة")} <bdi class="u">${esc(holderOf(x))}</bdi> ${tr("لا تكفي — المستحق له")} <span class="num">${money(Math.min(n(x.amount), holderShort(holderOf(x))))}</span></b><button class="primary" data-act="cuxinv" data-id="${x.id}">↔️ تم تحويل <span class="num">${money(Math.min(n(x.amount), holderShort(holderOf(x))))}</span> إلى <bdi class="u">${esc(holderOf(x))}</bdi></button></div>` : ""}
    ${x.xferId && S.cu[x.xferId] ? `<div class="full small" style="color:var(--ok)">✓ حُوِّلت قيمتها إلى <bdi class="u">${esc(holderOf(x))}</bdi> بتاريخ <span class="num">${esc(S.cu[x.xferId].date || "")}</span></div>` : ""}
    <div class="full row">${cuThumb(x)}${x.fileId && x.fileType === "image" && !x.reading && (!n(x.amount) || !x.supplier) ? `<button class="primary" data-act="cureread" data-id="${x.id}">🔄 قراءة الفاتورة</button>` : ""}${miss.includes("الموقع") && !x.reading ? `<button data-act="cupickopen" data-id="${x.id}">📍 اختر الموقع</button>` : ""}${x.reading ? "" : okBtn(x)}${delBtn(x)}</div></div>`;
}
// the accountant's marks on a movement: tax-incomplete, not an expense, locked quarter, entered late
function acctChips(x) {
  const c = [];
  if (isExp(x) && NOCOST.includes(x.docType)) c.push(`<span class="chip">${tr("لا تُحسب مصروفاً")}</span>`);
  if (taxGaps(x).length) c.push(`<span class="chip bad">${tr("ناقصة ضريبياً")}</span>`);
  if (x.ok && rowLocked(x)) c.push(`<span class="chip">🔒 ${tr("ربع مقفل")}</span>`);
  if (x.lateRev && !x.lateOk)
    c.push(`<span class="chip ex">${tr("للمراجعة")} · ${tr("تاريخها")} <span class="num">${esc(x.origDate || "")}</span></span>`);
  if (needsSrc(x) && !srcOk(x) && x.ok) c.push(`<span class="chip ex">${tr("بلا مصدر")}</span>`);
  return c.join("");
}
const srcSel = (x) => csel(x, "src", tr("مصدر المال"), [["", tr("— اختر —")], ...SRC.map(([v, l]) => [v, tr(l)])]);
// a record without its document: a reason, or a payment voucher with the recipient's name and finger signature
function noFileBox(x) {
  return `<div class="full notice small nofile"><b>📎 ${tr("لا توجد صورة للفاتورة")}</b><span>${tr("اكتب السبب، أو أنشئ سند صرف باسم المستلم وتوقيعه.")}</span>
    ${cf(x, "noFileWhy", tr("السبب"), "text", `placeholder="${tr("مثلاً: أجرة عامل يومية بلا فاتورة")}"`)}
    <label>${tr("أو سند صرف: اسم المستلم")}<input id="cu-${x.id}-vchn" data-vch="${x.id}" value="${esc((x.vch && x.vch.name) || "")}"></label>
    <div><span class="small muted">${tr("توقيع المستلم بإصبعه")}</span><canvas class="sigpad" data-id="${x.id}" width="600" height="200" style="width:100%;max-width:340px;height:110px;background:#fff;border:1px dashed var(--line);border-radius:8px;touch-action:none;display:block"></canvas>
    ${x.vch && x.vch.sig ? `<img src="${x.vch.sig}" alt="${tr("التوقيع")}" style="height:44px;background:#fff;border-radius:6px">` : ""}
    <div class="row"><button class="ghost xs" data-act="cusigclr" data-id="${x.id}">${tr("مسح التوقيع")}</button>${vchOk(x) ? `<button class="xs" data-act="cuvchpdf" data-id="${x.id}">🧾 ${tr("سند صرف PDF")}</button>` : ""}</div></div></div>`;
}
// an invoice on credit: what was paid at once from the custody, the rest owed to the supplier, and when it falls due
const restTxt = (x) => tr("الباقي على حساب المورد") + ": " + money(onCredit(x)) + " " + tr("درهم");
function creditBox(x) {
  return `${cf(x, "paid", "المدفوع الآن من العهدة (درهم)", "number", 'placeholder="0"')}
    <label>${tr("تاريخ الاستحقاق")}<input id="cu-${x.id}-due" data-cu="${x.id}.due" type="date" value="${esc(dueOf(x))}"></label>
    <div class="full small muted" id="cu-${x.id}-rest">${esc(restTxt(x))}</div>`;
}
function cuPickHtml() {
  const x = S.cu[S.cuPick];
  if (!x) {
    S.cuPick = null;
    return "";
  }
  if (x.reading && S.cuPickNow !== x.id)
    return `<div class="sheet cusheet" role="dialog" aria-label="جارٍ القراءة"><div class="readwait"><div class="spin" aria-hidden="true"></div><h3>⏳ جارٍ قراءة الفاتورة…</h3>
    <p class="small muted" style="margin:0">إذا كانت فاتورة وقود عليها رقم لوحة مسجّل، تُسجَّل على السيارة تلقائياً.</p>
    <button class="ghost small" data-act="cupicknow">اختر الموقع يدوياً الآن</button></div></div>`;
  const c = cuCat(x.cat);
  const carFirst = c && c.t === "car";
  const sites = activeSites().sort((a, b) => (a.id === S.cuPre ? -1 : b.id === S.cuPre ? 1 : 0));
  const siteBtns = `<div class="cupk">${sites.map((s) => `<button class="pkbtn ${s.id === S.cuPre ? "star" : ""}" data-act="cupick" data-t="${esc(s.id)}">🏗️ <bdi class="u">${esc(s.name || "")}</bdi></button>`).join("")}</div>`;
  const carBtns = `<h4>🚗 السيارات</h4><div class="cupk">${carList()
    .map(
      (c) =>
        `<button class="pkbtn car" data-act="cupick" data-t="car:${esc(c.n)}"><bdi class="u">${esc(c.n)}</bdi>${c.pl ? `<small class="pl">${esc(c.pl)}</small>` : ""}</button>`,
    )
    .join("")}</div>`;
  return `<div class="sheet cusheet" role="dialog" aria-label="على حساب أيّ موقع؟">
   <div class="row" style="justify-content:space-between"><h3>${x.reading ? "⏳ جارٍ قراءة الفاتورة…" : `✓ ${esc(x.supplier || tr("تمت القراءة"))}${n(x.amount) ? ` · <span class="num">${money(x.amount)}</span>` : ""}`}</h3><button class="ghost" data-act="cupickx" aria-label="لاحقاً">لاحقاً</button></div>
   <h3 style="margin:4px 0 8px">على حساب أيّ موقع؟</h3>
   ${carFirst ? carBtns + `<h4>🏗️ المواقع</h4>` + siteBtns : siteBtns + carBtns}
   <div class="cupk"><button class="pkbtn gen" data-act="cupick" data-t="gen">🏢 عام (الشركة)</button></div></div>`;
}
function salaryBanner() {
  if (!isAdmin() || !S.cuLoaded) return "";
  const k = salaryDue();
  if (!k) return "";
  return `<div class="panel salbox"><div class="row" style="justify-content:space-between;align-items:center"><span><b>👔 ${tr("تذكير: مرتبات")} ${esc(monthName(k))}</b><br><span class="small muted">${tr("لم تُسجَّل بعد في العهدة.")}</span></span>
    ${staffActive().length ? `<button class="primary" data-act="paygoto" data-m="${k}">👔 ${tr("كشف المرتبات")}</button>` : `<button class="primary" data-act="cusalary" data-m="${k}">✍️ ${tr("سجّل المرتبات")}</button>`}</div></div>`;
}
function meBox() {
  return !cuMe
    ? `<div class="panel notice"><b>اكتب اسمك مرة واحدة</b><span class="small">ليظهر من صوّر كل فاتورة.</span><label>اسمك<input id="cu-me" data-cume="1" value="" placeholder="مثال: أحمد"></label></div>`
    : "";
}
function pdfNotice(tag) {
  return S.lastPdf === tag
    ? `<div class="notice small"><b>${window.__ios ? "✓ الملف جاهز." : "✓ تم حفظ الملف في التنزيلات."}</b> أرسله بزر «مشاركة»، أو من الواتساب: 📎 ثم «مستند».</div>${window.__lastFile ? `<div class="row">${navigator.canShare ? `<button class="primary big" data-act="sharefile">📤 مشاركة (واتساب…)</button>` : ""}<button class="big" data-act="dlagain">${window.__ios ? "📥 حفظ في الملفات / فتح" : "⬇️ تحميل مرة أخرى"}</button></div>` : ""}`
    : "";
}
const daysTxt = (d) =>
  lang === "en" ? `${d} ${d === 1 ? "day" : "days"}` : d === 1 ? "يوم واحد" : d === 2 ? "يومين" : d <= 10 ? `${d} أيام` : `${d} يوماً`;
const idleDays = () => Math.max(1, parseInt(S.settings.cuIdleDays, 10) || 3);
// the employee's own custody: what is with him, and how long without invoices
function cuMyBox() {
  if (!subDefault(cuMe)) return "";
  const bal = holderBal(cuMe),
    d = holderIdle(cuMe),
    late = bal > 0 && d >= idleDays();
  return `<div class="stat ${late ? "hl" : ""}" style="text-align:center;margin-top:8px"><span class="small muted">${bal < 0 ? tr("مستحق لك (لم يُحوَّل بعد)") : tr("رصيد عهدتك")}</span><b class="num" style="font-size:1.4rem;${bal < 0 ? "color:var(--bad)" : ""}">${money(Math.abs(bal))}</b> <span class="small">درهم</span>
   ${late ? `<span class="small"><b>⏳ ${tr("بدون فواتير منذ")} <span class="num">${daysTxt(d)}</span>.</b> ${tr("صوّر الفواتير من فضلك.")}</span>` : ""}</div>`;
}
function buyerView() {
  const mine = Object.values(S.cu)
    .filter((x) => isExp(x) && (!cuMe || x.by === cuMe))
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
    .slice(0, 12);
  return `<div class="top"><div class="brand"><span class="eyebrow u">${esc(coName())}</span><h1>🧾 فواتير المشتريات</h1></div><div class="row">${userChip()}<button class="lang ghost" data-act="lang"><bdi class="u">${lang === "en" ? "عربي" : "English"}</bdi></button></div></div>
  ${meBox()}
  ${cuMyBox()}
  <button class="primary buybig" data-act="cuscan" data-cam="1"><span>📷</span><b>صوّر الفاتورة</b></button>
  <div class="row" style="justify-content:center"><button class="ghost" data-act="cuscan">🖼️ من المعرض</button></div>
  <h2 style="margin-top:14px">آخر فواتيري</h2>
  ${
    mine.length
      ? `<div class="list">${mine
          .map((x) => {
            const miss = cuMissing(x);
            return `<div class="entry buyrow"><div class="full row" style="justify-content:space-between"><span><b><bdi>${esc(cuName(x))}</bdi></b> · <span class="num">${money(x.amount)}</span></span>${x.reading ? `<span class="chip ex">جارٍ القراءة…</span>` : x.rev ? `<span class="chip done">✓ ${tr("رُوجعت")}</span>` : x.ok ? `<span class="chip done">🔒 ${tr("محفوظة")}</span>` : !cuMineOpen(x) ? `<span class="chip done">🔒 ${tr("مقفلة")}</span>` : miss.length ? `<span class="chip bad">ناقصة</span>` : `<button class="primary small" data-act="cuok2" data-id="${x.id}">✓ ${tr("حفظ")}</button>`}</div>
    <div class="full small muted">${esc(cuTargetName(x))} · <span class="num">${esc(x.date || "")}</span>${!x.target ? ` · <button class="ghost small" data-act="cupickopen" data-id="${x.id}">اختر الموقع</button>` : ""}</div></div>`;
          })
          .join("")}</div>`
      : `<div class="empty">لم تصوّر فواتير بعد.</div>`
  }`;
}
function carPanel() {
  const R = carRange();
  const rows = carSpend(R.from, R.to);
  if (!rows.length) return "";
  const tot = rows.reduce((a, r) => ({ fuel: a.fuel + r.fuel, fix: a.fix + r.fix, other: a.other + r.other, total: a.total + r.total }), {
    fuel: 0,
    fix: 0,
    other: 0,
    total: 0,
  });
  const P = [
    ["this", "هذا الشهر"],
    ["last", "الشهر الماضي"],
    ["all", "الكل"],
    ["custom", "من … إلى"],
  ];
  return `<details class="panel carbox" ${S.carOpen ? "open" : ""}><summary style="cursor:pointer;font-weight:600" data-act="cucaropen">🚗 مصروف السيارات <span class="small muted">— ${esc(R.label)}</span></summary>
   <div class="seg pmseg">${P.map(([k, l]) => `<button aria-pressed="${(S.carP || "this") === k}" data-act="cucarp" data-k="${k}">${tr(l)}</button>`).join("")}</div>
   ${S.carP === "custom" ? `<div class="grid2"><label>${tr("من")}<input type="date" id="car-from" data-carr="from" value="${esc(S.carFrom || "")}"></label><label>${tr("إلى")}<input type="date" id="car-to" data-carr="to" value="${esc(S.carTo || "")}"></label></div>` : ""}
   <div class="tbl-wrap"><table><tr><th>${tr("السيارة")}</th><th>⛽ ${tr("وقود")}</th><th>🔧 ${tr("صيانة")}</th><th>${tr("أخرى")}</th><th>${tr("الإجمالي")}</th><th>${tr("فواتير")}</th></tr>
   ${rows.map((r) => `<tr><td><button class="ghost small carname" data-act="cucarshow" data-k="${esc(r.n)}">🚗 ${esc(r.n)}</button></td><td class="num">${money(r.fuel)}</td><td class="num">${money(r.fix)}</td><td class="num">${money(r.other)}</td><td class="num"><b>${money(r.total)}</b></td><td class="num">${r.count}</td></tr>`).join("")}
   <tr><th>${tr("الإجمالي")}</th><th class="num">${money(tot.fuel)}</th><th class="num">${money(tot.fix)}</th><th class="num">${money(tot.other)}</th><th class="num">${money(tot.total)}</th><th></th></tr></table></div>
   <p class="small muted" style="margin:0">${tr("اضغط اسم السيارة لعرض فواتيرها. تُحسب كل الفواتير المسجّلة على حساب السيارة، نقداً أو آجلاً.")}</p></details>`;
}
// what is left with each employee, their total, and all the custody money (yours + with the employees)
function empSum(c) {
  const HS = holders();
  if (!HS.length) return "";
  const rows = HS.map((h) => [h, Math.round(holderBal(h) * 100) / 100]);
  const tot = Math.round(rows.reduce((a, [, v]) => a + v, 0) * 100) / 100;
  return `<table class="vatsum empsum"><tbody>${rows.map(([h, v]) => `<tr><th>${tr("عهدة")} <bdi>${esc(h)}</bdi></th><td class="num ${v < 0 ? "neg" : ""}">${money(Math.abs(v))}${v < 0 ? ` <small>${tr("(مستحق له)")}</small>` : ""}</td></tr>`).join("")}
   <tr><th>${tr("مجموع ما مع الموظفين")}</th><td class="num"><b>${money(tot)}</b></td></tr>
   <tr class="diff"><th>${tr("إجمالي العهدة (معك + مع الموظفين)")}</th><td class="num">${money(Math.round((c.mainBal + tot) * 100) / 100)}</td></tr></tbody></table>`;
}
// the less-used parts of the custody page as one short list; a row opens its part right under the list
function cuSecList(HS) {
  const old = Object.values(S.cu).filter((x) => x.kind === "xfer" && !personOn(x)).length;
  let vb = "";
  try {
    const Q = vatQuarters(6),
      P = Q.find((q) => q.key === S.vatQ) || Q[1] || Q[0],
      d = vatData(P),
      k = (d.unchk || []).length + (d.miss || []).length;
    if (k) vb = `<span class="secb warn"><span class="num">${k}</span> ${tr("للمراجعة")}</span>`;
  } catch (e) {}
  const pend = HS.filter((h) => holderShort(h) > 0).length;
  const row = (k, ic, label, badge) =>
    `<button class="cusecrow ${S.cuSec === k ? "on" : ""}" data-act="cusec" data-k="${k}" aria-expanded="${S.cuSec === k}">${ico(ic)}<span class="sl">${label}</span>${badge || ""}<span class="sch">${ico("chev")}</span></button>`;
  return `<div class="cuseclist">
    <button class="cusecrow ${S.busy === "cust" ? "busy" : ""}" data-act="cupdf">${ico("filetext")}<span class="sl">${S.busy === "cust" ? tr("جارٍ التجهيز…") : tr("كشف العهدة للمدير")}</span><span class="secb">PDF</span><span class="sch">${ico("chev")}</span></button>
    ${isAdmin() ? row("vat", "tax", tr("تقرير الضريبة"), vb) : ""}
    ${isAdmin() ? row("acct", "filetext", tr("مراجعة المحاسب"), acctBadge()) : ""}
    ${row("car", "car", tr("مصروف السيارات"), "")}
    ${row("emp", "users", tr("عهد الموظفين"), pend ? `<span class="secb warn"><span class="num">${pend}</span> ${tr("مستحق")}</span>` : HS.length ? `<span class="secb"><span class="num">${HS.length}</span> ${tr("أشخاص")}</span>` : "")}
    ${old ? row("old", "history", tr("تحويلات عُهد قديمة"), `<span class="secb"><span class="num">${old}</span></span>`) : ""}
  </div>`;
}
function cuView() {
  const c = cuCalc();
  const last = cuLast();
  const all = Object.values(S.cu)
    .filter((x) => inPeriod(x, last, null))
    .sort((a, b) => (b.date || "").localeCompare(a.date || "") || (b.createdAt || 0) - (a.createdAt || 0));
  const pc = periodCalc(all, last ? n(last.bal) : 0);
  const HS = holders();
  if (S.cuH && S.cuH !== "main" && !HS.includes(S.cuH)) S.cuH = null;
  const F = [
    ["all", "الكل", (x) => x.kind !== "spay" && !(x.kind === "xfer" && !personOn(x))],
    ["miss", "للمراجعة", (x) => needsReview(x)],
    ...(cuEditor() ? [["rev", "لم أراجعها", (x) => unrev(x)]] : []),
    ["credit", "آجل", (x) => isExp(x) && x.pay === "credit"],
    ["dep", "التوريدات", (x) => x.kind === "dep"],
    ["sup", "الموردون", null],
  ];
  const cur = F.find((f) => f[0] === S.cuF) || F[0];
  let body;
  if (cur[0] === "sup") body = supView();
  else {
    const list = (
      S.vatShow
        ? Object.values(S.cu)
            .filter((x) => S.vatShow.has(x.id))
            .sort((a, b) => (a.date || "").localeCompare(b.date || ""))
        : S.cuCar
          ? Object.values(S.cu)
              .filter((x) => isExp(x) && x.target === "car:" + S.cuCar)
              .sort((a, b) => (b.date || "").localeCompare(a.date || ""))
          : all.filter(cur[2])
    ).filter((x) => !S.cuH || delta(x, S.cuH) !== 0 || (isExp(x) && holderOf(x) === S.cuH));
    // «الكل»: the last 7 days only, the rest of the period one tap away; the other tabs keep everything, however old
    let shown = list,
      head = "",
      more = "";
    if (cur[0] === "all" && !S.vatShow && !S.cuCar) {
      const from = new Date(Date.parse(today()) - 6 * 864e5).toISOString().slice(0, 10),
        wk = list.filter((x) => (x.date || "") >= from),
        old = list.length - wk.length,
        spent = r2p(wk.filter(isExp).reduce((a, x) => a + n(x.amount), 0));
      head = `<p class="small muted cuweek" style="margin:0 0 8px">${tr("آخر ٧ أيام")}: <b class="num">${wk.length}</b> ${tr("حركة")} · ${tr("مصروف")} <b class="num">${money(spent)}</b> ${tr("درهم")}</p>`;
      if (!S.cuOld) {
        shown = wk;
        if (old)
          more = `<button class="big" data-act="cuold" style="width:100%;margin-top:8px">⬇️ ${tr("عرض الأقدم")} (<span class="num">${old}</span> ${tr("حركة")})</button>`;
      } else if (old) more = `<button class="ghost" data-act="cuold" style="width:100%;margin-top:8px">⬆️ ${tr("آخر ٧ أيام فقط")}</button>`;
    }
    body = list.length
      ? head +
        (shown.length
          ? `<div class="list">${shown.map(cuCard).join("")}</div>`
          : `<div class="empty">${tr("لا حركة في آخر ٧ أيام.")}</div>`) +
        more
      : `<div class="empty">${cur[0] === "miss" ? "لا توجد فواتير تحتاج مراجعة. ✓" : "لا يوجد شيء هنا بعد في الفترة الحالية."}</div>`;
  }
  if (cur[0] === "rev") {
    const nr = all.filter(unrev).length;
    if (nr)
      body =
        `<div class="row" style="justify-content:space-between"><span class="small muted">${tr("الفواتير الجديدة التي لم تراجعها بعد. المراجعة للتأكيد فقط، والفواتير مخصومة من العهدة.")}</span><button class="primary" data-act="curevall">✓ ${tr("راجعت الكل")} (<span class="num">${nr}</span>)</button></div>` +
        body;
    else body = emptyHtml("check", tr("راجعت كل الفواتير"), "");
  }
  return (
    header("💼 " + tr("العهدة")) +
    meBox() +
    salaryBanner() +
    `
  <div class="panel"><div class="mini cumini">
    <div class="hl"><span class="small">${HS.length ? "رصيد العهدة الرئيسية" : "رصيد العهدة"}</span><b class="num">${money(c.mainBal)}</b></div>
    <div><span class="muted small">التوريدات${last ? " (الفترة)" : ""}</span><b class="num">${money(pc.dep)}</b></div>
    <div><span class="muted small">المصروف النقدي${last ? " (الفترة)" : ""}</span><b class="num">${money(pc.cash + pc.spCash)}</b></div>
    <div ${c.owed > 0 ? 'class="warn" data-act="cufilter" data-k="sup" role="button"' : ""}><span class="small">مستحق للموردين (آجل)</span><b class="num">${money(c.owed)}</b>${c.late > 0 ? `<span class="small neg">${tr("منها متأخر")} <span class="num">${money(c.late)}</span></span>` : ""}</div></div>
    ${empSum(c)}
    ${last ? `<p class="small muted" style="margin:8px 0 0">الرصيد المُرحَّل من إقفال <span class="num">${esc(last.date)}</span>: <b class="num">${money(last.bal)}</b> درهم</p>` : ""}
    ${
      c.isLow
        ? `<div class="notice small lowbox" style="margin-top:8px"><b>⚠️ ${c.mainBal < 0 ? "رصيد العهدة بالسالب" : "رصيد العهدة منخفض"}: <span class="num">${money(c.mainBal)}</span> درهم</b><span>الحد الأدنى المحدد <span class="num">${money(c.low)}</span> درهم. يحتاج توريداً جديداً من المدير العام.</span>
      <a class="btn primary" href="${esc(cuWa(S.settings.cuOwnerPhone, lowMsg(c)))}" target="_blank" rel="noopener">📲 أبلغ المدير العام على واتساب</a></div>`
        : ""
    }</div>
  <div class="cutiles">
    <button class="cutile" data-act="cuscan" data-cam="1"><span class="tic t-green">${ico("camera")}</span><span class="tt"><b>${tr("صوّر فاتورة")}</b><span class="small muted">${tr("ثم اختر الموقع")}</span></span></button>
    <button class="cutile" data-act="cuscan"><span class="tic t-blue">${ico("gallery")}</span><span class="tt"><b>${tr("من المعرض")}</b><span class="small muted">${tr("صورة أو PDF")}</span></span></button>
    <button class="cutile" data-act="cumanual"><span class="tic t-amber">${ico("pencil")}</span><span class="tt"><b>${tr("بدون فاتورة")}</b><span class="small muted">${tr("مصروف يدوي")}</span></span></button>
    <button class="cutile" data-act="cudep"><span class="tic t-purple">${ico("inbox")}</span><span class="tt"><b>${tr("إشعار توريد")}</b><span class="small muted">${tr("صورة التحويل")}</span></span></button></div>
  ${cuSecList(HS)}
  ${pdfNotice("cust")}
  ${
    S.cuSec === "old"
      ? (() => {
          const xs = Object.values(S.cu).filter((x) => x.kind === "xfer" && !personOn(x));
          if (!xs.length) return "";
          const tot = xs.reduce((a, x) => a + n(x.amount), 0);
          return `<div class="panel notice small dupbox"><b>${tr("تحويلات عُهد قديمة")}: <span class="num">${xs.length}</span> · <span class="num">${money(tot)}</span> ${tr("درهم")}</b>
     <span>${tr("تحويلات من قبل نظام عهد الموظفين الحالي. لا تؤثر على أي رصيد، ويمكنك حذفها نهائياً.")}</span>
     <div class="row"><button class="danger ${S.armed === "cuxferdel" ? "armed" : ""}" data-act="cuxferdel">${S.armed === "cuxferdel" ? tr("اضغط مرة أخرى لتأكيد الحذف") : "🗑️ " + tr("حذف التحويلات القديمة")}</button></div></div>`;
        })()
      : ""
  }
  ${S.cuSec === "vat" ? `<div class="cusecbody">${vatPanel()}</div>` : ""}
  ${S.cuSec === "acct" ? `<div class="cusecbody">${acctPanel()}</div>` : ""}
  ${S.cuSec === "car" ? `<div class="cusecbody">${carPanel()}</div>` : ""}
  ${
    S.cuSec === "emp"
      ? `<div class="panel"><h2>${tr("عهد الموظفين")}</h2>${
          HS.length
            ? `<div class="holders">${["main", ...HS]
                .map((h) => {
                  const bal = holderBal(h),
                    owe = h !== "main" && bal < 0;
                  const pend = Object.values(S.cu).filter((x) => needsXfer(x) && holderOf(x) === h);
                  return `<div class="hold ${S.cuH === h ? "on" : ""}"><button class="holdbtn" data-act="cuhold" data-h="${esc(h)}"><span>${esc(hName(h))}</span><b class="num ${owe ? "neg" : ""}">${money(owe ? -bal : bal)}</b><span class="small muted">${owe ? tr("مستحق له") : h === "main" ? tr("رصيدك") : tr("معه بدون فواتير")}</span>${h !== "main" && bal > 0 && holderIdle(h) > 0 ? `<span class="small ${holderIdle(h) >= idleDays() ? "neg" : "muted"}">${tr("منذ")} <span class="num">${daysTxt(holderIdle(h))}</span></span>` : ""}</button>
      ${h !== "main" ? `<div class="row"><button class="xs" data-act="cuxferpic" data-h="${esc(h)}">💸 ${tr("تحويل عهدة")}</button><button class="xs ghost" data-act="cuhpdf" data-h="${esc(h)}">📄 ${tr("كشف حساب")}</button></div>` : ""}
      ${pend.length ? `<button class="primary" data-act="cuxall" data-h="${esc(h)}">↔️ حوّلت له المستحق <span class="num">${money(holderShort(h))}</span></button>` : ""}</div>`;
                })
                .join("")}</div>
    <div class="row"><button data-act="cuxfer">↔️ تحويل من الرئيسية إلى عهدة شخص</button></div>`
            : `<p class="small muted" style="margin:0">${tr("لا يوجد موظف له عهدة بعد. اختر الموظفين من القائمة أدناه.")}</p>`
        }
    <details ${S.cuHoldSet ? "open" : ""}><summary style="cursor:pointer" data-act="cuholdsetopen">👥 ${tr("الموظفون الذين لهم عهدة")}</summary>
     <div class="list">${
       users()
         .filter((u) => u.name !== mainHolder())
         .map(
           (u) =>
             `<label class="dchk"><input type="checkbox" data-act="cuholdset" data-n="${esc(u.name)}" ${cuHolderList().includes(u.name) ? "checked" : ""}> <bdi>${esc(u.name)}</bdi></label>`,
         )
         .join("") || `<span class="small muted">${tr("لا يوجد مستخدمون آخرون")}</span>`
     }</div>
     <p class="small muted" style="margin:0">${tr("فواتير الموظف المختار تُخصم من عهدته، وتظهر في الكشف العام مع اسمه.")}</p>
     <label>${tr("التنبيه إذا بقي المبلغ مع الموظف بدون فواتير (أيام)")}<input type="number" inputmode="numeric" min="1" data-set="cuIdleDays" value="${esc(idleDays())}"></label></details></div>`
      : ""
  }
  ${S.cuCar ? `<p class="small" style="margin:0 0 6px">${tr("عرض فواتير")}: <b>🚗 ${esc(S.cuCar)}</b> <button class="ghost xs" data-act="cucarshow" data-k="">✕ إلغاء التصفية</button></p>` : ""}
  ${S.vatShow ? `<p class="small" style="margin:0 0 6px">${tr("عرض الفواتير التي لم تُسجَّل ضريبتها")} <button class="ghost xs" data-act="vatshowx">✕ إلغاء التصفية</button></p>` : ""}
  ${S.cuH ? `<p class="small" style="margin:0 0 6px">عرض حركات: <b>${esc(hName(S.cuH))}</b> <button class="ghost xs" data-act="cuhold" data-h="">✕ إلغاء التصفية</button></p>` : ""}
  <h2 class="cuh2">${tr("الحركات")}</h2>
  <div class="tabs" role="tablist">${F.map(([k, l, fn]) => `<button role="tab" aria-selected="${cur[0] === k}" data-act="cufilter" data-k="${k}">${l}${fn ? ` <span class="num">${all.filter(fn).length}</span>` : ""}</button>`).join("")}</div>
  ${body}
  ${closePanel()}
  ${cuSettings()}
  ${rangeSheet()}
  ${
    S.cuView
      ? (() => {
          const x = S.cu[S.cuView];
          return x && x.fileId
            ? `<div class="sheet cuviewer" role="dialog" aria-label="الصورة"><div class="row" style="justify-content:space-between"><b>${esc(x.supplier || "")}</b><button class="ghost" data-act="cuviewx" aria-label="إغلاق">✕</button></div><div class="cuimg"><img src="${blobUrl(x.fileId)}" alt="الصورة"></div></div>`
            : "";
        })()
      : ""
  }`
  );
}
const supDue = (o) =>
  o.rest <= 0.004
    ? `<span class="chip done">✓ ${tr("مسدّدة")}</span>`
    : o.due < today()
      ? `<span class="chip bad">${tr("متأخرة")} · ${tr("باقي")} <span class="num">${money(o.rest)}</span></span>`
      : `<span class="chip ex">${tr("باقي")} <span class="num">${money(o.rest)}</span> · ${tr("يستحق")} <span class="num">${esc(o.due)}</span></span>`;
function supView() {
  const sups = cuSuppliers();
  if (S.cuSup) {
    const s = sups.find((x) => x.key === S.cuSup);
    if (s) {
      const info = supInfo(s);
      const st = Object.fromEntries(s.open.map((o) => [o.x.id, o]));
      const rows = [
        ...s.inv.map((x) => ({ d: x.date, x, t: "inv" })),
        ...s.pay.filter((x) => !x.virt).map((x) => ({ d: x.date, x, t: "pay" })),
      ].sort((a, b) => (b.d || "").localeCompare(a.d || ""));
      return `<div class="panel"><div class="row" style="justify-content:space-between"><h2>🤝 <bdi class="u">${esc(s.name)}</bdi></h2><button class="ghost" data-act="cusupx">→ كل الموردين</button></div>
      ${info.trn ? `<p class="small muted" style="margin:0 0 6px">TRN <bdi dir="ltr" class="num">${esc(info.trn)}</bdi></p>` : ""}
      <div class="mini cumini"><div><span class="muted small">${tr("مشتريات هذه السنة")}</span><b class="num">${money(info.year)}</b></div><div><span class="muted small">فواتير آجلة (<span class="num">${s.inv.length}</span>)</span><b class="num">${money(s.invSum)}</b></div><div><span class="muted small">المسدّد</span><b class="num">${money(s.paySum)}</b></div><div class="hl"><span class="small">الرصيد المستحق</span><b class="num">${money(s.bal)}</b></div></div>
      ${s.late > 0 ? `<p class="small neg" style="margin:8px 0 0">⚠️ ${tr("متأخر عن موعده")}: <b class="num">${money(s.late)}</b> ${tr("درهم")}</p>` : s.next ? `<p class="small muted" style="margin:8px 0 0">${tr("أقرب استحقاق")}: <b class="num">${money(s.next.rest)}</b> ${tr("في")} <span class="num">${esc(s.next.due)}</span></p>` : ""}
      <div class="row" style="margin-top:10px"><button class="primary" data-act="cuspay" data-k="${esc(s.key)}">💳 تسجيل سداد</button><button class="${S.busy === "sup" ? "busy" : ""}" data-act="cusuppdf" data-k="${esc(s.key)}">📄 كشف حساب المورد</button></div>${pdfNotice("sup")}
      <p class="small muted" style="margin:6px 0 0">${tr("السداد يُغطّي أقدم الفواتير أولاً.")}</p></div>
      ${rows.length ? `<div class="list">${rows.map((r) => (r.t === "pay" ? cuCard(r.x) : `<div class="entry cuent cred"><div class="full row" style="justify-content:space-between"><span><span class="num">${esc(r.x.date || "")}</span> · ${esc(cuTargetName(r.x))}${r.x.invNo ? ` · ${tr("رقم")} <bdi dir="ltr">${esc(r.x.invNo)}</bdi>` : ""}</span><b class="num">${money(r.x.amount)}</b></div><div class="full small muted">${esc(r.x.desc || "")}${paidNow(r.x) > 0 ? `${r.x.desc ? " · " : ""}${tr("دُفع نقداً")} <span class="num">${money(paidNow(r.x))}</span>${holderOf(r.x) !== "main" ? " " + tr("من عهدة ") + esc(holderOf(r.x)) : ""}` : ""}</div><div class="full row">${st[r.x.id] ? supDue(st[r.x.id]) : ""}${cuThumb(r.x)}</div></div>`)).join("")}</div>` : `<div class="empty">لا توجد حركات لهذا المورد بعد.</div>`}`;
    }
    S.cuSup = null;
  }
  return `<div class="list">${sups.map((s) => `<button class="entry supbtn" data-act="cusup" data-k="${esc(s.key)}"><span class="row" style="justify-content:space-between;width:100%"><b>🤝 <bdi class="u">${esc(s.name)}</bdi></b><span>المستحق <b class="num">${money(s.bal)}</b></span></span><span class="small muted">فواتير <span class="num">${s.inv.length}</span> · مسدّد <span class="num">${money(s.paySum)}</span>${s.late > 0 ? ` · <span class="neg">${tr("متأخر")} <span class="num">${money(s.late)}</span></span>` : s.next ? ` · ${tr("يستحق")} <span class="num">${esc(s.next.due)}</span>` : ""}</span></button>`).join("")}</div>
   <p class="small muted">أي فاتورة من مورد في هذه القائمة تُحسب «آجل» تلقائياً. تعدّل القائمة من «إعدادات العهدة».</p>`;
}
function cuSettings() {
  const ownCats = S.settings.cuCatsX || [];
  return `<details class="panel" ${S.cuSetOpen ? "open" : ""}><summary style="cursor:pointer;font-weight:600" data-act="cusetopen">⚙️ إعدادات العهدة</summary>
   <h3>🚗 السيارات</h3><p class="small muted" style="margin:0">اكتب رقم اللوحة ليتعرّف البرنامج على السيارة تلقائياً من فاتورة الوقود.</p>
   <div class="list">${carList()
     .map(
       (c, i) =>
         `<div class="row" style="gap:6px;flex-wrap:nowrap"><input id="cu-car-${i}" data-cucar="${i}.n" value="${esc(c.n)}" style="flex:1;min-width:0" aria-label="اسم السيارة"><input id="cu-carpl-${i}" data-cucar="${i}.pl" value="${esc(c.pl)}" dir="ltr" placeholder="رقم اللوحة" style="width:120px" aria-label="رقم اللوحة"><button class="ghost xs" data-act="culistdel" data-l="cuCars" data-i="${i}" aria-label="حذف">✕</button></div>`,
     )
     .join("")}</div>
   <div class="row" style="flex-wrap:nowrap"><input id="cu-newcar" placeholder="اسم السيارة" style="flex:1;min-width:0"><input id="cu-newplate" placeholder="رقم اللوحة" dir="ltr" style="width:120px"><button data-act="culistadd" data-l="cuCars" data-in="cu-newcar">+ إضافة</button></div>
   <h3>💼 العهدة الرئيسية</h3><label>العهدة الرئيسية عند<select id="cu-mainh" data-set="cuMainHolder">${users()
     .map((u) => `<option value="${esc(u.id)}" ${mainHolderId() === u.id ? "selected" : ""}>${esc(u.name)}</option>`)
     .join("")}</select></label>
   <p class="small muted" style="margin:0">فواتير حامل العهدة الرئيسية تُخصم منها مباشرة، ولا تُعامل كعهدة خاصة.</p>
   <h3>⚠️ تنبيه الرصيد</h3><div class="grid2"><label>نبّهني إذا قلّ الرصيد عن (درهم)<input id="cu-low" data-set="cuLow" type="number" inputmode="decimal" value="${esc(S.settings.cuLow ?? 1000)}"></label>
   <label>واتساب المدير العام<input id="cu-ownph" data-set="cuOwnerPhone" dir="ltr" inputmode="tel" placeholder="9715xxxxxxxx" value="${esc(S.settings.cuOwnerPhone || "")}"></label></div>
   <h3>🤝 الموردون بالآجل</h3><div class="row">${cuCredit()
     .map(
       (c, i) =>
         `<span class="chip">${esc(c)} <button class="ghost xs" data-act="culistdel" data-l="cuCredit" data-i="${i}" aria-label="حذف">✕</button></span>`,
     )
     .join("")}</div>
   <div class="row"><input id="cu-newsup" placeholder="اسم المورد" style="flex:1"><button data-act="culistadd" data-l="cuCredit" data-in="cu-newsup">+ إضافة</button></div>
   <label>${tr("مدة الآجل المعتادة (أيام)")}<input type="number" inputmode="numeric" min="0" data-set="cuTerms" value="${esc(cuTermDays())}"></label>
   <h3>🏷️ البنود</h3>
   ${Object.entries(CTYPE)
     .map(
       ([t, tl]) =>
         `<p class="small muted" style="margin:6px 0 2px"><b>${tl}</b></p><div class="grid2">${cuCats()
           .filter((c) => c.t === t)
           .map(
             (c) =>
               `<div class="row" style="gap:4px;flex-wrap:nowrap"><input data-cucat="${esc(c.k)}" value="${esc(c.l)}" style="flex:1"><button class="ghost xs" data-act="cucatdel" data-k="${esc(c.k)}" aria-label="حذف">✕</button></div>`,
           )
           .join("")}</div>`,
     )
     .join("")}
   <div class="row"><input id="cu-newcat" placeholder="بند جديد" style="flex:1"><select id="cu-newcatt">${Object.entries(CTYPE)
     .map(([t, l]) => `<option value="${t}">${l}</option>`)
     .join("")}</select><button data-act="cucatadd">+ إضافة</button></div>
   ${(S.settings.cuCatHide || []).length ? `<button class="ghost small" data-act="cucatreset">إظهار البنود المحذوفة</button>` : ""}</details>`;
}

function buzzOk() {
  try {
    navigator.vibrate && navigator.vibrate([60, 40, 60]);
  } catch (e) {}
}
function cuWa(phone, text) {
  const d = String(phone || "")
    .replace(/\D/g, "")
    .replace(/^00/, "");
  return `https://wa.me/${d}?text=${encodeURIComponent(text)}`;
}
function lowMsg(c) {
  return [
    tr("💼 تنبيه العهدة"),
    tr("رصيد العهدة الحالي: ") + money(c.mainBal) + " " + tr("درهم"),
    tr("الحد الأدنى: ") + money(c.low) + " " + tr("درهم"),
    tr("نحتاج توريداً جديداً، من فضلك."),
    cuMe ? "— " + cuMe : "",
  ]
    .filter(Boolean)
    .join("\n");
}
function rangeSheet() {
  const r = S.cuRange;
  if (!r) return "";
  const now = new Date(),
    first = new Date(now.getFullYear(), now.getMonth(), 1),
    pf = new Date(now.getFullYear(), now.getMonth() - 1, 1),
    pl = new Date(now.getFullYear(), now.getMonth(), 0);
  const last = cuLast();
  const opt = (lbl, sub, f, t, extra = "") =>
    `<button class="repbtn" data-act="curangego" data-f="${f}" data-t="${t}" ${extra}><span class="qic">📅</span><span><b>${lbl}</b><br><span class="small muted">${sub}</span></span></button>`;
  return `<div class="sheet" role="dialog" aria-label="فترة الكشف"><div class="row" style="justify-content:space-between"><h3>📄 ${r.k === "sup" ? "كشف المورد" : "كشف العهدة"}: اختر الفترة</h3><button class="ghost" data-act="curangex" aria-label="إغلاق">✕</button></div>
   <div class="replist">${opt(tr("هذا الشهر"), `${fmtD(ldate(first))} — ${fmtD(ldate(now))}`, ldate(first), ldate(now))}${opt(tr("الشهر الماضي"), `${fmtD(ldate(pf))} — ${fmtD(ldate(pl))}`, ldate(pf), ldate(pl))}
   ${r.k === "cust" ? `<button class="repbtn" data-act="curangego" data-cur="1"><span class="qic">🔒</span><span><b>الفترة الحالية</b><br><span class="small muted">${last ? tr("منذ إقفال ") + fmtD(last.date) : tr("كل الحركات حتى اليوم")}</span></span></button>` : `<button class="repbtn" data-act="curangego" data-cur="1"><span class="qic">🗂️</span><span><b>كل الحركات</b><br><span class="small muted">من البداية حتى اليوم</span></span></button>`}</div>
   ${r.k === "cust" && holders().length ? `<label style="margin-top:8px">العهدة<select id="cu-rh">${[["all", "كل العُهد (الكشف الشامل)"], ["main", tr("💼 العهدة الرئيسية")], ...holders().map((h) => [h, "🧾 " + tr("عهدة ") + h])].map(([v, l]) => `<option value="${esc(v)}" ${S.cuRangeH === v ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></label>` : ""}
   <h4 style="margin:12px 0 6px">أو اختر التاريخين بنفسك</h4>
   <div class="grid2"><label>من تاريخ<input type="date" id="cu-rfrom" value="${esc(r.from || ldate(first))}"></label><label>إلى تاريخ<input type="date" id="cu-rto" value="${esc(r.to || ldate(now))}"></label></div>
   <button class="primary big" data-act="curangego" data-custom="1">إنشاء الكشف</button></div>`;
}
function closePanel() {
  const cl = cuCloses(),
    last = cl[cl.length - 1],
    cur = Object.values(S.cu).filter((x) => inPeriod(x, last, null)),
    rev = cur.filter(needsReview).length,
    k = "cuclose";
  return `<div class="panel"><h2>🔒 الإقفال الشهري</h2>
   <p class="small muted" style="margin:0">الفترة الحالية ${last ? `بدأت بعد إقفال <span class="num">${esc(last.date)}</span>` : "من البداية"} · <span class="num">${cur.length}</span> حركة. عند الإقفال تُحفظ الفترة في كشف خاص، ويُرحَّل الرصيد إلى الفترة الجديدة.</p>
   ${rev ? `<p class="small" style="margin:0;color:var(--bad)">⚠️ في الفترة <span class="num">${rev}</span> فاتورة للمراجعة. يُفضّل مراجعتها قبل الإقفال.</p>` : ""}
   <div class="row"><button class="${S.armed === k ? "danger armed" : ""}" data-act="cuclose" ${cur.length ? "" : "disabled"}>${S.armed === k ? "اضغط مرة أخرى لتأكيد الإقفال" : "🔒 إقفال الفترة الحالية"}</button></div>
   ${
     cl.length
       ? `<div class="list">${cl
           .slice()
           .reverse()
           .map(
             (
               x,
               ix,
             ) => `<div class="entry"><div class="full row" style="justify-content:space-between"><b>🔒 إقفال <span class="num">${esc(x.date)}</span></b><span class="small">الرصيد المُرحَّل <b class="num">${money(x.bal)}</b></span></div>
     <div class="full small muted">توريدات <span class="num">${money(x.dep)}</span> · مصروف نقدي <span class="num">${money(x.cash)}</span> · <span class="num">${x.count || 0}</span> حركة${x.by ? " · " + esc(x.by) : ""}</div>
     <div class="full row"><button data-act="cupdfc" data-id="${x.id}">📄 كشف الفترة</button>${ix === 0 ? `<button class="ghost danger ${S.armed === "cuun" + x.id ? "armed" : ""}" data-act="cuunclose" data-id="${x.id}">${S.armed === "cuun" + x.id ? "تأكيد إلغاء الإقفال" : "↩️ إلغاء الإقفال"}</button>` : ""}</div></div>`,
           )
           .join("")}</div>`
       : ""
   }</div>`;
}
function cuPurRow(p) {
  const c = cuCat(p.cat);
  return `<div class="entry cuent ${p.pay === "credit" ? "cred" : ""}"><div class="full row" style="justify-content:space-between"><span><b><bdi>${esc(p.supplier || tr("فاتورة"))}</bdi></b> · <span class="num">${money(p.amount)}</span> درهم</span><span class="chip ${p.pay === "credit" ? "ex" : "done"}">${p.pay === "credit" ? "آجل" : "نقداً"}</span></div>
  <div class="full small muted"><span class="num">${esc(p.date || "")}</span>${c ? " · " + esc(c.l) : ""}${p.desc ? " · " + esc(p.desc) : ""}</div>
  <div class="full row">${p.fileId && p.fileType === "image" ? `<button class="invbtn" data-act="viewdoc" data-k="pur" data-id="${p.id}" aria-label="فتح الفاتورة للمراجعة"><img class="inv" src="${blobUrl(p.fileId)}" alt="الفاتورة"><span>🔍 فتح للمراجعة</span></button>` : ""}<button class="ghost" data-act="cuopen">✏️ التعديل من صفحة العهدة</button></div></div>`;
}
