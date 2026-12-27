/* ---------- العملاء (Dec 2026): the client list, each client's sites, invoices, credit notes and balance ----------
   Kept in the company settings (clients). A site belongs to a client by its clientId, else by the client's name written
   on the site. Each site's received payments cover its invoices oldest first (after the credit notes on each). */
const EMIRATES = ["Dubai", "Abu Dhabi", "Sharjah", "Ajman", "Umm Al Quwain", "Ras Al Khaimah", "Fujairah"];
const clients = () => (S.settings.clients || []).filter((c) => c && c.id);
const clKey = (t) => supKey(t);
const clMatch = (c, name) => !!name && (supMatch(c.name, name) || (!!c.nameAr && supMatch(c.nameAr, name)));
function clientOf(s) {
  if (!s) return null;
  const L = clients();
  return L.find((c) => c.id === s.clientId) || (s.clientId ? null : L.find((c) => clMatch(c, s.client || s.owner))) || null;
}
const isInv = (d) => (d.kind === "tax" || d.kind === "prog") && d.status === "issued" && !!d.no;
const isCn = (d) => d.kind === "cn" && d.status === "issued" && !!d.no;
function docClient(d) {
  const L = clients();
  return L.find((c) => c.id === d.clientId) || clientOf(S.sites[d.siteId]) || L.find((c) => clMatch(c, d.to)) || null;
}
// what a credit note may still take off an invoice: its total less the credit notes already issued on it
const cnOn = (inv) => Object.values(S.docs).filter((x) => isCn(x) && x.refId === inv.id);
const invLeft = (inv) => r2(docTotal(inv) - cnOn(inv).reduce((a, x) => a + docTotal(x), 0));
// one site's invoices, each with what its payments still leave on it (received covers the oldest first)
function siteInvRows(s) {
  const inv = Object.values(S.docs)
    .filter((d) => isInv(d) && d.siteId === s.id)
    .sort((a, b) => String(a.invoiceDate || "").localeCompare(String(b.invoiceDate || "")) || n(a.seq) - n(b.seq));
  let left = payList(s).reduce((a, p) => a + n(p.amount), 0);
  return inv.map((d) => {
    const net = invLeft(d),
      take = Math.max(0, Math.min(left, net));
    left = r2(left - take);
    return { d, net, paid: r2(take), rest: r2(net - take) };
  });
}
const invSt = (r) => (r.net <= 0.004 ? "cn" : r.rest <= 0.004 ? "paid" : r.paid > 0 ? "part" : "open");
const INVST = { paid: ["مدفوعة", "done"], part: ["مدفوعة جزئياً", "ex"], open: ["غير مدفوعة", "bad"], cn: ["أُلغيت بإشعار دائن", ""] };
function clientCalc(c) {
  const sites = Object.values(S.sites).filter((s) => clientOf(s) === c);
  const ids = new Set(sites.map((s) => s.id));
  const all = Object.values(S.docs);
  const inv = all.filter((d) => isInv(d) && docClient(d) === c),
    cns = all.filter((d) => isCn(d) && docClient(d) === c);
  const rows = sites.flatMap(siteInvRows);
  // invoices of this client not put on any of its sites: paid when they carry the PAID stamp
  inv
    .filter((d) => !ids.has(d.siteId))
    .forEach((d) => {
      const net = invLeft(d);
      rows.push({ d, net, paid: d.paidStamp ? net : 0, rest: d.paidStamp ? 0 : net });
    });
  const sum = (L, f) => r2(L.reduce((a, x) => a + f(x), 0));
  const contract = sum(sites, siteTotal),
    invoiced = sum(inv, docTotal),
    credited = sum(cns, docTotal),
    received = sum(sites, (s) => payList(s).reduce((a, p) => a + n(p.amount), 0)),
    owing = sum(rows, (r) => r.rest);
  const ret = sum(sites, (s) => {
    const m = schedule(s).find((x) => x.trigger === "ret");
    return m ? m.left : 0;
  });
  rows.sort((a, b) => String(b.d.invoiceDate || "").localeCompare(String(a.d.invoiceDate || "")));
  return {
    sites,
    rows,
    cns,
    contract,
    invoiced,
    credited,
    received,
    owing,
    ret,
    unbilled: r2(Math.max(0, contract - (invoiced - credited))),
  };
}
const trnOk = (t) => /^\d{15}$/.test(String(t || "").replace(/\s/g, ""));
function clientsView() {
  const L = clients();
  if (S.clEd) {
    const c = L.find((x) => x.id === S.clEd);
    if (c) return clientCard(c);
    S.clEd = null;
  }
  const names = new Set(L.flatMap((c) => [clKey(c.name), clKey(c.nameAr)]).filter(Boolean));
  const loose = [
    ...new Set(
      Object.values(S.sites)
        .filter((s) => !clientOf(s))
        .map((s) => String(s.client || s.owner || "").trim())
        .filter((x) => x && !names.has(clKey(x))),
    ),
  ];
  return `<button class="primary big" data-act="clnew">+ ${tr("عميل جديد")}</button>
   ${loose.length ? `<div class="notice small" style="margin-top:10px"><span>${tr("أسماء عملاء في المواقع ليست في القائمة")}: <b class="num">${loose.length}</b></span><button data-act="climport">${tr("أضفها إلى القائمة")}</button></div>` : ""}
   <div class="list" style="margin-top:10px">${
     L.map((c) => {
       const k = clientCalc(c);
       return `<button class="entry docrow" data-act="clopen" data-id="${esc(c.id)}"><span class="docp"><b><bdi>${esc(c.name || c.nameAr || "—")}</bdi></b><span class="small muted">${trnOk(c.trn) ? "TRN ✓" : tr("بدون رقم ضريبي")}${c.emirate ? " · " + esc(c.emirate) : ""} · ${tr("المواقع")} <span class="num">${k.sites.length}</span></span></span><span class="docamt"><span class="small muted">${tr("المتبقي")}</span><b class="num ${k.owing > 0 ? "neg" : ""}">${m2(k.owing)}</b></span></button>`;
     }).join("") || `<div class="empty">${tr("لا يوجد عملاء بعد.")}</div>`
   }</div>`;
}
function clientCard(c) {
  const k = clientCalc(c);
  const f = (key, label, o = {}) =>
    `<label${o.full ? ' class="full"' : ""}>${label}<input data-clf="${esc(c.id)}.${key}" ${o.ltr ? 'dir="ltr"' : ""} ${o.mode ? `inputmode="${o.mode}"` : ""} value="${esc(c[key] || "")}" placeholder="${esc(o.ph || "")}"></label>`;
  const sites = Object.values(S.sites)
    .filter((s) => !s.archived || clientOf(s) === c)
    .sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));
  const box = (l, v, cls) => `<div class="${cls || ""}"><span class="muted small">${l}</span><b class="num">${m2(v)}</b></div>`;
  const used = Object.values(S.docs).some((d) => (isInv(d) || isCn(d)) && docClient(d) === c);
  return `<div class="row" style="justify-content:space-between"><button class="ghost" data-act="clback">${lang === "en" ? "←" : "→"} ${tr("كل العملاء")}</button>${trnOk(c.trn) ? `<span class="chip done">TRN ✓</span>` : c.trn ? `<span class="chip bad">${tr("الرقم الضريبي 15 رقماً")}</span>` : ""}</div>
   <div class="grid2">${f("name", tr("الاسم (بالإنجليزية، كما في الفاتورة)"), { full: 1, ltr: 1 })}${f("nameAr", tr("الاسم بالعربية"), { full: 1 })}
    ${f("trn", "TRN", { ltr: 1, mode: "numeric", ph: "100XXXXXXXXXXX3" })}<label>${tr("الإمارة")}<select data-clf="${esc(c.id)}.emirate"><option value="">—</option>${EMIRATES.map((e) => `<option ${c.emirate === e ? "selected" : ""}>${e}</option>`).join("")}</select></label>
    ${f("addr", tr("العنوان"), { full: 1, ltr: 1 })}${f("city", tr("المدينة"), { ltr: 1, ph: c.emirate || "Dubai" })}${f("phone", tr("الهاتف"), { ltr: 1, mode: "tel" })}${f("email", tr("البريد"), { ltr: 1, mode: "email" })}
    <label>${tr("نوع التسجيل")}<select data-clf="${esc(c.id)}.regType">${[
      ["TL", tr("رخصة تجارية")],
      ["EID", tr("هوية إماراتية")],
      ["PAS", tr("جواز سفر")],
    ]
      .map(([v, l]) => `<option value="${v}" ${(c.regType || "TL") === v ? "selected" : ""}>${l}</option>`)
      .join("")}</select></label>
    ${f("regNo", tr("رقم الرخصة / الهوية"), { ltr: 1 })}${(c.regType || "TL") === "TL" ? f("regAuth", tr("جهة إصدار الرخصة"), { ltr: 1, ph: "Dubai Economy and Tourism" }) : ""}</div>
   <h3>${tr("المواقع")}</h3><div class="list">${sites.map((s) => `<label class="dchk"><input type="checkbox" data-clsite="${esc(s.id)}" data-cl="${esc(c.id)}" ${clientOf(s) === c ? "checked" : ""}> <bdi>${esc(s.name || "")}</bdi>${s.client && clientOf(s) !== c ? ` <span class="small muted">(${esc(s.client)})</span>` : ""}</label>`).join("") || `<span class="small muted">${tr("لا توجد مواقع")}</span>`}</div>
   <h3>${tr("الحساب")}</h3>
   <div class="mini cumini">${box(tr("قيمة العقود"), k.contract)}${box(tr("ما فُوتر"), r2(k.invoiced - k.credited))}${box(tr("المستلم"), k.received)}${box(tr("المتبقي على العميل"), k.owing, "hl")}</div>
   <p class="small muted" style="margin:8px 0 0">${tr("لم يُفوتر بعد من العقود")}: <b class="num">${m2(k.unbilled)}</b>${k.credited ? ` · ${tr("إشعارات دائنة")}: <b class="num">${m2(k.credited)}</b>` : ""}${k.ret ? ` · ${tr("محتجز عند العميل")}: <b class="num">${m2(k.ret)}</b>` : ""}</p>
   <div class="list" style="margin-top:8px">${
     k.rows
       .map((r) => {
         const [l, cls] = INVST[invSt(r)];
         return `<button class="entry docrow" data-act="docopen" data-id="${esc(r.d.id)}"><span class="docno" dir="ltr">${esc(r.d.no)}</span><span class="docp"><b class="num">${m2(r.net)}</b><span class="small muted">${fmtDate(r.d.invoiceDate)}${S.sites[r.d.siteId] ? " · " + esc(S.sites[r.d.siteId].name) : ""}</span></span><span class="docamt"><span class="chip ${cls}">${tr(l)}${invSt(r) === "part" ? ` · ${tr("باقي")} <span class="num">${m2(r.rest)}</span>` : ""}</span></span></button>`;
       })
       .join("") || `<div class="empty">${tr("لا توجد فواتير لهذا العميل بعد.")}</div>`
   }</div>
   ${!used ? `<button class="ghost danger ${S.armed === "cldel" ? "armed" : ""}" data-act="cldel" data-id="${esc(c.id)}">${S.armed === "cldel" ? tr("تأكيد الحذف") : tr("حذف العميل")}</button>` : ""}`;
}
function clientNew(name) {
  const c = { id: uid(), name: String(name || "").trim(), nameAr: "", trn: "", addr: "", emirate: "", phone: "", email: "" };
  if (/[\u0600-\u06ff]/.test(c.name)) {
    c.nameAr = c.name;
    c.name = "";
  }
  S.settings.clients = [...clients(), c];
  return c;
}
// fills a new document's client from the site's client (name as on the invoice, TRN)
function docFillClient(d, s) {
  const c = clientOf(s);
  if (!c) return;
  d.clientId = c.id;
  const nm = c.name || c.nameAr || "";
  if (d.kind === "rv") d.receivedFrom = nm || d.receivedFrom;
  else {
    d.to = nm || d.to;
    if (d.kind !== "prog" && trnOk(c.trn)) {
      d.hasTrn = true;
      d.toTrn = String(c.trn).replace(/\s/g, "");
    }
  }
}
app.addEventListener("input", (e) => {
  const t = e.target;
  if (!t.dataset || !t.dataset.clf) return;
  const [id, k] = t.dataset.clf.split(".");
  const c = clients().find((x) => x.id === id);
  if (!c) return;
  c[k] = k === "trn" ? t.value.replace(/[^\d]/g, "").slice(0, 15) : t.value;
  clearTimeout(timers._set);
  timers._set = setTimeout(settingsSave, 600);
  if (t.tagName === "SELECT") render();
});
app.addEventListener("change", (e) => {
  const t = e.target;
  if (t.dataset && t.dataset.clf && t.tagName === "INPUT") {
    render(); // the TRN check and the list show the change once the field is left
    return;
  }
  if (!t.dataset || !t.dataset.clsite) return;
  const s = S.sites[t.dataset.clsite];
  if (!s) return;
  s.clientId = t.checked ? t.dataset.cl : "";
  if (!t.checked && clientOf(s) && clientOf(s).id === t.dataset.cl) s.clientId = "-"; // unticked: no longer matched by name
  save(s);
  render();
});
app.addEventListener("click", (e) => {
  const b = e.target.closest("[data-act]");
  if (!b || !/^cl/.test(b.dataset.act)) return;
  const a = b.dataset.act;
  if (a === "clnew") {
    const c = clientNew("");
    settingsSave();
    S.clEd = c.id;
  } else if (a === "clopen") S.clEd = b.dataset.id;
  else if (a === "clback") S.clEd = null;
  else if (a === "climport") {
    const names = new Set(
      clients()
        .flatMap((c) => [clKey(c.name), clKey(c.nameAr)])
        .filter(Boolean),
    );
    Object.values(S.sites).forEach((s) => {
      const nm = String(s.client || s.owner || "").trim();
      if (!nm || clientOf(s) || names.has(clKey(nm))) return;
      names.add(clKey(nm));
      clientNew(nm);
    });
    settingsSave();
    toast(tr("✓ أُضيف العملاء. أكمل الرقم الضريبي والعنوان لكل عميل."));
  } else if (a === "cldel") {
    if (!armTwice("cldel")) return;
    S.settings.clients = clients().filter((c) => c.id !== b.dataset.id);
    settingsSave();
    S.clEd = null;
  } else return;
  render();
  window.scrollTo(0, 0);
});
