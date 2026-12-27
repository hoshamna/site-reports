/* ---------- cheques (PDC), what clients owe and for how long, budget per work, answers from links ---------- */

// a cheque's state: held (post-dated, not deposited yet), deposited, cleared, returned
const CHQ_ST = [
  ["held", "مؤجل — عندنا"],
  ["dep", "أُودع البنك"],
  ["clr", "صُرف"],
  ["bnc", "رجع (مرتجع)"],
];
function chqState(p) {
  if (pmOf(p) !== "cheque") return "";
  if (p.chqSt) return p.chqSt;
  return (p.date || "") > today() ? "held" : "";
}
const chqLabel = (st) => tr((CHQ_ST.find((x) => x[0] === st) || ["", ""])[1]);
// every cheque that still needs something: to deposit (due within 2 days or past), waiting for its date, returned
function chequeList() {
  const out = [];
  Object.values(S.sites).forEach((s) =>
    (s.payments || []).forEach((p) => {
      const st = chqState(p);
      if (st !== "held" && st !== "bnc" && st !== "dep") return;
      const d = p.date || "",
        days = d ? -daysSince(d) : 0;
      out.push({ s, p, st, days, toDeposit: st === "held" && days <= 2 });
    }),
  );
  return out.sort((a, b) => (a.p.date || "").localeCompare(b.p.date || ""));
}

// when each due instalment was first seen due, so its age can be told; kept per site (dueSeen)
const dueKey = (m) => `${m.scope || "c"}:${m.id != null ? m.id : m.i}`;
let dueStampT = null;
function dueAging(s) {
  const al = dueAlerts(s),
    seen = s.dueSeen || {},
    t = today();
  let changed = false;
  const rows = al.map((m) => {
    const k = dueKey(m);
    if (!seen[k]) {
      seen[k] = t;
      changed = true;
    }
    return { ...m, since: seen[k], age: daysSince(seen[k]) };
  });
  if (changed && isAdmin() && S.mode === "db") {
    s.dueSeen = seen;
    clearTimeout(dueStampT);
    dueStampT = setTimeout(() => save(s), 1500);
  }
  return rows;
}
const AGE_B = [
  [0, 30, "0–30"],
  [31, 60, "31–60"],
  [61, 90, "61–90"],
  [91, 1e9, "+90"],
];
function duesReport() {
  const sites = Object.values(S.sites)
    .map((s) => {
      const rows = dueAging(s),
        b = AGE_B.map(([lo, hi]) => r2s(rows.filter((r) => r.age >= lo && r.age <= hi).reduce((a, r) => a + r.left, 0)));
      return { s, rows, b, total: r2s(rows.reduce((a, r) => a + r.left, 0)), oldest: rows.reduce((a, r) => Math.max(a, r.age), 0) };
    })
    .filter((x) => x.total > 0)
    .sort((a, b) => b.oldest - a.oldest || b.total - a.total);
  const T = AGE_B.map((_, i) => r2s(sites.reduce((a, x) => a + x.b[i], 0)));
  return { sites, T, total: r2s(T.reduce((a, v) => a + v, 0)) };
}
function homeDuesStrip() {
  if (!isAdmin()) return "";
  const C = chequeList(),
    dep = C.filter((c) => c.toDeposit),
    bnc = C.filter((c) => c.st === "bnc");
  return `<button class="duealert" data-act="duesopen" style="width:100%;text-align:start">💰 <b>${tr("المستحقات والشيكات")}</b>${
    dep.length ? ` · ${tr("شيكات للإيداع")} <b class="num">${dep.length}</b>` : ""
  }${bnc.length ? ` · ${tr("مرتجعة")} <b class="num">${bnc.length}</b>` : ""}</button>`;
}
function duesView() {
  const R = duesReport(),
    C = chequeList();
  const chqRow = (c) =>
    `<div class="entry" data-act="duesgo" data-id="${c.s.id}" role="button" style="cursor:pointer"><div class="full row" style="justify-content:space-between"><b>${U(c.s.name)}</b><span class="chip ${c.st === "bnc" || c.toDeposit ? "bad" : "ex"}">${chqLabel(c.st)}</span></div>
     <p class="full small" style="margin:0">${tr("شيك")} <bdi dir="ltr">${esc(c.p.chequeNo || "—")}</bdi> · ${esc(c.p.bank || "")} · <b class="num">${money(c.p.amount)}</b> · ${tr("تاريخه")} <span class="num">${esc(c.p.date || "—")}</span>${
       c.st === "held"
         ? ` · ${c.days > 0 ? `${tr("بعد")} <span class="num">${c.days}</span> ${tr("يوماً")}` : c.days === 0 ? tr("اليوم") : `${tr("فات موعده")} <span class="num">${-c.days}</span> ${tr("يوماً")}`}`
         : ""
     }</p></div>`;
  const dep = C.filter((c) => c.toDeposit),
    held = C.filter((c) => c.st === "held" && !c.toDeposit),
    inBank = C.filter((c) => c.st === "dep"),
    bnc = C.filter((c) => c.st === "bnc");
  const sec = (t, L, note) =>
    L.length
      ? `<h3>${t} <span class="num">${L.length}</span> · <span class="num">${money(L.reduce((a, c) => a + n(c.p.amount), 0))}</span></h3>${note ? `<p class="small muted" style="margin:0">${note}</p>` : ""}<div class="list">${L.map(chqRow).join("")}</div>`
      : "";
  return `<div class="top top-site"><div class="brand"><button class="backbtn" data-act="duesback" aria-label="${tr("رجوع")}">${lang === "en" ? "←" : "→"}</button><span class="eyebrow u">${esc(coName())}</span><h1>💰 ${tr("المستحقات والشيكات")}</h1></div><div class="row">${userChip()}</div></div>
   <div class="panel"><h2>${tr("المستحق على العملاء")}</h2>
    <div class="stats" style="grid-template-columns:repeat(5,minmax(0,1fr))"><div class="stat hl"><span class="small muted">${tr("الإجمالي")}</span><b class="num">${money(R.total)}</b></div>${AGE_B.map(
      ([, , l], i) =>
        `<div class="stat ${i >= 2 && R.T[i] ? "badst" : ""}"><span class="small muted"><span class="num">${l}</span> ${tr("يوماً")}</span><b class="num">${money(R.T[i])}</b></div>`,
    ).join("")}</div>
    <p class="small muted" style="margin:0">${tr("العمر يُحسب من أول يوم ظهرت فيه الدفعة مستحقة في التطبيق.")}</p>
    ${
      R.sites.length
        ? `<div class="tablewrap" style="overflow-x:auto"><table class="dtable"><tr><th>${tr("الموقع")}</th><th>${tr("العميل")}</th><th>${tr("المستحق")}</th>${AGE_B.map(([, , l]) => `<th class="num">${l}</th>`).join("")}</tr>
      ${R.sites.map((x) => `<tr data-act="duesgo" data-id="${x.s.id}" style="cursor:pointer"><td>${U(x.s.name)}</td><td>${U(x.s.client || x.s.owner || "—")}</td><td class="num"><b>${money(x.total)}</b></td>${x.b.map((v) => `<td class="num">${v ? money(v) : "—"}</td>`).join("")}</tr>`).join("")}</table></div>`
        : `<div class="empty">${tr("لا توجد مبالغ مستحقة الآن.")}</div>`
    }</div>
   <div class="panel"><h2>${tr("الشيكات")}</h2>
    ${C.length ? "" : `<div class="empty">${tr("لا توجد شيكات مؤجلة أو مرتجعة.")}</div>`}
    ${sec("⚠️ " + tr("للإيداع الآن"), dep, tr("تاريخها اليوم أو بعد يومين أو فات: أودعها في البنك ثم غيّر حالتها إلى «أُودع البنك»."))}
    ${sec(tr("شيكات مؤجلة"), held)}
    ${sec(tr("في البنك — بانتظار الصرف"), inBank)}
    ${sec("✕ " + tr("مرتجعة"), bnc, tr("الشيك المرتجع لا يُحسب مستلماً، ويرجع مبلغه إلى المستحق."))}</div>`;
}

/* ---------- work report: numbered, each against the one before ----------
   Each issued work report keeps its number, date, progress and stage counts per item (s.reps). The next one covers
   the days since, says what was done in them and what changed. Reissued the same day, it keeps its number. */
const repPrev = (s) => (s.reps || []).filter((r) => r.date < today()).slice(-1)[0] || null;
const repFrom = (s) => (repPrev(s) || {}).date || s.startDate || "";
const repNo = (s) => {
  const L = s.reps || [],
    last = L[L.length - 1];
  return last && last.date === today() ? last.no : L.length ? last.no + 1 : 1;
};
function repSnap(s) {
  return Object.fromEntries((s.items || []).map((it) => [it.id, STAGES.map(([k]) => Math.min(n(it[k]), n(it.qty)))]));
}
function repRecord(s, pct, internal) {
  const L = (s.reps || []).filter((r) => r.date !== today());
  s.reps = L.concat({ no: repNo(s), date: today(), pct, st: repSnap(s), int: !!internal });
}
// what was done since the last report: per item and stage, the units added
function repDone(s) {
  const prev = repPrev(s),
    out = [];
  (s.items || []).forEach((it) => {
    const was = (prev && prev.st && prev.st[it.id]) || STAGES.map(() => 0);
    STAGES.forEach(([k, l], i) => {
      const d = Math.min(n(it[k]), n(it.qty)) - n(was[i]);
      if (d > 0) out.push({ stage: l, item: it.name, d });
    });
  });
  return out;
}
// what holds the work up and is not ours: replies late at the consultant, issues marked as waiting on others, and lines written for this report
function repBlockers(s) {
  const out = [];
  (s.subs || [])
    .filter(subLate)
    .forEach((x) => out.push(`${x.code || ""} ${x.title || ""} — عند الاستشاري منذ ${daysSince(x.subDate)} يوماً بدون رد`.trim()));
  (s.issues || []).filter((x) => !isSnag(x) && x.ext && x.status !== "done").forEach((x) => out.push(x.text || "—"));
  String(s.repBlock || "")
    .split(/\n+/)
    .map((t) => t.trim())
    .filter(Boolean)
    .forEach((t) => out.push(t));
  return out;
}

/* ---------- budget against actual cost, per work (internal) ---------- */
const BUD = [
  ["alu", "الألمنيوم (قطاعات)"],
  ["glass", "الزجاج"],
  ["acc", "الإكسسوارات والسيليكون"],
  ["lab", "أجور العمال"],
  ["other", "أخرى"],
];
// which work and which budget line each purchase belongs to is kept per site (purMap), apart from the purchase itself
const purOf = (s, p) => (s.purMap || {})[p.id] || {};
function budCalc(s) {
  const rows = (s.scopes || []).filter(scopeIn).map((sc) => {
    const m = scopeMoney(sc),
      bud = sc.bud || {},
      act = { alu: 0, glass: 0, acc: 0, lab: 0, other: 0 };
    (s.purchases || []).forEach((p) => {
      const o = purOf(s, p);
      if (o.scope === sc.id) act[BUD.some((b) => b[0] === o.bud) ? o.bud : "other"] += n(p.amount);
    });
    (s.labor || []).forEach((l) => {
      if (l.scope === sc.id) act.lab += laborAmt(l);
    });
    const lines = BUD.map(([k, l]) => ({ k, l, b: n(bud[k]), a: r2s(act[k]) })),
      bt = r2s(lines.reduce((a, x) => a + x.b, 0)),
      at = r2s(lines.reduce((a, x) => a + x.a, 0));
    return { sc, net: m.net, lines, bt, at, profitB: r2s(m.net - bt), marginB: m.net ? Math.round(((m.net - bt) / m.net) * 100) : 0 };
  });
  const loosePur = (s.purchases || []).filter((p) => !(s.scopes || []).some((sc) => sc.id === purOf(s, p).scope)),
    looseLab = (s.labor || []).filter((l) => !(s.scopes || []).some((sc) => sc.id === l.scope));
  return { rows, loosePur, looseLab };
}
function budgetHtml(s) {
  if (!hasScopes(s)) return "";
  const B = budCalc(s),
    wsel = (cur, attr) =>
      `<select ${attr}><option value="">${tr("— الموقع كله —")}</option>${(s.scopes || []).map((w) => `<option value="${esc(w.id)}" ${cur === w.id ? "selected" : ""}>${esc(w.name || tr("عمل"))}</option>`).join("")}</select>`;
  return `<div class="panel"><h2>${tr("الميزانية مقابل الفعلي لكل عمل")}</h2>
   <p class="small muted" style="margin:0">${tr("اكتب ميزانية كل بند عند عرض السعر، ثم حدّد لكل فاتورة شراء وكل أجر عمّال العمل الذي يخصه. يظهر التنبيه بالأحمر عند تجاوز الميزانية.")}</p>
   ${B.rows
     .map(
       (
         r,
         ri,
       ) => `<div class="entry bud"><div class="full row" style="justify-content:space-between"><b>${esc(r.sc.name || tr("عمل"))}</b><span class="small">${tr("قبل الضريبة")} <b class="num">${money(r.net)}</b></span></div>
     ${r.lines
       .map((x) => {
         const over = x.b > 0 && x.a > x.b,
           pct = x.b ? Math.min(100, Math.round((x.a / x.b) * 100)) : 0;
         return `<div class="full"><div class="row" style="justify-content:space-between;gap:8px"><span class="small"><b>${tr(x.l)}</b> · ${tr("الفعلي")} <span class="num">${money(x.a)}</span></span><label class="small" style="flex-direction:row;align-items:center;gap:6px">${tr("الميزانية")}<input id="bud-${r.sc.id}-${x.k}" data-bud="${esc(r.sc.id)}.${x.k}" type="number" inputmode="decimal" min="0" value="${x.b || ""}" placeholder="0" style="width:110px"></label></div>
         ${x.b ? `<div class="bar"><i style="width:${pct}%;background:${over ? "var(--bad)" : "var(--good)"}"></i></div>${over ? `<span class="small" style="color:var(--bad)">${tr("تجاوز الميزانية بـ")} <span class="num">${money(r2s(x.a - x.b))}</span> (<span class="num">${Math.round(((x.a - x.b) / x.b) * 100)}%</span>)</span>` : ""}` : ""}</div>`;
       })
       .join("")}
     <p class="full small" style="margin:0">${tr("الميزانية")} <b class="num">${money(r.bt)}</b> · ${tr("المصروف")} <b class="num">${money(r.at)}</b>${r.bt ? ` · ${tr("الربح المتوقع")} <b class="num" style="color:${r.profitB >= 0 ? "var(--good)" : "var(--bad)"}">${money(r.profitB)}</b> (<span class="num">${r.marginB}%</span>)` : ""}</p></div>`,
     )
     .join("")}
   ${
     B.loosePur.length || B.looseLab.length
       ? `<h3>${tr("لم تُحدد لأي عمل")}</h3><p class="small muted" style="margin:0">${tr("اختر البند أولاً ثم العمل.")}</p><div class="list">${B.loosePur
           .map(
             (
               p,
             ) => `<div class="entry"><p class="full small" style="margin:0"><b>${U(p.supplier || p.desc || tr("فاتورة"))}</b> · <span class="num">${esc(p.date || "")}</span> · <b class="num">${money(p.amount)}</b></p>
       <label>${tr("البند")}<select data-pm="${esc(p.id)}.bud">${BUD.filter((b) => b[0] !== "lab")
         .map(([k, l]) => `<option value="${k}" ${(purOf(s, p).bud || "other") === k ? "selected" : ""}>${tr(l)}</option>`)
         .join("")}</select></label>
       <label>${tr("العمل")}${wsel(purOf(s, p).scope || "", `data-pm="${esc(p.id)}.scope"`)}</label></div>`,
           )
           .join("")}${B.looseLab
           .map(
             (
               l,
             ) => `<div class="entry"><p class="full small" style="margin:0"><b>${U(l.desc || tr("أجور عمال"))}</b> · <span class="num">${esc(l.date || "")}</span> · <b class="num">${money(laborAmt(l))}</b></p>
       <label class="full">${tr("العمل")}${wsel(l.scope || "", `data-lw="${esc(l.id)}"`)}</label></div>`,
           )
           .join("")}</div>`
       : ""
   }
   ${
     (s.purchases || []).some((p) => purOf(s, p).scope)
       ? `<details><summary class="small">${tr("الفواتير الموزعة على الأعمال")}</summary><div class="list">${(s.purchases || [])
           .filter((p) => purOf(s, p).scope)
           .map(
             (
               p,
             ) => `<div class="entry"><p class="full small" style="margin:0"><b>${U(p.supplier || p.desc || "")}</b> · <b class="num">${money(p.amount)}</b></p>
       <label>${tr("العمل")}${wsel(purOf(s, p).scope || "", `data-pm="${esc(p.id)}.scope"`)}</label>
       <label>${tr("البند")}<select data-pm="${esc(p.id)}.bud">${BUD.filter((b) => b[0] !== "lab")
         .map(([k, l]) => `<option value="${k}" ${(purOf(s, p).bud || "other") === k ? "selected" : ""}>${tr(l)}</option>`)
         .join("")}</select></label></div>`,
           )
           .join("")}</div></details>`
       : ""
   }</div>`;
}

/* ---------- answers from links, put back if a save went over them ---------- */
let linkSyncAt = 0;
async function linkSync(force) {
  if (!window.__vo || !window.__vo.answers || S.mode !== "db" || !(isAdmin() || isEng())) return;
  if (!force && Date.now() - linkSyncAt < 5 * 60e3) return;
  linkSyncAt = Date.now();
  let A;
  try {
    A = await window.__vo.answers();
  } catch (e) {
    return;
  }
  const dub = (t) => {
    const d = new Date(new Date(t).getTime() + 4 * 3600e3).toISOString();
    return [d.slice(0, 10), d.slice(11, 16)];
  };
  const touched = new Set();
  (A.vo || []).forEach((l) => {
    const s = S.sites[l.site_id],
      x = s && (s.extras || []).find((e) => e.id === l.extra_id);
    if (!x || x.clientAns) return;
    const [d, h] = dub(l.answered_at);
    Object.assign(x, { clientAns: l.answer, clientBy: l.answered_by, clientAt: `${d} ${h}` });
    if (l.answer === "ok") x.status = "ok";
    touched.add(s);
  });
  (A.sub || []).forEach((l) => {
    const s = S.sites[l.site_id],
      x = s && (s.subs || []).find((e) => e.id === l.sub_id);
    if (!x || x.reviewer || String(x.rev ?? "") !== String(l.rev ?? "")) return;
    Object.assign(x, {
      status: l.code === "A" ? "ok" : l.code === "B" ? "okc" : "rej",
      revCode: l.code,
      reviewer: l.answered_by,
      replyDate: dub(l.answered_at)[0],
      note: l.note || x.note || "",
      replyFileId: l.file_id || "",
      viaLink: true,
    });
    touched.add(s);
  });
  touched.forEach((s) => save(s));
  if (touched.size) render();
}
