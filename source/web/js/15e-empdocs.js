/* ---------- employee documents (Dec 2026): Emirates ID (front and back), passport, work permit, residence ----------
   One row per person in emp_docs (perms-setup.sql). Hesham and GM always see them; anyone else only with the
   «employee documents» right ticked on his account. A person is made from his Emirates ID: the name comes from the ID
   only; the other documents never change it. Each picture is read for its number and dates, then checked by hand.
   Pictures are private, opened only by those with the right. */
const DOC_T = [
  ["eid", "الهوية", "الهوية الإماراتية"],
  ["pass", "الجواز", "جواز السفر"],
  ["wp", "بطاقة العمل", "بطاقة العمل"],
  ["res", "الإقامة", "الإقامة"],
];
const myFlags = () => (S.user ? users().find((u) => u.id === S.user.id) || {} : {});
// a right person by person: Hesham and GM always; others while ticked on their account
function hasPerm(p) {
  if (S.mode !== "db") return isAdmin();
  if (cuEditor()) return true;
  return !!myFlags()[p === "docs" ? "permDocs" : "permPay"];
}
S.ed = S.ed || {};
const edList = () =>
  Object.entries(S.ed)
    .map(([id, d]) => ({ id, ...d }))
    .filter((e) => e.active !== false)
    .sort((a, b) => edWorst(a) - edWorst(b) || String(a.name || "").localeCompare(String(b.name || "")));
const docShort = (k, d) => (d && d.label) || (DOC_T.find((x) => x[0] === k) || [k, k])[1];
const docLabel = (k, d) => (d && d.label) || (DOC_T.find((x) => x[0] === k) || [k, k, k])[2];
const docDays = (d) => (d && /^\d{4}-\d{2}-\d{2}$/.test(d.exp || "") ? -daysSince(d.exp) : null);
// red: ended or under a month; yellow: within two months; green: more
const docColor = (d) => {
  const n0 = docDays(d);
  return n0 == null ? "" : n0 < 30 ? "r" : n0 <= 60 ? "y" : "g";
};
const COLS = {
  r: ["var(--bad)", "#fbe9e7", "#8c1d15"],
  y: ["#a15c00", "#fff3d6", "#7a4a00"],
  g: ["var(--good)", "#dff3e6", "#0f5c34"],
  "": ["#9aa7ad", "#eef0ef", "#46524b"],
};
function edWorst(e) {
  const v = Object.values(e.docs || {})
    .map(docDays)
    .filter((x) => x != null);
  return v.length ? Math.min(...v) : 1e9;
}
function edDue() {
  const out = [];
  edList().forEach((e) =>
    Object.entries(e.docs || {}).forEach(([k, d]) => {
      const n0 = docDays(d);
      if (n0 != null && n0 <= 60) out.push({ e, k, d, days: n0 });
    }),
  );
  return out.sort((a, b) => a.days - b.days);
}
const dayTxt = (n0) =>
  n0 < 0 ? `${tr("منتهية منذ")} ${-n0} ${tr("يوماً")}` : n0 === 0 ? tr("تنتهي اليوم") : `${tr("بعد")} ${n0} ${tr("يوماً")}`;
const edKeys = (e) => [...DOC_T.map((x) => x[0]), ...Object.keys(e.docs || {}).filter((k) => !DOC_T.some((x) => x[0] === k))];
const edFiles = (k, d) => (d ? [d.fileId, k === "eid" ? d.backId : null].filter(Boolean) : []);
let edT = {};
function edSave(id) {
  clearTimeout(edT[id]);
  edT[id] = setTimeout(() => {
    delete edT[id];
    const d = S.ed[id];
    if (d)
      db.doc("emp_docs/" + id)
        .set(JSON.parse(JSON.stringify(d)))
        .catch(() => toast("تعذر حفظ الوثائق"));
  }, 500);
}
function edMerge(docs) {
  const next = {};
  docs.forEach((d) => (next[d.id] = JSON.parse(JSON.stringify(d.data() || {}))));
  Object.keys(edT).forEach((id) => {
    if (S.ed[id]) next[id] = S.ed[id]; // an edit not yet saved stays
  });
  S.ed = next;
  S.edLoaded = true;
}
function homeDocsStrip() {
  if (!hasPerm("docs") || !S.edLoaded) return "";
  const D = edDue();
  if (!D.length) return ""; // nothing near: the home screen stays clean
  // the nearest three by name, one line each; beyond that a count
  const red = D[0].days < 30,
    top = D.slice(0, 3),
    more = D.length - top.length,
    one = top.length === 1 ? ` data-id="${esc(D[0].e.id)}"` : "";
  return `<button class="duealert ${red ? "" : "duewarn"}" data-act="edopen"${one} style="width:100%;text-align:start;display:flex;flex-direction:column;gap:4px">${top
    .map(
      (x) =>
        `<span>🪪 <b>${tr(docLabel(x.k, x.d))} <bdi>${esc(x.e.name || "")}</bdi></b> · <span style="color:var(${x.days < 30 ? "--bad" : "--warn"})">${dayTxt(x.days)}</span></span>`,
    )
    .join("")}${more ? `<span class="small muted">${tr("و")}<b class="num">${more}</b> ${tr("غيرها")}</span>` : ""}</button>`;
}
const chipC = (c) => (c === "r" ? "bad" : c === "y" ? "ex" : c === "g" ? "done" : "");

/* ---------- the list ---------- */
function empDocsView() {
  if (S.edCur && S.ed[S.edCur]) return empView(S.edCur) + edSheets();
  const L = edList(),
    D = edDue(),
    red = D.filter((x) => x.days < 30).length,
    yel = D.length - red,
    all = L.reduce((a, e) => a + Object.values(e.docs || {}).filter((d) => d.exp).length, 0),
    f = S.edF || "all",
    shown = f === "all" ? L : L.filter((e) => Object.values(e.docs || {}).some((d) => ["r", "y"].includes(docColor(d))));
  return `<div class="top top-site"><div class="brand"><button class="backbtn" data-act="edback" aria-label="${tr("رجوع")}">${lang === "en" ? "←" : "→"}</button><span class="eyebrow u">${esc(coName())}</span><h1>🪪 ${tr("وثائق الموظفين")}</h1></div><div class="row">${userChip()}</div></div>
   <div class="panel">
    <div class="stats" style="grid-template-columns:repeat(3,minmax(0,1fr))"><div class="stat ${red ? "badst" : ""}"><span class="small muted">${tr("منتهية أو أقل من شهر")}</span><b class="num">${red}</b></div><div class="stat"><span class="small muted">${tr("خلال شهرين")}</span><b class="num">${yel}</b></div><div class="stat"><span class="small muted">${tr("سليمة")}</span><b class="num">${Math.max(0, all - D.length)}</b></div></div>
    <div class="row" style="gap:6px"><button class="${f === "all" ? "primary" : "ghost"} small" data-act="edf" data-k="all">${tr("الكل")}</button><button class="${f === "due" ? "primary" : "ghost"} small" data-act="edf" data-k="due">${tr("تحتاج تجديداً")}</button></div>
    ${
      shown.length
        ? `<div class="list">${shown
            .map(
              (
                e,
              ) => `<button class="entry" data-act="edemp" data-id="${esc(e.id)}" style="text-align:start;cursor:pointer;display:grid"><div class="full row" style="justify-content:space-between"><b>${U(e.name || "—")}</b><span class="small muted">${U(e.job || "")}</span></div>
          <div class="full row" style="gap:6px;flex-wrap:wrap">${
            Object.entries(e.docs || {})
              .filter(([, d]) => d.exp)
              .map(
                ([k, d]) =>
                  `<span class="chip ${chipC(docColor(d))}">${tr(docShort(k, d))} · <bdi dir="ltr" style="display:inline-block;direction:ltr">${esc(d.exp)}</bdi></span>`,
              )
              .join("") || `<span class="small muted">${tr("لا توجد وثائق بعد")}</span>`
          }</div></button>`,
            )
            .join("")}</div>`
        : `<div class="empty">${L.length ? tr("لا توجد وثائق تحتاج تجديداً.") : tr("لا يوجد موظفون بعد. ارفع هوية موظف لإنشاء ملفه.")}</div>`
    }
    <div class="row"><button class="primary" data-act="edneweid" data-cam="1">🪪 ${tr("موظف جديد — صوّر هويته")}</button><button data-act="edneweid">${tr("من الجوال")}</button></div>
    <p class="small muted" style="margin:0">${tr("الاسم يُؤخذ من الهوية الإماراتية فقط. التطبيق يقرأ الاسم والرقم والتاريخين، وأنت تراجع قبل الحفظ.")}</p>
    <div class="row"><button class="${S.busy === "eds" ? "busy" : ""}" data-act="edstmt" ${S.busy ? "disabled" : ""}>📄 ${tr("كشف PDF")}</button>${
      S.lastPdf === "eds" && window.__lastFile
        ? `${navigator.canShare ? `<button data-act="sharefile">📤 ${tr("مشاركة (واتساب…)")}</button>` : ""}<button data-act="dlagain">⬇️ ${tr("تحميل مرة أخرى")}</button>`
        : ""
    }${cuEditor() && window.__push && window.__push.docsTest ? `<button class="ghost ${S.busy === "edt" ? "busy" : ""}" data-act="edpushtest" ${S.busy ? "disabled" : ""}>🔔 ${tr("جرّب إشعار الوثائق")}</button>` : ""}</div>
    ${S.edPushRes ? `<div class="notice small"><span>${S.edPushRes}</span></div>` : ""}</div>${edSheets()}`;
}

/* ---------- one person ---------- */
const slotBox = (fid, type, label, ratio, cap) =>
  fid
    ? type === "pdf"
      ? `<div style="aspect-ratio:${ratio};border-radius:12px;background:var(--surface);border:1px solid var(--line);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px">📄<span class="small">${tr("ملف PDF")}</span></div>`
      : `<img src="${blobUrl(fid)}" alt="${esc(label)}" data-act="viewdoc" data-k="img" data-id="${fid}" style="width:100%;aspect-ratio:${ratio};object-fit:cover;border-radius:12px;cursor:zoom-in;border:1px solid var(--line)">`
    : `<div style="aspect-ratio:${ratio};${cap ? `max-height:${cap}px;` : ""}border-radius:12px;background:var(--surface);border:1.5px dashed var(--line);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px" class="muted"><svg aria-hidden="true" width="34" height="24" viewBox="0 0 34 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="1" y="1" width="32" height="22" rx="3"></rect><circle cx="10" cy="10" r="3.5"></circle><path d="M5 18c1.5-3 8.5-3 10 0M19 8h10M19 12h10M19 16h6"></path></svg><span class="small">${esc(label)}</span></div>`;
function empView(id) {
  const e = S.ed[id],
    docs = e.docs || {},
    keys = edKeys(e),
    cur = keys.includes(S.edTab) ? S.edTab : "eid",
    d = docs[cur] || {},
    c = docColor(d),
    n0 = docDays(d),
    [fg, bg] = COLS[c],
    nDocs = Object.values(docs).filter((x) => x.exp || x.fileId).length;
  const total = d.issue && d.exp ? Math.max(1, -daysSince(d.exp) + daysSince(d.issue)) : null,
    used = n0 == null ? 0 : n0 < 0 ? 100 : total ? Math.min(100, Math.round((daysSince(d.issue) / total) * 100)) : 0;
  const up = (act, l) =>
    `<button class="small" data-act="${act}" data-k="${cur}" data-cam="1">📷 ${l}</button><button class="small ghost" data-act="${act}" data-k="${cur}">${tr("من الجوال")}</button>`;
  return `<div class="top top-site"><div class="brand"><button class="backbtn" data-act="edlist" aria-label="${tr("رجوع")}">${lang === "en" ? "←" : "→"}</button><span class="eyebrow">${tr("وثائق الموظفين")}</span>
    <div class="row" style="gap:10px;align-items:center;flex-wrap:nowrap"><span style="width:44px;height:44px;border-radius:50%;background:#e8f3ec;color:#0f5c34;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:18px;flex:none">${esc(
      String(e.name || "؟")
        .trim()
        .charAt(0),
    )}</span><span><h1 style="margin:0">${U(e.name || "—")}</h1><span class="small">${U(e.job || "")}${e.job ? " · " : ""}<span class="num">${nDocs}</span> ${tr("وثائق")}</span></span></div></div><div class="row">${userChip()}</div></div>
   <div class="panel" style="padding:6px"><div style="display:grid;grid-template-columns:repeat(${Math.min(4, keys.length)},minmax(0,1fr));gap:4px">${keys
     .map((k) => {
       const on = k === cur,
         dc = COLS[docColor(docs[k])][0];
       return `<button data-act="edtab" data-k="${k}" style="min-height:48px;border-radius:12px;border:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;font-weight:600;font-size:12px;${on ? "background:var(--accent);color:#fff" : "background:transparent"}"><span style="width:8px;height:8px;border-radius:50%;background:${dc}"></span>${tr(docShort(k, docs[k]))}</button>`;
     })
     .join("")}</div></div>
   <div class="panel" style="gap:12px">
    <div class="row" style="justify-content:space-between;align-items:center;flex-wrap:nowrap"><span><b style="font-size:17px">${tr(docLabel(cur, d))}</b><br><span class="small muted">${cur === "eid" ? tr("وجهان: أمامي وخلفي") : cur === "pass" ? tr("صفحة البيانات فقط") : tr("صفحة واحدة")}</span></span>
     ${n0 != null ? `<span style="min-width:62px;height:62px;border-radius:50%;display:flex;flex-direction:column;align-items:center;justify-content:center;background:${bg};color:${COLS[c][2]};border:3px solid ${fg};flex:none"><b class="num" style="font-size:19px;line-height:1">${Math.abs(n0)}</b><span style="font-size:10px">${n0 < 0 ? tr("يوم تأخير") : tr("يوماً باقية")}</span></span>` : `<span class="chip ${d.fileId ? "done" : ""}">${d.fileId ? "✓ " + tr("محفوظة") : tr("لم تُسجّل")}</span>`}</div>
    ${
      cur === "eid"
        ? `<div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px"><div style="display:flex;flex-direction:column;gap:6px">${slotBox(d.fileId, d.fileType, tr("الوجه الأمامي"), "1.586")}<div class="row" style="gap:4px">${up("edfile", tr("الأمامي"))}</div></div>
       <div style="display:flex;flex-direction:column;gap:6px">${slotBox(d.backId, d.backType, tr("الوجه الخلفي"), "1.586")}<div class="row" style="gap:4px">${up("edback2", tr("الخلفي"))}</div></div></div>`
        : `<div style="display:flex;flex-direction:column;gap:6px">${slotBox(d.fileId, d.fileType, tr(cur === "pass" ? "صفحة البيانات" : docLabel(cur, d)), cur === "pass" ? "1.42" : "0.75", 300)}<div class="row" style="gap:4px">${up("edfile", tr("تصوير الصفحة"))}</div></div>`
    }
    <div style="display:flex;flex-direction:column;gap:6px"><div class="row small" style="justify-content:space-between"><span>${tr("الإصدار")} <bdi dir="ltr" style="display:inline-block;direction:ltr"><b>${esc(d.issue || "—")}</b></bdi></span><span>${tr("الانتهاء")} <bdi dir="ltr" style="display:inline-block;direction:ltr"><b>${esc(d.exp || "—")}</b></bdi></span></div>
     ${n0 != null ? `<div style="height:8px;border-radius:5px;background:var(--line);overflow:hidden;direction:ltr"><div style="height:100%;width:${used}%;background:${fg}"></div></div><span class="small muted">${n0 < 0 ? tr("انتهت — ابدأ التجديد وارفع الصورة الجديدة") : `${tr("مضى")} <span class="num">${used}%</span> ${tr("من مدتها")} · ${dayTxt(n0)}`}</span>` : ""}</div>
    <div class="grid2"><label>${tr("تاريخ الإصدار")}<input id="ed-${esc(id)}-${cur}-i" data-edd="${cur}.issue" type="date" value="${esc(d.issue || "")}"></label><label>${tr("تاريخ الانتهاء")}<input id="ed-${esc(id)}-${cur}-e" data-edd="${cur}.exp" type="date" value="${esc(d.exp || "")}"></label></div>
    <label>${tr(cur === "eid" ? "رقم الهوية" : cur === "pass" ? "رقم الجواز" : cur === "wp" ? "رقم بطاقة العمل" : "الرقم")}<input id="ed-${esc(id)}-${cur}-no" data-edd="${cur}.no" dir="ltr" value="${esc(d.no || "")}"></label>
    <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px"><button data-act="eddlopen" data-k="${cur}" style="min-height:52px">⬇️<br>${tr("تنزيل")}</button><button data-act="eddlopen" data-k="${cur}" style="min-height:52px">📤<br>${tr("واتساب")}</button><button class="primary" data-act="edrenew" data-k="${cur}" ${d.exp ? "" : "disabled"} style="min-height:52px">✓<br>${tr("جُدّدت")}</button></div>
    ${(d.hist || []).length ? `<p class="small muted" style="margin:0">${tr("السابق")}: ${d.hist.map((h) => `<bdi dir="ltr" style="display:inline-block;direction:ltr">${esc(h.issue || "?")} → ${esc(h.exp || "?")}</bdi>`).join(" · ")}</p>` : ""}
   </div>
   <div class="panel"><div class="row" style="justify-content:space-between;align-items:center;flex-wrap:nowrap"><span><b>${tr("ملف واحد لكل وثائقه")}</b><br><span class="small muted">${tr("اختر الوثائق، والهوية بوجهيها في صفحة واحدة")}</span></span><button data-act="eddlopen" data-k="*">📎 ${tr("للمندوب")}</button></div>
   <div class="row"><input id="ed-newdoc" placeholder="${tr("وثيقة أخرى: تأمين، رخصة قيادة…")}" style="flex:1"><button data-act="edadddoc">+ ${tr("وثيقة")}</button></div>
   <button class="ghost danger small ${S.armed === "ed" + id ? "armed" : ""}" data-act="eddel">${S.armed === "ed" + id ? tr("تأكيد: إخفاء هذا الموظف") : tr("إخفاء الموظف (ترك العمل)")}</button></div>`;
}

/* ---------- sheets: check what was read; choose what to download or share ---------- */
function edSheets() {
  return edReviewSheet() + edDlSheet() + edShareSheet();
}
function edReviewSheet() {
  const R = S.edRev;
  if (!R) return "";
  const isEid = R.kind === "eid",
    f = R.f;
  const list = edList();
  const fld = (k, l, type, dir) =>
    `<label>${tr(l)}<input id="edr-${k}" data-edr="${k}" ${type ? `type="${type}"` : ""} ${dir ? `dir="${dir}"` : ""} value="${esc(f[k] || "")}"></label>`;
  return `<div class="sheet" role="dialog" aria-label="${tr("مراجعة الوثيقة")}"><div class="row" style="justify-content:space-between"><h3>🔎 ${tr("راجع ما قُرئ")} — ${tr(docLabel(R.kind, ((S.ed[R.emp] || {}).docs || {})[R.kind]))}</h3><button class="ghost" data-act="edrevx" aria-label="${tr("إغلاق")}">✕</button></div>
   ${R.reading ? `<p class="small">${tr("جارٍ قراءة الوثيقة…")}</p>` : R.err ? `<p class="small" style="color:var(--bad)">${esc(R.err)}</p>` : `<p class="small muted" style="margin:0">${tr("صحّح أي خطأ ثم احفظ.")}</p>`}
   ${R.kind === "eid" && R.side === "back" ? `<p class="small" style="margin:0">ℹ️ ${tr("هذه الصورة للوجه الخلفي، ستُحفظ في خانة الخلفي.")}</p>` : ""}
   ${R.share ? `<label>${tr("نوع الوثيقة")}<select data-edr="kind">${DOC_T.map(([k, , l]) => `<option value="${k}" ${R.kind === k ? "selected" : ""}>${tr(l)}</option>`).join("")}</select></label>` : ""}
   ${isEid ? `<div class="grid2">${fld("nameAr", "الاسم بالعربي")}${fld("nameEn", "الاسم بالإنجليزي", "", "ltr")}</div>` : ""}
   <div class="grid2">${fld("issue", "تاريخ الإصدار", "date")}${fld("exp", "تاريخ الانتهاء", "date")}</div>
   ${fld("no", isEid ? "رقم الهوية" : "الرقم", "", "ltr")}${isEid ? fld("job", "الوظيفة") : ""}
   ${
     R.fixed
       ? ""
       : `<label>${tr("الموظف")}<select data-edr="emp">${isEid ? `<option value="" ${!R.emp ? "selected" : ""}>${tr("➕ موظف جديد باسم الهوية")}</option>` : `<option value="">${tr("— اختر الموظف —")}</option>`}${list.map((e) => `<option value="${esc(e.id)}" ${R.emp === e.id ? "selected" : ""}>${esc(e.name || "—")}</option>`).join("")}</select></label>
     ${R.guess ? `<p class="small muted" style="margin:0">${tr("اقترحت الموظف الأقرب حسب الاسم أو الرقم في الوثيقة.")}</p>` : ""}`
   }
   <div class="row"><button class="primary big" data-act="edrevok" ${R.reading ? "disabled" : ""}>✓ ${tr("حفظ")}</button></div></div>`;
}
function edDlSheet() {
  const D = S.edDl;
  if (!D || !S.ed[D.id]) return "";
  const e = S.ed[D.id],
    have = edKeys(e).filter((k) => edFiles(k, (e.docs || {})[k]).length),
    all = have.length && have.every((k) => D.sel[k]);
  return `<div class="sheet" role="dialog" aria-label="${tr("تنزيل أو مشاركة")}"><div class="row" style="justify-content:space-between"><h3>⬇️ ${tr("اختر الوثائق")} — ${U(e.name || "")}</h3><button class="ghost" data-act="eddlx" aria-label="${tr("إغلاق")}">✕</button></div>
   ${
     have.length
       ? `<label style="flex-direction:row;align-items:center;gap:10px;min-height:44px"><input type="checkbox" data-edsel="*" ${all ? "checked" : ""} style="width:22px;height:22px"><b>${tr("الكل")}</b></label>
     ${have
       .map(
         (k) =>
           `<label style="flex-direction:row;align-items:center;gap:10px;min-height:44px"><input type="checkbox" data-edsel="${k}" ${D.sel[k] ? "checked" : ""} style="width:22px;height:22px">${tr(docLabel(k, e.docs[k]))}${k === "eid" ? ` <span class="small muted">(${tr("الأمامي والخلفي في صفحة واحدة")})</span>` : ""}</label>`,
       )
       .join("")}
     <div class="row"><button class="primary big ${S.busy === "edb" ? "busy" : ""}" data-act="edbundle" ${S.busy || !have.some((k) => D.sel[k]) ? "disabled" : ""}>📄 ${S.busy === "edb" ? tr("جارٍ التجهيز…") : tr("ملف PDF واحد")}</button><button class="big ${S.busy === "edr" ? "busy" : ""}" data-act="edrnw" ${S.busy || !have.some((k) => D.sel[k]) ? "disabled" : ""}>🔄 ${S.busy === "edr" ? tr("جارٍ التجهيز…") : tr("ملف التجديد")}</button></div>
     <p class="small muted" style="margin:0">${tr("«ملف التجديد»: الوثائق في ملف PDF، والصورة الشخصية ملف منفصل بجودتها الأصلية، يُرسلان معاً. صور الوثائق مضغوطة بدقة عالية تبقى فيها الكتابة واضحة.")}</p>
     ${S.lastPdf === "edb:" + D.id && window.__lastFile ? `<div class="notice small"><span>✓ ${tr("ملف PDF جاهز.")}</span></div><div class="row">${navigator.canShare ? `<button class="primary big" data-act="sharefile">📤 ${tr("مشاركة (واتساب…)")}</button>` : ""}<button class="big" data-act="dlagain">⬇️ ${tr("تحميل مرة أخرى")}</button></div>` : ""}
     ${S.lastPdf === "edr:" + D.id && window.__lastFiles ? `<div class="notice small"><span>✓ ${tr("ملف التجديد جاهز")}: <span class="num">${window.__lastFiles.length}</span> ${tr("ملف")}</span></div><div class="row">${navigator.canShare ? `<button class="primary big" data-act="edshareall">📤 ${tr("مشاركة (واتساب…)")}</button>` : ""}</div>` : ""}`
       : `<p class="small">${tr("لا توجد صور وثائق لهذا الموظف بعد.")}</p>`
   }</div>`;
}
function edShareSheet() {
  if (!S.edShareFile || S.edRev) return "";
  return `<div class="sheet" role="dialog" aria-label="${tr("وثيقة مشاركة")}"><div class="row" style="justify-content:space-between"><h3>📥 ${tr("وثيقة وصلت من المشاركة")}</h3><button class="ghost" data-act="edsharex" aria-label="${tr("إغلاق")}">✕</button></div>
   <p class="small" style="margin:0">${esc(S.edShareFile.name || "")}</p><div class="row"><button class="primary big" data-act="edsharego">🔎 ${tr("اقرأها وأضفها")}</button></div></div>`;
}

/* ---------- keeping documents as they are: no shrinking, same file type ---------- */
const extOf = (f) =>
  (/\.([a-z0-9]{2,5})$/i.exec(f.name || "") || [, ""])[1].toLowerCase() ||
  { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf", "image/heic": "heic" }[f.type] ||
  "jpg";
async function edUpload(file) {
  if (!assets) {
    toast("رفع الصور غير متاح في هذا العرض");
    return null;
  }
  let r;
  try {
    r = await assets.upload(file); // the original bytes, as they came
  } catch (e) {
    const c = e && e.code;
    toast(
      c === "too_large"
        ? "الملف كبير جداً"
        : c === "rate_limited"
          ? "محاولات كثيرة، انتظر قليلاً"
          : "تعذر رفع الملف (" + (c || (e && e.message) || "خطأ") + ")",
    );
    throw Object.assign(new Error("shown"), { shown: true });
  }
  const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name || "");
  return { id: r.id, type: isPdf ? "pdf" : "image", mime: file.type || (isPdf ? "application/pdf" : "image/jpeg"), ext: extOf(file) };
}

/* ---------- reading a picture ---------- */
const NOR = (v) =>
  String(v || "")
    .toLowerCase()
    .replace(/[^a-z؀-ۿ ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
function edGuess(name) {
  const w = NOR(name)
    .split(" ")
    .filter((x) => x.length > 1);
  if (!w.length) return "";
  let best = "",
    score = 0;
  edList().forEach((e) => {
    const hay = NOR([e.name, e.nameAr, e.nameEn].join(" "));
    const sc = w.filter((x) => hay.includes(x)).length;
    if (sc > score) {
      score = sc;
      best = e.id;
    }
  });
  return score >= Math.min(2, w.length) ? best : "";
}
async function edReadFile(file, kind) {
  if (window.__edReadStub) return window.__edReadStub(kind);
  let img = file;
  if (file.type === "application/pdf" || /\.pdf$/i.test(file.name || "")) img = (await pdfPages(file, 1))[0];
  if (!canRead || !sample) throw new Error(tr("القراءة التلقائية غير متاحة، أدخل البيانات يدوياً"));
  const pic = await compress(img, 1600);
  const ask =
    kind === "eid"
      ? `هذه صورة الوجه الأمامي لبطاقة الهوية الإماراتية. استخرج: الاسم بالعربي كما هو مكتوب، والاسم بالإنجليزي، ورقم الهوية (784-XXXX-XXXXXXX-X)، وتاريخ الإصدار وتاريخ الانتهاء بصيغة YYYY-MM-DD، والمهنة إن كانت مكتوبة. أجب بـ JSON فقط: {"kind":"eid","nameAr":"","nameEn":"","no":"","issue":"","exp":"","job":""}. اترك الحقل فارغاً إذا لم يكن واضحاً.`
      : `هذه صورة وثيقة رسمية لموظف في الإمارات${kind ? "" : ": حدّد نوعها (eid هوية إماراتية، pass جواز سفر، wp بطاقة عمل، res إقامة)"}. استخرج: رقم الوثيقة، وتاريخ الإصدار وتاريخ الانتهاء بصيغة YYYY-MM-DD، واسم صاحبها كما هو مكتوب، والمهنة إن وُجدت. أجب بـ JSON فقط: {"kind":"${kind || "eid|pass|wp|res"}","no":"","issue":"","exp":"","name":"","nameAr":"","nameEn":"","job":""}. اترك الحقل فارغاً إذا لم يكن واضحاً.`;
  return sample.json(ask, { images: [pic], cache: false });
}
const okDate = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v || "") ? v : "");
// upload the picture, read it, and open the check sheet
async function edIntake(file, kind, empId, share) {
  S.edRev = { kind: kind || "eid", f: {}, emp: empId || "", fixed: !!empId, reading: true, share: !!share };
  render();
  try {
    const r = await edUpload(file);
    if (!r) {
      S.edRev = null;
      return render();
    }
    S.edRev.file = r;
  } catch (err) {
    S.edRev = null;
    if (!err.shown) toast("تعذر رفع الملف");
    return render();
  }
  try {
    const d = (await edReadFile(file, kind)) || {};
    const k = ["eid", "pass", "wp", "res"].includes(d.kind) && (!kind || share) ? d.kind : S.edRev.kind;
    Object.assign(S.edRev, {
      kind: k,
      side: k === "eid" && d.side === "back" ? "back" : "front",
      f: {
        nameAr: String(d.nameAr || "").slice(0, 80),
        nameEn: String(d.nameEn || d.name || "").slice(0, 80),
        no: String(d.no || "").slice(0, 40),
        issue: okDate(d.issue),
        exp: okDate(d.exp),
        job: String(d.job || "").slice(0, 60),
      },
    });
    if (!S.edRev.fixed) {
      const no = S.edRev.f.no.replace(/\D/g, "");
      const byNo =
        k === "eid" && no ? edList().find((e) => ((e.docs || {}).eid || {}).no && e.docs.eid.no.replace(/\D/g, "") === no) : null;
      S.edRev.emp = byNo ? byNo.id : edGuess(S.edRev.f.nameAr || S.edRev.f.nameEn || d.name);
      S.edRev.guess = !!S.edRev.emp;
    }
  } catch (err) {
    S.edRev.err = (err && err.message) || tr("تعذرت القراءة، أدخل البيانات يدوياً");
  }
  S.edRev.reading = false;
  render();
}
function edRevSave() {
  const R = S.edRev;
  if (!R || !R.file) return;
  const f = R.f;
  let id = R.emp;
  if (R.kind === "eid") {
    const nm = String(f.nameAr || f.nameEn || "").trim();
    if (!nm) return toast("اكتب الاسم كما في الهوية");
    if (!id) {
      id = uid();
      S.ed[id] = { docs: {} };
    }
    // the name comes from the Emirates ID only
    Object.assign(S.ed[id], { name: nm, nameAr: f.nameAr || "", nameEn: f.nameEn || "", src: "eid" });
    if (f.job && !S.ed[id].job) S.ed[id].job = f.job;
  } else if (!id || !S.ed[id]) return toast("اختر الموظف");
  const e = S.ed[id];
  e.docs = e.docs || {};
  const old = e.docs[R.kind] || {};
  // the ID's back read as such goes in the back slot
  const F = R.file,
    pic =
      R.kind === "eid" && R.side === "back"
        ? { backId: F.id, backType: F.type, backMime: F.mime, backExt: F.ext }
        : { fileId: F.id, fileType: F.type, fileMime: F.mime, fileExt: F.ext };
  e.docs[R.kind] = { ...old, no: f.no || old.no || "", issue: f.issue || old.issue || "", exp: f.exp || old.exp || "", ...pic };
  edSave(id);
  S.edRev = null;
  S.edShareFile = null;
  S.edCur = id;
  S.edTab = R.kind;
  render();
  toast(
    R.kind !== "eid"
      ? "✓ حُفظت الوثيقة"
      : R.side === "back"
        ? old.fileId
          ? "✓ حُفظ الوجه الخلفي"
          : "✓ حُفظ الوجه الخلفي — ارفع الأمامي"
        : old.backId
          ? "✓ حُفظت الهوية"
          : "✓ حُفظت — ارفع الوجه الخلفي للهوية",
  );
}

/* ---------- PDFs ---------- */
async function edStatement() {
  const rows = [];
  let zebra = 0;
  edList().forEach((e) => {
    const ds = Object.entries(e.docs || {}).filter(([, d]) => d.exp || d.issue);
    ds.forEach(([k, d], i) => {
      const c = docColor(d),
        n0 = docDays(d),
        tint = zebra++ % 2 === 0 ? "background:#eef4f1" : "";
      rows.push(
        `<tr style="${tint}">${i === 0 ? `<td rowspan="${ds.length}" style="background:#fff"><b>${U(e.name || "")}</b>${e.job ? `<br><span style="color:#5d6b73">${U(e.job)}</span>` : ""}</td>` : ""}<td>${U(docLabel(k, d))}</td><td class="num">${U(d.issue || "—")}</td><td class="num">${U(d.exp || "—")}</td><td style="${c === "r" ? "background:#fbe9e7;color:#8c1d15;font-weight:600" : c === "y" ? "background:#fff3d6;color:#7a4a00;font-weight:600" : ""}">${n0 == null ? "—" : n0 < 0 ? `منتهية منذ <span class="num">${-n0}</span> يوماً` : `<span class="num">${n0}</span> يوماً`}</td></tr>`,
      );
    });
  });
  const D = edDue(),
    red = D.filter((x) => x.days < 30).length;
  const blocks = [
    `<div class="rb"><p style="margin:0 0 8px">منتهية أو أقل من شهر: <b class="num">${red}</b> · خلال شهرين: <b class="num">${D.length - red}</b></p>${tbl(["الموظف", "الوثيقة", "الإصدار", "الانتهاء", "المتبقي"], rows.length ? rows : ["<tr><td colspan='5'>—</td></tr>"])}<p style="margin:8px 0 0;font-size:12px;color:#5d6b73">مرتب بالأقرب انتهاءً · الأرقام الشخصية لا تظهر في الكشف · سري — للاستخدام الداخلي</p></div>`,
  ];
  await cuPdf("كشف وثائق الموظفين", blocks, `${tr("كشف وثائق الموظفين")} ${today()}.pdf`, "eds");
}
// a document's pictures as they were uploaded: [{blob, mime, ext, side}]
async function edParts(k, d) {
  const out = [];
  for (const [fid, type, mime, ext, side] of [
    [d.fileId, d.fileType, d.fileMime, d.fileExt, k === "eid" ? "front" : ""],
    k === "eid" ? [d.backId, d.backType, d.backMime, d.backExt, "back"] : [],
  ]) {
    if (!fid) continue;
    const blob = await window.__mediaBlob(fid);
    out.push({
      blob,
      type,
      mime: mime || blob.type || (type === "pdf" ? "application/pdf" : "image/jpeg"),
      ext: ext || (type === "pdf" ? "pdf" : (blob.type.split("/")[1] || "jpg").replace("jpeg", "jpg")),
      side,
    });
  }
  return out;
}
const blobData = (b) =>
  new Promise((res) => {
    const fr = new FileReader();
    fr.onload = () => res(fr.result);
    fr.readAsDataURL(b);
  });
const imgSize = (src) =>
  new Promise((res) => {
    const im = new Image();
    im.onload = () => res([im.naturalWidth || 1, im.naturalHeight || 1]);
    im.onerror = () => res([4, 3]);
    im.src = src;
  });
// one PDF of the chosen documents, each picture placed at its full resolution (a JPEG goes in untouched);
// the ID's front and back share one page. A document kept as PDF is drawn from its first page at high detail.
// a personal photo: a document of the user's own kind named as such
const edIsPhoto = (k, d) => !DOC_T.some((x) => x[0] === k) && /صورة\s*شخصية|personal\s*photo|^photo$/i.test(String((d && d.label) || ""));
// a document picture made lighter for the PDF: at most 2500 px on its long side (300 dpi on A4) as a high-quality JPEG,
// so the writing, numbers and stamps stay sharp; kept as it is when that would not make it smaller
const ED_MAX = 2500;
async function edSqueeze(src, fmt, size) {
  const [w0, h0] = size,
    sc = Math.min(1, ED_MAX / Math.max(w0, h0));
  try {
    const im = await new Promise((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = rej;
      i.src = src;
    });
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(w0 * sc));
    c.height = Math.max(1, Math.round(h0 * sc));
    const g = c.getContext("2d");
    g.fillStyle = "#fff";
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(im, 0, 0, c.width, c.height);
    const out = c.toDataURL("image/jpeg", 0.9);
    if (out && out.length > 100 && out.length < src.length) return { src: out, fmt: "JPEG", size: [c.width, c.height] };
  } catch (e) {}
  return { src, fmt, size };
}
async function edBundle(id, keys, keep) {
  if (!window.jspdf) throw new Error(tr("مكتبة التقرير لم تُحمّل"));
  const e = S.ed[id],
    { jsPDF } = window.jspdf,
    pdf = new jsPDF({ unit: "mm", format: "a4", compress: false }),
    W = 210,
    H = 297,
    M = 10;
  let pages = 0;
  for (const k of keys) {
    const d = (e.docs || {})[k];
    if (!d || !edFiles(k, d).length) continue;
    const parts = await edParts(k, d);
    const imgs = [];
    for (const p of parts) {
      let src, fmt;
      if (p.type === "pdf") {
        const pg = (await pdfPages(new File([p.blob], "doc.pdf", { type: "application/pdf" }), 1))[0];
        src = await blobData(pg);
        fmt = "PNG";
      } else {
        src = await blobData(p.blob);
        fmt = /png/i.test(p.mime) ? "PNG" : /webp/i.test(p.mime) ? "WEBP" : "JPEG";
      }
      const size = await imgSize(src);
      imgs.push(edIsPhoto(k, d) ? { src, fmt, size, photo: true } : await edSqueeze(src, fmt, size));
    }
    if (!imgs.length) continue;
    if (pages++) pdf.addPage();
    const slotH = (H - M * 2 - (imgs.length - 1) * 8) / imgs.length;
    imgs.forEach((im, i) => {
      const [w0, h0] = im.size,
        sc = Math.min((W - M * 2) / w0, slotH / h0, im.photo ? 90 / w0 : 1e9), // a personal photo at a passport-like size, never blown up
        w = w0 * sc,
        h = h0 * sc,
        x = (W - w) / 2,
        y = M + i * (slotH + 8) + (slotH - h) / 2;
      pdf.addImage(im.src, im.fmt, x, y, w, h, undefined, "NONE");
    });
  }
  if (!pages) throw new Error(tr("لا توجد صور وثائق لهذا الموظف"));
  const name = `${tr("وثائق")} ${e.name || ""} ${today()}.pdf`.replace(/[\\/:*?"<>|]/g, "-");
  const blob = pdf.output("blob");
  if (keep) return new File([blob], name, { type: "application/pdf" });
  await downloads.save({ filename: name, data: blob });
  S.lastPdf = "edb:" + id;
}
// the renewal file: the documents in one PDF, and the personal photo as its own file, untouched, sent together
async function edRenewal(id, keys) {
  const e = S.ed[id],
    photos = keys.filter((k) => edIsPhoto(k, (e.docs || {})[k])),
    rest = keys.filter((k) => !photos.includes(k)),
    files = [];
  if (rest.some((k) => edFiles(k, (e.docs || {})[k]).length)) files.push(await edBundle(id, rest, true));
  for (const k of photos) {
    const d = (e.docs || {})[k];
    if (!d || !d.fileId) continue;
    for (const p of await edParts(k, d))
      files.push(new File([p.blob], `${e.name || ""} - ${docLabel(k, d)}.${p.ext}`.replace(/[\\/:*?"<>|]/g, "-"), { type: p.mime }));
  }
  if (!files.length) throw new Error(tr("لا توجد صور وثائق لهذا الموظف"));
  window.__lastFiles = files;
  S.lastPdf = "edr:" + id;
  if (!(navigator.canShare && navigator.canShare({ files }))) for (const f of files) await downloads.save({ filename: f.name, data: f });
}
function edMaybeOpen() {
  if (!S.user || !hasPerm("docs")) return;
  if (/[?&]open=empdocs/.test(location.search)) {
    S.view = "empdocs";
    try {
      history.replaceState(null, "", location.pathname);
    } catch (e) {}
  }
  // a picture shared to the app from WhatsApp or the gallery (Android): the service worker kept it
  if (/[?&]share=1/.test(location.search) && !S.edShareAsked) {
    S.edShareAsked = true;
    try {
      history.replaceState(null, "", location.pathname);
    } catch (e) {}
    (async () => {
      try {
        const c = await caches.open("aseel-share");
        const r = await c.match("./shared-file");
        if (!r) return;
        const b = await r.blob();
        await c.delete("./shared-file");
        S.edShareFile = new File([b], decodeURIComponent(r.headers.get("x-name") || "shared"), { type: b.type || "image/jpeg" });
        S.view = "empdocs";
        S.edCur = null;
        render();
      } catch (e) {}
    })();
  }
}

/* ---------- events ---------- */
const edSel = (t) => {
  const e = S.ed[S.edDl.id];
  if (t.dataset.edsel === "*") edKeys(e).forEach((k) => (S.edDl.sel[k] = t.checked));
  else S.edDl.sel[t.dataset.edsel] = t.checked;
  render();
};
app.addEventListener("input", (ev) => {
  const t = ev.target;
  if (S.view !== "empdocs") return;
  if (t.dataset.edr && S.edRev) {
    if (t.dataset.edr === "emp") S.edRev.emp = t.value;
    else if (t.dataset.edr === "kind") {
      S.edRev.kind = t.value;
      render();
    } else S.edRev.f[t.dataset.edr] = t.value;
    return;
  }
  if (t.dataset.edsel && S.edDl) return edSel(t);
  if (!S.edCur || !S.ed[S.edCur]) return;
  const e = S.ed[S.edCur];
  if (t.dataset.edd) {
    const [k, f] = t.dataset.edd.split(".");
    e.docs = e.docs || {};
    e.docs[k] = { ...(e.docs[k] || {}), [f]: t.value };
    edSave(S.edCur);
  }
});
app.addEventListener("change", (ev) => {
  const t = ev.target;
  if (S.view !== "empdocs") return;
  if (t.dataset.edd && /\.(exp|issue)$/.test(t.dataset.edd)) setTimeout(render, 50);
  if (t.dataset.edsel && S.edDl && t.type === "checkbox" && S.edDl.sel[t.dataset.edsel] !== t.checked) edSel(t);
});
// what each button (data-act) does; the click listener below looks the button up here
const ED_ACTS = {
  pplopen: async () => {
    S.view = "ppl";
    S.edCur = null;
    render();
    window.scrollTo(0, 0);
  },
  edopen: async ({ b }) => {
    if (S.view !== "empdocs") S.edFrom = S.view;
    S.view = "empdocs";
    S.edCur = b.dataset.id && S.ed[b.dataset.id] ? b.dataset.id : null;
    render();
    window.scrollTo(0, 0);
  },
  edback: async () => {
    S.view = S.edFrom && S.edFrom !== "empdocs" ? S.edFrom : "list";
    render();
  },
  edlist: async () => {
    S.edCur = null;
    render();
  },
  edemp: async ({ b }) => {
    S.edCur = b.dataset.id;
    S.edTab = "eid";
    render();
    window.scrollTo(0, 0);
  },
  edtab: async ({ b }) => {
    S.edTab = b.dataset.k;
    render();
  },
  edf: async ({ b }) => {
    S.edF = b.dataset.k;
    render();
  },
  edneweid: async ({ b, a, e, id }) => {
    CAM = b.dataset.cam === "1";
    const files = await pickFiles("image/*,application/pdf", false);
    CAM = false;
    if (!files.length) return;
    // the back of the ID, and any document of the user's own kind (a personal photo, a certificate…): kept as it is, nothing to read
    const own = a === "edfile" && e && !DOC_T.some((x) => x[0] === b.dataset.k);
    if (own) {
      b.classList.add("busy");
      try {
        const r = await edUpload(files[0]);
        if (r) {
          const k = b.dataset.k;
          e.docs = e.docs || {};
          e.docs[k] = { ...(e.docs[k] || {}), fileId: r.id, fileType: r.type, fileMime: r.mime, fileExt: r.ext };
          edSave(id);
          toast("✓ حُفظت");
        }
      } catch (err) {
        if (!err.shown) toast("تعذر رفع الملف");
      }
      return render();
    }
    if (a === "edback2" && e) {
      b.classList.add("busy");
      try {
        const r = await edUpload(files[0]);
        if (r) {
          e.docs = e.docs || {};
          e.docs.eid = { ...(e.docs.eid || {}), backId: r.id, backType: r.type, backMime: r.mime, backExt: r.ext };
          edSave(id);
          toast("✓ حُفظ الوجه الخلفي");
        }
      } catch (err) {
        if (!err.shown) toast("تعذر رفع الملف");
      }
      return render();
    }
    await edIntake(files[0], a === "edneweid" ? "eid" : b.dataset.k, a === "edfile" ? id : "", false);
  },
  edrevx: async () => {
    S.edRev = null;
    render();
  },
  edrevok: async () => {
    edRevSave();
  },
  edsharego: async () => {
    if (S.edShareFile) {
      await edIntake(S.edShareFile, "", "", true);
    }
  },
  edsharex: async () => {
    S.edShareFile = null;
    render();
  },
  eddlopen: async ({ b, e, id }) => {
    if (e) {
      const k = b.dataset.k,
        sel = {};
      edKeys(e).forEach((x) => (sel[x] = k === "*" || x === k));
      S.edDl = { id, sel };
      S.lastPdf = null;
      render();
    }
  },
  eddlx: async () => {
    S.edDl = null;
    render();
  },
  edadddoc: async ({ e, id }) => {
    if (e) {
      const nm = ((document.getElementById("ed-newdoc") || {}).value || "").trim();
      if (!nm) return toast("اكتب اسم الوثيقة");
      const k = "x" + uid().slice(0, 6);
      e.docs = e.docs || {};
      e.docs[k] = { label: nm };
      edSave(id);
      S.edTab = k;
      render();
    }
  },
  edrenew: async ({ b, e, id }) => {
    if (e) {
      // renewed: the old dates go to the record, the fields open for the new ones
      const k = b.dataset.k,
        d = e.docs[k];
      e.docs[k] = {
        label: d.label,
        no: d.no,
        hist: (d.hist || []).concat({ issue: d.issue || "", exp: d.exp || "", fileId: d.fileId || "", backId: d.backId || "" }).slice(-6),
      };
      edSave(id);
      render();
      toast("✓ ارفع الصورة الجديدة أو اكتب التاريخين الجديدين");
    }
  },
  edshareall: async () => {
    try {
      const fs = window.__lastFiles || [];
      if (fs.length && navigator.canShare && navigator.canShare({ files: fs })) await navigator.share({ files: fs });
      else toast("المشاركة غير متاحة في هذا المتصفح");
    } catch (err) {}
  },
  edstmt: async ({ a }) => {
    if (S.busy) return;
    S.busy = a === "edstmt" ? "eds" : a === "edrnw" ? "edr" : "edb";
    render();
    try {
      if (a === "edstmt") await edStatement();
      else {
        const D = S.edDl,
          ks = edKeys(S.ed[D.id]).filter((k) => D.sel[k]);
        if (a === "edrnw") await edRenewal(D.id, ks);
        else await edBundle(D.id, ks);
      }
    } catch (err) {
      toast((err && err.message) || "تعذر إنشاء الملف");
    }
    S.busy = false;
    render();
  },
  eddel: async ({ id, e }) => {
    if (e) {
      // two taps: hidden, not deleted (the record stays for the history)
      if (S.armed === "ed" + id) {
        S.armed = null;
        e.active = false;
        edSave(id);
        S.edCur = null;
      } else {
        S.armed = "ed" + id;
        setTimeout(() => {
          if (S.armed === "ed" + id) {
            S.armed = null;
            render();
          }
        }, 4000);
      }
      render();
    }
  },
};
ED_ACTS.edfile = ED_ACTS.edneweid;
ED_ACTS.edback2 = ED_ACTS.edneweid;
ED_ACTS.edbundle = ED_ACTS.edstmt;
ED_ACTS.edrnw = ED_ACTS.edstmt;
app.addEventListener("click", async (ev) => {
  const b = ev.target.closest("[data-act]");
  if (!b) return;
  const a = b.dataset.act,
    id = S.edCur,
    e = id && S.ed[id];
  if (a === "edpushtest") {
    if (S.busy) return;
    S.busy = "edt";
    S.edPushRes = "";
    render();
    try {
      const r = await window.__push.docsTest();
      const P = (r && r.people) || [],
        ok = P.filter((p) => p.phones > 0),
        no = P.filter((p) => !p.phones);
      S.edPushRes =
        (ok.length
          ? `✓ ${tr("وصل إلى")}: ${ok.map((p) => `<bdi>${esc(p.name)}</bdi>${p.phones > 1 ? ` (<span class="num">${p.phones}</span> ${tr("أجهزة")})` : ""}`).join("، ")}`
          : `⚠️ ${tr("لم يصل لأي جوال")}`) +
        (no.length
          ? `<br>🔕 ${tr("لم يصل إلى")}: ${no.map((p) => `<bdi>${esc(p.name)}</bdi>`).join("، ")} — ${tr("لم يفعّل الإشعارات على جواله (الإعدادات ← الإشعارات)")}`
          : "");
    } catch (err) {
      S.edPushRes = `⚠️ ${tr("تعذر إرسال الإشعار")}: ${esc(String(err.message || err))}`;
    }
    S.busy = null;
    return render();
  }
  const h = Object.prototype.hasOwnProperty.call(ED_ACTS, a) ? ED_ACTS[a] : null;
  if (h) return h({ ev, b, a, id, e });
});
