// E-invoicing (Dec 2026): a PINT AE file (UBL 2.1) for each issued tax invoice and credit note, made from the locked
// document, the company's e-invoicing details and the client's card. Checked here: what is missing is listed first;
// the file is well formed, in the specification's element order, with the mandatory fields and totals that add up.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { openApp, libRoutes } = require("../support/app");

// the order of ubl:Invoice's children in the PINT AE syntax (docs.peppol.eu/poac/ae/pint-ae/trn-invoice/syntax/ubl-Invoice)
const ORDER = ["CustomizationID", "ProfileID", "ProfileExecutionID", "ID", "UUID", "IssueDate", "IssueTime", "DueDate", "InvoiceTypeCode", "CreditNoteTypeCode", "Note",
  "TaxPointDate", "DocumentCurrencyCode", "TaxCurrencyCode", "AccountingCost", "BuyerReference", "InvoicePeriod", "DiscrepancyResponse", "OrderReference", "BillingReference",
  "DespatchDocumentReference", "ReceiptDocumentReference", "StatementDocumentReference", "OriginatorDocumentReference", "ContractDocumentReference",
  "AdditionalDocumentReference", "ProjectReference", "AccountingSupplierParty", "AccountingCustomerParty", "PayeeParty", "BuyerCustomerParty", "SellerSupplierParty",
  "TaxRepresentativeParty", "Delivery", "PaymentMeans", "PaymentTerms", "AllowanceCharge", "TaxExchangeRate", "TaxTotal", "LegalMonetaryTotal", "InvoiceLine", "CreditNoteLine"];

const seed = () => { setTimeout(() => { const D = window.__mockDB(); const st = D.settings.company.data;
  Object.assign(st, { einvIban: "AE07 0331 2345 6789 0123 456", einvLicNo: "123456", einvLicAuth: "Dubai Economy and Tourism", einvCity: "Dubai", einvEmirate: "Dubai",
    clients: [{ id: "c1", name: "Gulf Star Contracting LLC", trn: "100222333400003", addr: "Al Quoz 3, Street 12", emirate: "Dubai", regType: "TL", regNo: "778899", regAuth: "Dubai Economy and Tourism" }] });
}, 0); };

async function issueOnSite(app, amount) {
  const { page } = app;
  await app.eval(() => { const s = __T.S.sites.s1; s.clientId = "c1"; s.location = "Al Barsha Villa"; __T.save(s); });
  await page.click('.bnav [data-act="docsopen"]');
  await page.click('[data-act="doctab"][data-k="tax"]'); await page.click('[data-act="docnew"]');
  await page.selectOption("[data-dsite]", "s1");
  await page.fill('[data-dl="0"][data-lf="desc"]', "First Payment - 40% of 85,000.00");
  await page.fill('[data-dl="0"][data-lf="amount"]', String(amount));
  await Promise.all([page.waitForEvent("download"), page.click('[data-act="docissue"]')]);
}
const parse = (app, xml) => app.page.evaluate((x) => {
  const d = new DOMParser().parseFromString(x, "application/xml");
  if (d.querySelector("parsererror")) return { err: d.querySelector("parsererror").textContent };
  const r = d.documentElement, kids = [...r.children].map((c) => c.localName);
  const t = (path) => { let n = r; for (const p of path.split("/")) { n = n && [...n.children].find((c) => c.localName === p); } return n ? n.textContent : null; };
  const at = (path, a) => { let n = r; for (const p of path.split("/")) { n = n && [...n.children].find((c) => c.localName === p); } return n ? n.getAttribute(a) : null; };
  return { root: r.localName, ns: r.namespaceURI, kids, t: Object.fromEntries([
    "CustomizationID", "ProfileID", "ProfileExecutionID", "ID", "UUID", "IssueDate", "DueDate", "InvoiceTypeCode", "CreditNoteTypeCode", "DocumentCurrencyCode",
    "AccountingSupplierParty/Party/EndpointID", "AccountingSupplierParty/Party/PartyTaxScheme/CompanyID", "AccountingSupplierParty/Party/PartyLegalEntity/RegistrationName",
    "AccountingSupplierParty/Party/PartyLegalEntity/CompanyID", "AccountingSupplierParty/Party/PostalAddress/CountrySubentity",
    "AccountingCustomerParty/Party/EndpointID", "AccountingCustomerParty/Party/PartyTaxScheme/CompanyID", "AccountingCustomerParty/Party/PartyLegalEntity/RegistrationName",
    "AccountingCustomerParty/Party/PostalAddress/StreetName", "AccountingCustomerParty/Party/PostalAddress/CountrySubentity",
    "PaymentMeans/PaymentMeansCode", "TaxTotal/TaxAmount", "TaxTotal/TaxSubtotal/TaxableAmount", "TaxTotal/TaxSubtotal/TaxCategory/ID", "TaxTotal/TaxSubtotal/TaxCategory/Percent",
    "LegalMonetaryTotal/LineExtensionAmount", "LegalMonetaryTotal/TaxExclusiveAmount", "LegalMonetaryTotal/TaxInclusiveAmount", "LegalMonetaryTotal/PayableAmount",
    "BillingReference/InvoiceDocumentReference/ID", "DiscrepancyResponse/ResponseCode",
  ].map((p) => [p, t(p)])), schemeEp: at("AccountingSupplierParty/Party/EndpointID", "schemeID"), lic: at("AccountingSupplierParty/Party/PartyLegalEntity/CompanyID", "schemeAgencyID"),
  lines: [...r.children].filter((c) => /Line$/.test(c.localName)).map((l) => {
    const g = (p) => { let n = l; for (const s of p.split("/")) n = n && [...n.children].find((c) => c.localName === s); return n ? n.textContent : null; };
    return [g("ID"), g("InvoicedQuantity") || g("CreditedQuantity"), g("LineExtensionAmount"), g("Item/Name"), g("Item/ClassifiedTaxCategory/ID"), g("Price/PriceAmount"), g("Price/AllowanceCharge/BaseAmount"), g("ItemPriceExtension/Amount"), g("ItemPriceExtension/TaxTotal/TaxAmount")];
  }) };
}, xml);
const inOrder = (kids) => kids.every((k, i) => i === 0 || ORDER.indexOf(kids[i - 1]) <= ORDER.indexOf(k)) && kids.every((k) => ORDER.includes(k));

test("what is missing is listed before the file can be made", async (t) => {
  const app = await openApp({ routes: libRoutes }); t.after(() => app.close()); const { page } = app;
  await app.login("هشام", "1234");
  await page.click('.bnav [data-act="docsopen"]');
  await page.click('[data-act="doctab"][data-k="tax"]'); await page.click('[data-act="docnew"]');
  await page.fill('[data-dx="to"]', "Walk-in Client");
  await page.fill('[data-dl="0"][data-lf="amount"]', "1000");
  await Promise.all([page.waitForEvent("download"), page.click('[data-act="docissue"]')]);
  const txt = await app.text();
  assert.match(txt, /قبل تجهيز الملف أكمل/);
  assert.match(txt, /رقم الرخصة التجارية وجهة إصدارها/);
  assert.match(txt, /اربط الفاتورة بعميل/);
  assert.equal(await page.locator('[data-act="docxml"]').count(), 0);
  assert.deepEqual(app.errors, []);
});

test("a tax invoice and its credit note as PINT AE files", async (t) => {
  const app = await openApp({ routes: libRoutes, init: seed }); t.after(() => app.close()); const { page } = app;
  await app.login("هشام", "1234");
  await issueOnSite(app, "32380.95");
  assert.equal(await page.locator('[data-act="docxml"]').count(), 1, "nothing missing: the button");
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click('[data-act="docxml"]')]);
  assert.match(dl.suggestedFilename(), /PINT-AE\.xml$/);
  const x = await parse(app, fs.readFileSync(await dl.path(), "utf8"));
  assert.equal(x.err, undefined);
  assert.equal(x.root, "Invoice"); assert.equal(x.ns, "urn:oasis:names:specification:ubl:schema:xsd:Invoice-2");
  assert.ok(inOrder(x.kids), "elements in the specification's order: " + x.kids.join(","));
  const T = x.t;
  assert.equal(T.CustomizationID, "urn:peppol:pint:billing-1@ae-1"); assert.equal(T.ProfileID, "urn:peppol:bis:billing");
  assert.equal(T.ProfileExecutionID, "00000000"); assert.equal(T.InvoiceTypeCode, "380"); assert.equal(T.DocumentCurrencyCode, "AED");
  assert.match(T.UUID, /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.ok(T.DueDate > T.IssueDate, "a due date after the issue date");
  assert.equal(x.schemeEp, "0235");
  assert.equal(T["AccountingSupplierParty/Party/EndpointID"], "1004318448", "the company's TIN: the first 10 digits of its TRN");
  assert.equal(T["AccountingSupplierParty/Party/PartyTaxScheme/CompanyID"], "100431844800003");
  assert.equal(T["AccountingSupplierParty/Party/PartyLegalEntity/CompanyID"], "123456"); assert.equal(x.lic, "TL");
  assert.equal(T["AccountingSupplierParty/Party/PostalAddress/CountrySubentity"], "DXB");
  assert.equal(T["AccountingCustomerParty/Party/EndpointID"], "1002223334");
  assert.equal(T["AccountingCustomerParty/Party/PartyTaxScheme/CompanyID"], "100222333400003");
  assert.equal(T["AccountingCustomerParty/Party/PartyLegalEntity/RegistrationName"], "Gulf Star Contracting LLC");
  assert.equal(T["AccountingCustomerParty/Party/PostalAddress/StreetName"], "Al Quoz 3, Street 12");
  assert.equal(T["PaymentMeans/PaymentMeansCode"], "30");
  assert.deepEqual([T["TaxTotal/TaxSubtotal/TaxCategory/ID"], T["TaxTotal/TaxSubtotal/TaxCategory/Percent"]], ["S", "5"]);
  assert.deepEqual([T["LegalMonetaryTotal/LineExtensionAmount"], T["LegalMonetaryTotal/TaxExclusiveAmount"], T["TaxTotal/TaxAmount"], T["LegalMonetaryTotal/TaxInclusiveAmount"], T["LegalMonetaryTotal/PayableAmount"]],
    ["32380.95", "32380.95", "1619.05", "34000.00", "34000.00"]);
  assert.deepEqual(x.lines, [["1", "1", "32380.95", "First Payment - 40% of 85,000.00", "S", "32380.95", "32380.95", "34000.00", "1619.05"]]);

  // the credit note on it
  await page.click('[data-act="doccn"]');
  await page.fill('[data-dx="reason"]', "Agreed discount");
  await page.selectOption('[data-dx="reasonCode"]', "DL8.61.1.C");
  await page.fill('[data-dl="0"][data-lf="desc"]', "Discount");
  await page.fill('[data-dl="0"][data-lf="amount"]', "1000");
  await Promise.all([page.waitForEvent("download"), page.click('[data-act="docissue"]')]);
  const [dl2] = await Promise.all([page.waitForEvent("download"), page.click('[data-act="docxml"]')]);
  const c = await parse(app, fs.readFileSync(await dl2.path(), "utf8"));
  assert.equal(c.root, "CreditNote"); assert.ok(inOrder(c.kids), c.kids.join(","));
  assert.equal(c.t.CreditNoteTypeCode, "381"); assert.equal(c.t["DiscrepancyResponse/ResponseCode"], "DL8.61.1.C");
  assert.match(c.t["BillingReference/InvoiceDocumentReference/ID"], /\/2026\/|\/\d{4}\//);
  assert.deepEqual([c.t["TaxTotal/TaxAmount"], c.t["LegalMonetaryTotal/PayableAmount"]], ["50.00", "1050.00"]);
  assert.notEqual(c.t.UUID, x.t.UUID);
  assert.deepEqual(app.errors, []);
});

test("several lines: the lines' VAT adds up to the document's; a client without TRN uses the address for buyers not on e-invoicing", async (t) => {
  const app = await openApp({ routes: libRoutes, init: seed }); t.after(() => app.close());
  await app.login("هشام", "1234");
  const r = await app.eval(async () => {
    __T.S.settings.clients[0].trn = ""; __T.S.sites.s1.clientId = "c1";
    const d = { id: "x1", kind: "tax", no: "INV/2026/900", status: "issued", invoiceDate: "2026-12-20", siteId: "s1", to: "Gulf Star Contracting LLC", vat: 5,
      lines: [{ desc: "A", amount: "0.10" }, { desc: "B", amount: "0.10" }, { desc: "C", amount: "0.10" }] };
    __T.S.docs.x1 = d;
    return { miss: __T.einvMissing(d), xml: await __T.einvXml(d) };
  });
  assert.deepEqual(r.miss, []);
  const x = await parse(app, r.xml);
  assert.equal(x.t["TaxTotal/TaxAmount"], "0.02");
  assert.equal(x.lines.reduce((a, l) => a + Math.round(+l[8] * 100), 0), 2, "lines' VAT add up to the document's");
  assert.equal(x.t["AccountingCustomerParty/Party/EndpointID"], "9900000098");
  assert.equal(x.t["AccountingCustomerParty/Party/PartyTaxScheme/CompanyID"], null);
  assert.deepEqual(app.errors, []);
});

// sample files for the official rules (pint-ae/check.py runs them on $EINV_OUT): every kind of party and payment the app makes
test("sample files for the official PINT AE rules", async (t) => {
  const app = await openApp({ routes: libRoutes, init: seed }); t.after(() => app.close());
  await app.login("هشام", "1234");
  const r = await app.eval(async () => {
    const st = __T.S.settings, cl = st.clients[0];
    __T.S.sites.s1.clientId = "c1";
    const inv = { id: "x1", kind: "tax", no: "INV/2026/900", status: "issued", invoiceDate: "2026-12-20", siteId: "s1", to: "Gulf Star Contracting LLC", vat: 5, project: "Al Barsha Villa",
      lines: [{ desc: "First Payment - 40% of 85,000.00 (less 10% retention)", amount: "32380.95" }, { desc: "Variation VO-01 & extra <glass>", amount: "1000" }] };
    const cn = { id: "x2", kind: "cn", no: "CN/2026/001", status: "issued", invoiceDate: "2026-12-22", siteId: "s1", to: inv.to, vat: 5, refId: "x1", refNo: inv.no, refDate: inv.invoiceDate,
      reason: "Agreed discount", reasonCode: "DL8.61.1.C", lines: [{ desc: "Discount", amount: "1000" }] };
    const ded = { ...inv, id: "x3", no: "INV/2026/901", deduct: true, received: "5000" };
    const prog = { ...inv, id: "x4", kind: "prog", no: "INV/2026/902", lines: [{ desc: "A", amount: "0.10" }, { desc: "B", amount: "0.10" }, { desc: "C", amount: "0.10" }] };
    Object.assign(__T.S.docs, { x1: inv, x2: cn, x3: ded, x4: prog });
    const out = {};
    for (const d of [inv, cn, ded, prog]) out[d.id] = await __T.einvXml(d);
    cl.trn = ""; out["notrn-tl"] = await __T.einvXml(inv);
    cl.regType = "EID"; cl.regNo = "784-1985-1234567-1"; st.einvPay = "20";
    out["notrn-eid-cheque"] = await __T.einvXml(inv); out["cn-notrn-eid"] = await __T.einvXml(cn);
    st.einvPay = "10"; out["cash"] = await __T.einvXml(inv);
    return out;
  });
  const dir = process.env.EINV_OUT || path.join(require("os").tmpdir(), "einv-samples");
  fs.mkdirSync(dir, { recursive: true });
  for (const [k, xml] of Object.entries(r)) {
    fs.writeFileSync(path.join(dir, k.replace(/[^\w-]/g, "_") + ".xml"), xml);
    const x = await parse(app, xml);
    assert.equal(x.err, undefined, k); assert.ok(inOrder(x.kids), k);
  }
  assert.equal(Object.keys(r).length, 8);
});
