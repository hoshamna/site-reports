/* ---------- the employees section: payroll and employee documents in one place, each shown by its own right ---------- */
const pplCan = () => (typeof payCan === "function" && payCan()) || (typeof hasPerm === "function" && hasPerm("docs"));
const PPL_IC = {
  pay: `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="6" width="19" height="12" rx="2"/><circle cx="12" cy="12" r="2.6"/><path d="M6 9.5v5M18 9.5v5"/></svg>`,
  docs: `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="8.5" cy="11" r="2"/><path d="M5.6 16c.5-1.6 1.6-2.4 2.9-2.4s2.4.8 2.9 2.4M14 9.5h4M14 12.5h4M14 15.5h2.5"/></svg>`,
};
function pplView() {
  const tiles = [];
  if (payCan()) {
    let sub = "";
    try {
      const m = curMonth(),
        T = payTotals(m);
      sub = `<span class="pt-s small muted">${esc(m)}</span>${T.rows.length ? `<b class="pt-v num" style="color:var(--good)">${money(T.allT)} ${tr("د.إ")}</b>` : ""}`;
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
  const strip = hasPerm("docs") ? homeDocsStrip() : "";
  return `<div class="top top-site"><div class="brand"><span class="eyebrow u">${esc(coName())}</span><h1>👥 ${tr("الموظفين")}</h1></div><div class="row">${userChip()}</div></div>
   <div class="panel"><div class="pplgrid">${tiles.join("")}</div>${strip}</div>`;
}
