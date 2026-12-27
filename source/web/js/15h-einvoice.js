/* ---------- الفوترة الإلكترونية: ملف PINT AE (UBL 2.1) لكل فاتورة ضريبية وإشعار دائن (Dec 2026) ----------
   The file the accredited service provider (ASP) takes, validates and sends on. Built from the issued document as it is
   (it is locked), the company's details below and the client's card. Follows the PINT AE billing specification
   (urn:peppol:pint:billing-1@ae-1) and the Ministry of Finance list of mandatory fields; the ASP's validation is final. */
const EMI_CODE = {
  Dubai: "DXB",
  "Abu Dhabi": "AUH",
  Sharjah: "SHJ",
  Ajman: "AJM",
  "Umm Al Quwain": "UAQ",
  "Ras Al Khaimah": "RAK",
  Fujairah: "FUJ",
};
const CN_WHY = [
  ["DL8.61.1.C", "تغيّر المبلغ المتفق عليه (خصم، تعديل سعر)"],
  ["DL8.61.1.D", "إرجاع البضاعة أو الخدمة كلياً أو جزئياً"],
  ["DL8.61.1.A", "إلغاء التوريد"],
  ["DL8.61.1.E", "ضريبة احتُسبت بالخطأ"],
  ["DL8.61.1.B", "تغيّر المعاملة الضريبية لتغيّر طبيعة التوريد"],
];
const PAYC = [
  ["30", "Credit transfer", "تحويل بنكي"],
  ["20", "Cheque", "شيك"],
  ["10", "In cash", "نقداً"],
];
const ibanOf = (t) =>
  String(t || "")
    .replace(/\s/g, "")
    .toUpperCase();
const ibanOk = (t) => /^AE\d{21}$/.test(ibanOf(t));
const digitsOf = (t) => String(t || "").replace(/\D/g, "");
const trnFull = (t) => /^1\d{12}03$/.test(digitsOf(t));
// the Peppol address in the UAE is the 10-digit TIN: the first 10 digits of the TRN unless typed in
const tinOf = (trn, own) => (/^1\d{9}$/.test(digitsOf(own)) ? digitsOf(own) : trnFull(trn) ? digitsOf(trn).slice(0, 10) : "");
function einvSeller() {
  const st = S.settings;
  return {
    name: st.legalName || st.companyEn || "",
    trn: digitsOf(st.trn),
    tin: tinOf(st.trn, st.einvTin),
    licNo: String(st.einvLicNo || "").trim(),
    licAuth: String(st.einvLicAuth || "").trim(),
    street: String(st.einvStreet || st.address || "").trim(),
    city: String(st.einvCity || "").trim() || (EMI_CODE[st.einvEmirate || "Dubai"] ? st.einvEmirate || "Dubai" : ""),
    emi: EMI_CODE[st.einvEmirate || "Dubai"] || "",
    phone: String(st.phone || "").trim(),
    email: String(st.email || "").trim(),
  };
}
function einvBuyer(d) {
  const c = docClient(d) || {};
  const trn = d.hasTrn && d.toTrn ? digitsOf(d.toTrn) : digitsOf(c.trn);
  return {
    c,
    name: String(d.to || c.name || "").trim(),
    trn: trnFull(trn) ? trn : "",
    tin: trnFull(trn) ? trn.slice(0, 10) : "",
    regType: c.regType || "TL",
    regNo: String(c.regNo || "").trim(),
    regAuth: String(c.regAuth || "").trim(),
    street: String(c.addr || "").trim(),
    city: String(c.city || c.emirate || "").trim(),
    emi: EMI_CODE[c.emirate] || "",
    phone: String(c.phone || "").trim(),
    email: String(c.email || "").trim(),
  };
}
const einvDue = (d) =>
  ldate(new Date(Date.parse((d.invoiceDate || today()) + "T12:00:00") + Math.max(0, Math.round(n(S.settings.einvTerms ?? 30))) * 864e5));
// what is still missing before the file can be made: each item says where to fix it
function einvMissing(d) {
  const m = [],
    s = einvSeller(),
    b = einvBuyer(d),
    c = docCalc(d);
  if (!isInv(d) && !isCn(d)) m.push(tr("المستند غير صادر أو ملغى"));
  if (n(d.vat) !== 5 || !(c.vat > 0)) m.push(tr("الملف الإلكتروني الآن للفواتير بضريبة 5% فقط"));
  if (!s.name) m.push(tr("الشركة: الاسم القانوني"));
  if (!trnFull(s.trn)) m.push(tr("الشركة: الرقم الضريبي (15 رقماً، يبدأ بـ 1 وينتهي بـ 03)"));
  if (!s.tin) m.push(tr("الشركة: رقم TIN (10 أرقام)"));
  if (!s.licNo || !s.licAuth) m.push(tr("الشركة: رقم الرخصة التجارية وجهة إصدارها"));
  if (!s.street || !s.emi) m.push(tr("الشركة: العنوان والإمارة"));
  if (String(S.settings.einvPay || "30") === "30" && !ibanOk(S.settings.einvIban))
    m.push(tr("الشركة: رقم الآيبان (IBAN) لاستلام التحويلات"));
  if (!b.c.id) m.push(tr("اربط الفاتورة بعميل من قائمة العملاء (من موقعه)"));
  else {
    if (!b.trn && !b.regNo) m.push(tr("العميل: الرقم الضريبي، أو رقم الرخصة أو الهوية إن لم يكن مسجلاً للضريبة"));
    if (!b.street || !b.emi) m.push(tr("العميل: العنوان والإمارة"));
  }
  if (!b.name) m.push(tr("اسم العميل"));
  return m;
}
const xe = (t) =>
  String(t ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
const a2 = (v) => (Math.round(n(v) * 100) / 100).toFixed(2);
// a stable UUID for one document (made from its id, so the same file comes out every time)
async function einvUuid(id) {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-1", new TextEncoder().encode("aseel-einvoice:" + id)));
  h[6] = (h[6] & 0x0f) | 0x50;
  h[8] = (h[8] & 0x3f) | 0x80;
  const x = [...h.slice(0, 16)].map((v) => v.toString(16).padStart(2, "0")).join("");
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20, 32)}`;
}
function einvParty(tag, p, seller) {
  const addr = `<cac:PostalAddress><cbc:StreetName>${xe(p.street)}</cbc:StreetName><cbc:CityName>${xe(p.city)}</cbc:CityName><cbc:CountrySubentity>${p.emi}</cbc:CountrySubentity><cac:Country><cbc:IdentificationCode>AE</cbc:IdentificationCode></cac:Country></cac:PostalAddress>`;
  const tax = p.trn
    ? `<cac:PartyTaxScheme><cbc:CompanyID>${p.trn}</cbc:CompanyID><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:PartyTaxScheme>`
    : "";
  const reg = seller
    ? `<cbc:CompanyID schemeAgencyID="TL" schemeAgencyName="${xe(p.licAuth)}">${xe(p.licNo)}</cbc:CompanyID>`
    : p.regNo
      ? `<cbc:CompanyID schemeAgencyID="${xe(p.regType)}"${p.regType === "TL" && p.regAuth ? ` schemeAgencyName="${xe(p.regAuth)}"` : ""}>${xe(p.regNo)}</cbc:CompanyID>`
      : "";
  const ident = !seller && !p.trn && p.regNo ? `<cac:PartyIdentification><cbc:ID>${xe(p.regNo)}</cbc:ID></cac:PartyIdentification>` : "";
  // a buyer not on e-invoicing yet (no TIN) takes the address set for that case
  const ep = `<cbc:EndpointID schemeID="0235">${p.tin || "9900000098"}</cbc:EndpointID>`;
  const contact =
    p.phone || p.email
      ? `<cac:Contact>${p.phone ? `<cbc:Telephone>${xe(p.phone)}</cbc:Telephone>` : ""}${p.email ? `<cbc:ElectronicMail>${xe(p.email)}</cbc:ElectronicMail>` : ""}</cac:Contact>`
      : "";
  return `<cac:${tag}><cac:Party>${ep}${ident}${addr}${tax}<cac:PartyLegalEntity><cbc:RegistrationName>${xe(p.name)}</cbc:RegistrationName>${reg}</cac:PartyLegalEntity>${contact}</cac:Party></cac:${tag}>`;
}
async function einvXml(d) {
  const cn = d.kind === "cn",
    c = docCalc(d),
    rate = n(d.vat),
    s = einvSeller(),
    b = einvBuyer(d),
    A = (v) => `currencyID="AED">${a2(v)}`;
  const L = (d.lines || []).filter((l) => String(l.desc || "").trim() || n(l.amount));
  // each line's VAT; the last takes the cents so the lines add up to the document's VAT
  let left = c.vat;
  const lines = L.map((l, i) => {
    const amt = Math.round(n(l.amount) * 100) / 100,
      v = i === L.length - 1 ? Math.round(left * 100) / 100 : Math.round(amt * rate) / 100;
    left -= v;
    return { i: i + 1, amt, v, desc: String(l.desc || "").trim() || (cn ? "Credit" : "Invoice") };
  });
  const pay = PAYC.find((p) => p[0] === String(S.settings.einvPay || "30")) || PAYC[0];
  const due = einvDue(d),
    payable = cn ? c.total : docTotal(d),
    prepaid = !cn && d.deduct ? c.received : 0;
  const lineXml = lines
    .map((l) => {
      const q = l.amt < 0 ? -1 : 1,
        p = Math.abs(l.amt);
      const T = cn ? "CreditNoteLine" : "InvoiceLine",
        Q = cn ? "CreditedQuantity" : "InvoicedQuantity";
      return `<cac:${T}><cbc:ID>${l.i}</cbc:ID><cbc:${Q} unitCode="C62">${q}</cbc:${Q}><cbc:LineExtensionAmount ${A(l.amt)}</cbc:LineExtensionAmount><cac:Item><cbc:Description>${xe(l.desc)}</cbc:Description><cbc:Name>${xe(l.desc.split("\n")[0].slice(0, 100))}</cbc:Name><cac:ClassifiedTaxCategory><cbc:ID>S</cbc:ID><cbc:Percent>${rate}</cbc:Percent><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:ClassifiedTaxCategory></cac:Item><cac:Price><cbc:PriceAmount ${A(p)}</cbc:PriceAmount><cbc:BaseQuantity unitCode="C62">1</cbc:BaseQuantity><cac:AllowanceCharge><cbc:ChargeIndicator>false</cbc:ChargeIndicator><cbc:Amount ${A(0)}</cbc:Amount><cbc:BaseAmount ${A(p)}</cbc:BaseAmount></cac:AllowanceCharge></cac:Price><cac:ItemPriceExtension><cbc:Amount ${A(l.amt + l.v)}</cbc:Amount><cac:TaxTotal><cbc:TaxAmount ${A(l.v)}</cbc:TaxAmount></cac:TaxTotal></cac:ItemPriceExtension></cac:${T}>`;
    })
    .join("");
  const root = cn ? "CreditNote" : "Invoice";
  const head = [
    `<cbc:CustomizationID>urn:peppol:pint:billing-1@ae-1</cbc:CustomizationID>`,
    `<cbc:ProfileID>urn:peppol:bis:billing</cbc:ProfileID>`,
    `<cbc:ProfileExecutionID>00000000</cbc:ProfileExecutionID>`,
    `<cbc:ID>${xe(d.no)}</cbc:ID>`,
    `<cbc:UUID>${await einvUuid(d.id)}</cbc:UUID>`,
    `<cbc:IssueDate>${xe(d.invoiceDate)}</cbc:IssueDate>`,
    cn ? "" : `<cbc:DueDate>${due}</cbc:DueDate>`,
    cn ? `<cbc:CreditNoteTypeCode>381</cbc:CreditNoteTypeCode>` : `<cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode>`,
    d.project ? `<cbc:Note>${xe("Project: " + d.project)}</cbc:Note>` : "",
    `<cbc:DocumentCurrencyCode>AED</cbc:DocumentCurrencyCode>`,
    cn
      ? `<cac:DiscrepancyResponse><cbc:ResponseCode>${xe(d.reasonCode || "DL8.61.1.C")}</cbc:ResponseCode><cbc:Description>${xe(d.reason || "")}</cbc:Description></cac:DiscrepancyResponse><cac:BillingReference><cac:InvoiceDocumentReference><cbc:ID>${xe(d.refNo)}</cbc:ID>${d.refDate ? `<cbc:IssueDate>${xe(d.refDate)}</cbc:IssueDate>` : ""}</cac:InvoiceDocumentReference></cac:BillingReference>`
      : "",
    `<cac:AdditionalDocumentReference><cbc:ID>BTAE-20</cbc:ID><cbc:DocumentTypeCode>aedtotal-incl-vat</cbc:DocumentTypeCode><cbc:DocumentDescription>${a2(c.total)}</cbc:DocumentDescription></cac:AdditionalDocumentReference>`,
    einvParty("AccountingSupplierParty", s, true),
    einvParty("AccountingCustomerParty", b, false),
    `<cac:PaymentMeans><cbc:PaymentMeansCode name="${pay[1]}">${pay[0]}</cbc:PaymentMeansCode>${cn ? `<cbc:PaymentDueDate>${xe(d.invoiceDate)}</cbc:PaymentDueDate>` : ""}<cbc:PaymentID>${xe(d.no)}</cbc:PaymentID>${pay[0] === "30" ? `<cac:PayeeFinancialAccount><cbc:ID>${xe(ibanOf(S.settings.einvIban))}</cbc:ID><cbc:Name>${xe(s.name)}</cbc:Name></cac:PayeeFinancialAccount>` : ""}</cac:PaymentMeans>`,
    `<cac:TaxTotal><cbc:TaxAmount ${A(c.vat)}</cbc:TaxAmount><cac:TaxSubtotal><cbc:TaxableAmount ${A(c.sub)}</cbc:TaxableAmount><cbc:TaxAmount ${A(c.vat)}</cbc:TaxAmount><cac:TaxCategory><cbc:ID>S</cbc:ID><cbc:Percent>${rate}</cbc:Percent><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:TaxCategory></cac:TaxSubtotal></cac:TaxTotal>`,
    `<cac:LegalMonetaryTotal><cbc:LineExtensionAmount ${A(c.sub)}</cbc:LineExtensionAmount><cbc:TaxExclusiveAmount ${A(c.sub)}</cbc:TaxExclusiveAmount><cbc:TaxInclusiveAmount ${A(c.total)}</cbc:TaxInclusiveAmount><cbc:AllowanceTotalAmount ${A(0)}</cbc:AllowanceTotalAmount><cbc:ChargeTotalAmount ${A(0)}</cbc:ChargeTotalAmount>${prepaid ? `<cbc:PrepaidAmount ${A(prepaid)}</cbc:PrepaidAmount>` : ""}<cbc:PayableAmount ${A(payable)}</cbc:PayableAmount></cac:LegalMonetaryTotal>`,
    lineXml,
  ].join("");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<${root} xmlns="urn:oasis:names:specification:ubl:schema:xsd:${root}-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">${head}</${root}>\n`;
}
// the box under an issued invoice: the button, or what is missing first
function einvBox(d) {
  if (d.kind === "rv" || !docLocked(d) || d.status === "void") return "";
  const miss = einvMissing(d);
  return `<div class="panel einv" style="margin:10px 0 0"><h3 style="margin-top:0">⚡ ${tr("الفاتورة الإلكترونية")}</h3>${
    miss.length
      ? `<p class="small" style="margin:0">${tr("قبل تجهيز الملف أكمل")}:</p><ul class="small einvmiss" style="margin:4px 0">${miss.map((x) => `<li>${esc(x)}</li>`).join("")}</ul><p class="small muted" style="margin:0">${tr("بيانات الشركة في «المستندات» ← «بيانات الفوترة الإلكترونية»، وبيانات العميل في «العملاء».")}</p>`
      : `<button class="big ${S.busy === "xml" ? "busy" : ""}" data-act="docxml">⬇️ ${tr("ملف PINT AE (XML) للمزوّد")}</button><p class="small muted" style="margin:6px 0 0">${tr("يُرسل هذا الملف للمزوّد المعتمد (ASP) عند التعاقد معه؛ المزوّد يتحقق منه ويرسله للعميل والهيئة.")}</p>`
  }</div>`;
}
function einvPanel() {
  if (!isAdmin()) return "";
  const st = S.settings,
    sl = einvSeller();
  const f = (k, l, o = {}) =>
    `<label${o.full ? ' class="full"' : ""}>${l}<input data-set="${k}" dir="ltr" ${o.mode ? `inputmode="${o.mode}"` : ""} value="${esc(st[k] ?? o.def ?? "")}" placeholder="${esc(o.ph || "")}"></label>`;
  const ok = (v) => (v ? "✓" : "✗");
  return `<details class="panel" ${S.einvOpen ? "open" : ""}><summary style="cursor:pointer;font-weight:600" data-act="einvopen">⚡ ${tr("بيانات الفوترة الإلكترونية")}</summary>
   <p class="small muted" style="margin:0">${tr("تُكتب مرة واحدة، وتدخل في ملف كل فاتورة. الاسم القانوني والرقم الضريبي من ترويسة الشركة في الإعدادات.")}</p>
   <p class="small" style="margin:6px 0">${ok(sl.name)} ${esc(sl.name || tr("الاسم القانوني"))} · ${ok(trnFull(sl.trn))} TRN <bdi dir="ltr">${esc(sl.trn)}</bdi> · ${ok(sl.tin)} TIN <bdi dir="ltr">${esc(sl.tin)}</bdi></p>
   <div class="grid2">${f("einvTin", "TIN", { mode: "numeric", ph: tinOf(st.trn) || "1XXXXXXXXX" })}
    ${f("einvLicNo", tr("رقم الرخصة التجارية"))}${f("einvLicAuth", tr("جهة إصدار الرخصة"), { ph: "Dubai Economy and Tourism" })}
    ${f("einvStreet", tr("العنوان (الشارع والمنطقة)"), { full: 1, def: st.address || "" })}${f("einvCity", tr("المدينة"), { ph: "Dubai" })}
    <label>${tr("الإمارة")}<select data-set="einvEmirate">${EMIRATES.map((e) => `<option ${(st.einvEmirate || "Dubai") === e ? "selected" : ""}>${e}</option>`).join("")}</select></label>
    <label>${tr("طريقة الدفع المعتادة")}<select data-set="einvPay">${PAYC.map((p) => `<option value="${p[0]}" ${String(st.einvPay || "30") === p[0] ? "selected" : ""}>${tr(p[2])}</option>`).join("")}</select></label>
    ${f("einvTerms", tr("مدة السداد (أيام بعد الفاتورة)"), { mode: "numeric", def: "30" })}
    ${String(st.einvPay || "30") === "30" ? f("einvIban", tr("آيبان الشركة (IBAN) لاستلام التحويلات"), { full: 1, ph: "AE00 0000 0000 0000 0000 000" }) : ""}</div></details>`;
}
app.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-act]");
  if (!b) return;
  if (b.dataset.act === "einvopen") {
    e.preventDefault();
    S.einvOpen = !S.einvOpen;
    render();
    return;
  }
  if (b.dataset.act !== "docxml" || S.busy) return;
  const d = S.docEd;
  if (!d || einvMissing(d).length) return;
  S.busy = "xml";
  render();
  try {
    const xml = await einvXml(d);
    if (!downloads) throw new Error(tr("الحفظ غير متاح في هذا العرض"));
    await downloads.save({
      filename: `${d.no} PINT-AE.xml`.replace(/[\\/:*?"<>|]/g, "-"),
      data: new Blob([xml], { type: "application/xml" }),
    });
    toast(tr("✓ تم حفظ ملف الفاتورة الإلكترونية"));
  } catch (err) {
    if (!(err && err.code === "declined")) toast(tr("تعذر تجهيز الملف: ") + ((err && err.message) || ""));
  }
  S.busy = false;
  render();
});
