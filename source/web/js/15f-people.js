/* ---------- the employees section: payroll and employee documents in one place, each shown by its own right ---------- */
const pplCan = () => (typeof payCan === "function" && payCan()) || (typeof hasPerm === "function" && hasPerm("docs"));
const PPL_IC = {
  pay: `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="6" width="19" height="12" rx="2"/><circle cx="12" cy="12" r="2.6"/><path d="M6 9.5v5M18 9.5v5"/></svg>`,
  adv: `<svg viewBox="0 0 24 24" aria-hidden="true"><ellipse cx="9" cy="7" rx="5.5" ry="2.5"/><path d="M3.5 7v4c0 1.4 2.5 2.5 5.5 2.5s5.5-1.1 5.5-2.5V7M3.5 11v4c0 1.4 2.5 2.5 5.5 2.5 1 0 2-.1 2.8-.4"/><circle cx="17" cy="16" r="4.2"/><path d="M17 14v4M15.6 16h2.8"/></svg>`,
  docs: `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="8.5" cy="11" r="2"/><path d="M5.6 16c.5-1.6 1.6-2.4 2.9-2.4s2.4.8 2.9 2.4M14 9.5h4M14 12.5h4M14 15.5h2.5"/></svg>`,
};
function pplView() {
  const tiles = [];
  if (payCan()) {
    let sub = "";
    try {
      const m = curMonth(),
        T = payTotals(m);
      sub = `<span class="pt-s small muted">${esc(m)}</span>${T.rows.length ? `<b class="pt-v num" style="color:var(--good)">${money(T.allT)} ${tr("درهم")}</b>` : ""}`;
    } catch (e) {}
    tiles.push(`<button class="ppltile" data-act="payopen"><span class="pt-ic pt-pay">${PPL_IC.pay}</span><b class="pt-t">${tr("المرتبات")}</b>${sub}</button>`);
  }
  if (hasPerm("docs")) {
    const D = S.edLoaded ? edDue() : [],
      red = D.filter((x) => x.days < 30).length;
    tiles.push(
      `<button class="ppltile" data-act="edopen">${D.length ? `<span class="pt-badge ${red ? "" : "warn"} num">${D.length}</span>` : ""}<span class="pt-ic pt-docs">${PPL_IC.docs}</span><b class="pt-t">${tr("وثائق العاملين")}</b><span class="pt-s small muted">${tr("هوية، جواز، إقامة")}</span>${
        D.length ? `<b class="pt-v small" style="color:var(${red ? "--bad" : "--warn"})">${D.length} ${tr("تنتهي قريباً")}</b>` : S.edLoaded ? `<b class="pt-v small" style="color:var(--good)">✓ ${tr("كلها سليمة")}</b>` : ""
      }</button>`,
    );
  }
  if (payCan()) {
    const L = advList(),
      left = r2p(L.reduce((a, o) => a + o.left, 0));
    tiles.push(
      `<button class="ppltile pptwide" data-act="payadvpg">${L.length ? `<span class="pt-badge warn num">${L.length}</span>` : ""}<span class="pt-ic pt-adv">${PPL_IC.adv}</span><span class="pt-txt"><b class="pt-t">${tr("السلف")}</b><span class="pt-s small muted">${L.length ? `<span class="num">${L.length}</span> ${tr("موظفين عليهم سلف")}` : tr("لا سلف قائمة")}</span>${L.length ? `<b class="pt-v" style="color:var(--warn)">${tr("المتبقي")} <span class="num">${money(left)}</span> ${tr("درهم")}</b>` : ""}</span></button>`,
    );
  }
  const strip = hasPerm("docs") ? homeDocsStrip() : "";
  return `<div class="top top-site"><div class="brand"><span class="eyebrow u">${esc(coName())}</span><h1>👥 ${tr("الموظفين")}</h1></div><div class="row">${userChip()}</div></div>
   <div class="panel"><div class="pplgrid">${tiles.join("")}</div>${strip}</div>`;
}

/* ---------- advances: who owes what, the next instalment, and a new advance in one place ---------- */
function advList() {
  return staffList()
    .map((e) => {
      const left = advLeft(e.id);
      if (!(left > 0.005)) return null;
      // the advances still being deducted: some month of theirs not yet paid
      const adv = salEntries(e.id)
        .filter((x) => x.salAdv)
        .filter((x) => Object.keys(advSched(x)).some((k) => !salPaid(e.id, k)))
        .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
      const tot = r2p(adv.reduce((a, x) => a + n(x.amount), 0)) || left;
      const months = [...new Set(adv.flatMap((x) => Object.keys(advSched(x))))].filter((k) => !salPaid(e.id, k)).sort();
      const nk = months[0] || null,
        nAmt = nk ? r2p(adv.reduce((a, x) => a + advDue(x, nk), 0)) : 0;
      return { e, left, adv, tot, nk, nAmt, done: Math.max(0, Math.min(1, 1 - left / tot)) };
    })
    .filter(Boolean)
    .sort((a, b) => b.left - a.left);
}
const advNOf = () => {
  const c = document.getElementById("adv-n");
  return Math.min(24, Math.max(1, parseInt((c && c.value) || S.advN) || 1));
};
// the new advance's instalments: by number of months, or by a monthly amount
function advPlanOf(v) {
  return S.advBy === "per" ? advByPer(v, S.advPer) : advSplit(v, Math.min(24, Math.max(1, parseInt(S.advN) || 1)));
}
// one month's instalment changed by hand: what is left is spread over the months after it (a month added if none)
function advEditMonth(x, k, val) {
  const sc = advSched(x),
    months = Object.keys(sc),
    i = months.indexOf(k),
    A = advAmts(x),
    v = r2p(val);
  if (i < 0) return { err: tr("هذا الشهر ليس في جدول السلفة") };
  if (salPaid(x.salEmp, k)) return { err: tr("صُرف راتب هذا الشهر، لا يُعدّل قسطه") };
  if (!(String(val).trim() !== "" && v >= 0)) return { err: tr("اكتب مبلغ القسط") };
  const before = r2p(A.slice(0, i).reduce((a, y) => a + y, 0)),
    rest = r2p(n(x.amount) - before - v);
  if (rest < -0.005) return { err: `${tr("أكبر من المتبقي من السلفة")} (${money(r2p(n(x.amount) - before))})` };
  const after = rest > 0.005 ? advSplit(rest, Math.max(1, A.length - i - 1)) : [];
  const amts = A.slice(0, i).concat([v], after);
  while (amts.length > 1 && amts[amts.length - 1] === 0) amts.pop();
  return { amts, v };
}
function advPreview() {
  const v = r2p(S.advAmt);
  if (!(v > 0)) return tr("اكتب المبلغ ليظهر جدول الخصم");
  if (S.advBy === "per" && !(n(S.advPer) > 0)) return tr("اكتب مبلغ القسط ليظهر جدول الخصم");
  const sc = advSched({ amount: v, salAmts: advPlanOf(v), salMonth: nextMonth(curMonth()) });
  return `${Object.entries(sc)
    .map(([k, x]) => `${esc(monthName(k))} <span class="num">${money(x)}</span>`)
    .join(" · ")} — ${tr("تُخصم من العهدة الآن")}`;
}
function advView() {
  const L = advList(),
    N = String(S.advN || "1"),
    by = S.advBy === "per" ? "per" : "n",
    chip = (k) => `<button class="${N === k ? "primary" : ""}" data-act="payadvn" data-n="${k}" style="flex:1">${k}</button>`;
  return `<div class="top top-site"><div class="brand"><button class="backbtn" data-act="payadvback" aria-label="${tr("رجوع")}">${lang === "en" ? "←" : "→"}</button><span class="eyebrow u">${esc(coName())}</span><h1>💵 ${tr("السلف")}</h1></div><div class="row">${userChip()}</div></div>
  <div class="panel advnew"><h3 style="margin:0">➕ ${tr("سلفة جديدة")}</h3>
   <label>${tr("الموظف")}<select id="adv-emp"><option value="">${tr("— اختر الموظف —")}</option>${staffActive()
     .map((e) => `<option value="${esc(e.id)}" ${S.advEmp === e.id ? "selected" : ""}>${esc(e.name)}</option>`)
     .join("")}</select></label>
   <label>${tr("المبلغ")}<input id="adv-amt" type="number" inputmode="decimal" dir="ltr" placeholder="0" value="${esc(S.advAmt || "")}"></label>
   <div class="seg" role="group"><button class="${by === "n" ? "on" : ""}" data-act="payadvby" data-by="n">${tr("بعدد الأشهر")}</button><button class="${by === "per" ? "on" : ""}" data-act="payadvby" data-by="per">${tr("بمبلغ القسط")}</button></div>
   ${
     by === "per"
       ? `<label>${tr("يُخصم كل شهر")}<input id="adv-per" type="number" inputmode="decimal" dir="ltr" placeholder="0" value="${esc(S.advPer || "")}"></label>`
       : `<span class="row" style="gap:4px;flex-wrap:nowrap">${chip("1")}${chip("3")}${chip("6")}<input id="adv-n" type="number" inputmode="numeric" dir="ltr" min="1" max="24" value="${esc(N)}" style="width:64px" aria-label="${tr("عدد آخر")}"></span>`
   }
   <p class="small muted advprev" id="adv-prev" style="margin:0">${advPreview()}</p>
   <button class="primary big" data-act="payadvnew">✓ ${tr("تسجيل السلفة")}</button></div>
  <div class="panel">${
    L.length
      ? `<div class="list">${L.map((o) => {
          const one = o.adv.length === 1 && (parseInt(o.adv[0].salInstN) || 1) === 1,
            nInst = o.adv.reduce((a, x) => a + Math.max(1, parseInt(x.salInstN) || 1), 0),
            open = S.advOpen === o.e.id;
          return `<div class="entry advrow"><button class="advhead" data-act="payadvemp" data-id="${esc(o.e.id)}" aria-expanded="${open}"><span class="row" style="justify-content:space-between;width:100%"><b><bdi>${esc(o.e.name)}</bdi></b><b class="num" style="color:var(--warn)">${money(o.left)}</b></span>
           ${one ? "" : `<span class="advbar"><i style="width:${Math.round(o.done * 100)}%"></i></span>`}
           <span class="small muted">${one ? `${tr("سلفة صغيرة · تُخصم كاملة من راتب")} ${o.nk ? esc(monthName(o.nk)) : ""}` : `<span class="num">${nInst}</span> ${tr("أقساط")}${o.nk ? ` · ${tr("القادم")} ${esc(monthName(o.nk))} <span class="num">${money(o.nAmt)}</span>` : ""}`}</span></button>
           ${
             open
               ? `<div class="advdet">${o.adv
                   .map((x) => {
                     const sc = advSched(x),
                       skipped = o.nk && (x.salSkip || []).includes(o.nk);
                     return `<div class="small advline"><span><span class="num">${esc(x.date || "")}</span> · ${tr("سلفة")} <b class="num">${money(x.amount)}</b></span>
                <span class="advmonths">${Object.entries(sc)
                  .map(([k, v]) =>
                    salPaid(o.e.id, k)
                      ? `<span class="advm paid">✓ ${esc(monthName(k))} <span class="num">${money(v)}</span></span>`
                      : cuEditor()
                        ? `<button class="advm ${S.advEd && S.advEd.id === x.id && S.advEd.k === k ? "on" : ""}" data-act="payadvedit" data-id="${esc(x.id)}" data-k="${k}">${esc(monthName(k))} <span class="num">${money(v)}</span> ✎</button>`
                        : `<span class="advm">${esc(monthName(k))} <span class="num">${money(v)}</span></span>`,
                  )
                  .join("")}</span>
                ${
                  S.advEd && S.advEd.id === x.id && sc[S.advEd.k] != null
                    ? `<div class="row" style="align-items:end"><label style="flex:1">${tr("قسط")} ${esc(monthName(S.advEd.k))}<input id="adv-ed" type="number" inputmode="decimal" dir="ltr" value="${esc(String(sc[S.advEd.k]))}"></label><button class="primary" data-act="payadvedok">✓ ${tr("حفظ")}</button></div><span class="small muted">${tr("الباقي يُقسم على الأشهر التي بعده.")}</span>`
                    : ""
                }
                <span class="row" style="gap:6px">${o.nk && (sc[o.nk] || skipped) ? `<button class="xs advskip" data-act="payskip" data-id="${esc(x.id)}" data-m="${o.nk}">${skipped ? `↩️ ${tr("إلغاء التأجيل")}` : `⏸️ ${tr("تأجيل قسط")} ${esc(monthName(o.nk))}`}</button>` : ""}${advDelBtn(x, o.e.id)}</span></div>`;
                   })
                   .join("")}</div>`
               : ""
           }</div>`;
        }).join("")}</div>`
      : emptyHtml("check", tr("لا سلف قائمة"), tr("السلف التي تسجّلها تظهر هنا حتى تُخصم كاملة من الرواتب."))
  }</div>`;
}
// the new-advance form: amount and instalments kept while typing, the schedule refreshed in place
app.addEventListener("input", (e) => {
  const t = e.target;
  if (!t || !["adv-amt", "adv-n", "adv-emp", "adv-per"].includes(t.id)) return;
  if (t.id === "adv-per") S.advPer = t.value;
  if (t.id === "adv-amt") S.advAmt = t.value;
  if (t.id === "adv-n") S.advN = t.value;
  if (t.id === "adv-emp") S.advEmp = t.value;
  const p = document.getElementById("adv-prev");
  if (p) p.innerHTML = advPreview();
  if (t.id === "adv-n") document.querySelectorAll('[data-act="payadvn"]').forEach((x) => x.classList.toggle("primary", x.dataset.n === String(t.value)));
});
app.addEventListener("change", (e) => {
  if (e.target && e.target.id === "adv-emp") S.advEmp = e.target.value;
});

// an advance entered by mistake: deleted here (two taps, with undo) while none of its instalments was deducted yet
const advStarted = (x, empId) => Object.keys(advSched(x)).some((k) => salPaid(empId, k));
function advDelBtn(x, empId) {
  if (!cuEditor() || advStarted(x, empId)) return "";
  const k = "cu" + x.id;
  return `<button class="xs ghost danger ${S.armed === k ? "armed" : ""}" data-act="payadvdel" data-id="${esc(x.id)}" data-emp="${esc(empId)}">🗑️ ${S.armed === k ? tr("تأكيد الحذف") : tr("حذف السلفة")}</button>`;
}
