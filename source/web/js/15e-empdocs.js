/* ---------- employee documents (Dec 2026): residence, Emirates ID, work permit, passport… with issue and end dates ----------
   One row per person in emp_docs (perms-setup.sql). Hesham and GM always see them; anyone else only with the
   «employee documents» right, ticked on his account. Names and jobs are copied from the payroll staff, so the right
   shows no salary. Pictures are private, opened only by those with the right. */
const DOC_T = [
  ["res", "الإقامة"],
  ["eid", "الهوية الإماراتية"],
  ["wp", "بطاقة العمل"],
  ["pass", "الجواز"],
  ["ins", "التأمين الصحي"],
  ["dl", "رخصة القيادة"],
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
const docLabel = (k, d) => (d && d.label) || (DOC_T.find((x) => x[0] === k) || [k, k])[1];
const docDays = (d) => (d && /^\d{4}-\d{2}-\d{2}$/.test(d.exp || "") ? -daysSince(d.exp) : null);
// red: ended or under a month; yellow: within two months; green: more
const docColor = (d) => {
  const n0 = docDays(d);
  return n0 == null ? "" : n0 < 30 ? "r" : n0 <= 60 ? "y" : "g";
};
function edWorst(e) {
  const v = Object.values(e.docs || {}).map(docDays).filter((x) => x != null);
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
const dayTxt = (n0) => (n0 < 0 ? `${tr("منتهية منذ")} ${-n0} ${tr("يوماً")}` : n0 === 0 ? tr("تنتهي اليوم") : `${tr("بعد")} ${n0} ${tr("يوماً")}`);
let edT = {};
function edSave(id) {
  clearTimeout(edT[id]);
  edT[id] = setTimeout(() => {
    const d = S.ed[id];
    if (d) db.doc("emp_docs/" + id).set(JSON.parse(JSON.stringify(d))).catch(() => toast("تعذر حفظ الوثائق"));
  }, 600);
}
// the payroll staff come in with their names and jobs (only for those who can see the payroll)
function edFromStaff() {
  if (!S.edLoaded || typeof staffList !== "function" || !hasPerm("pay")) return;
  staffList().forEach((p) => {
    const cur = S.ed[p.id];
    if (!cur) {
      S.ed[p.id] = { name: p.name || "", job: p.job || "", src: "pay", docs: {} };
      edSave(p.id);
    } else if (cur.src === "pay" && (cur.name !== p.name || (p.job && cur.job !== p.job))) {
      Object.assign(cur, { name: p.name || cur.name, job: p.job || cur.job });
      edSave(p.id);
    }
  });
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
  const D = edDue(),
    red = D.filter((x) => x.days < 30).length;
  return `<button class="duealert" data-act="edopen" style="width:100%;text-align:start">🪪 <b>${tr("وثائق الموظفين")}</b>${
    red ? ` · <span style="color:var(--bad)">${tr("تحتاج تجديداً")} <b class="num">${red}</b></span>` : D.length ? ` · ${tr("خلال شهرين")} <b class="num">${D.length}</b>` : ` · ${tr("كلها سليمة")}`
  }</button>`;
}
const chipC = (c) => (c === "r" ? "bad" : c === "y" ? "ex" : c === "g" ? "done" : "");
function empDocsView() {
  edFromStaff();
  const L = edList(),
    D = edDue(),
    red = D.filter((x) => x.days < 30).length,
    yel = D.length - red,
    all = L.reduce((a, e) => a + Object.keys(e.docs || {}).length, 0),
    f = S.edF || "all",
    shown = f === "all" ? L : L.filter((e) => Object.values(e.docs || {}).some((d) => ["r", "y"].includes(docColor(d))));
  if (S.edCur && S.ed[S.edCur]) return empView(S.edCur);
  return `<div class="top top-site"><div class="brand"><button class="backbtn" data-act="edback" aria-label="${tr("رجوع")}">${lang === "en" ? "←" : "→"}</button><span class="eyebrow u">${esc(coName())}</span><h1>🪪 ${tr("وثائق الموظفين")}</h1></div><div class="row">${userChip()}</div></div>
   <div class="panel">
    <div class="stats" style="grid-template-columns:repeat(3,minmax(0,1fr))"><div class="stat ${red ? "badst" : ""}"><span class="small muted">${tr("منتهية أو أقل من شهر")}</span><b class="num">${red}</b></div><div class="stat"><span class="small muted">${tr("خلال شهرين")}</span><b class="num">${yel}</b></div><div class="stat"><span class="small muted">${tr("سليمة")}</span><b class="num">${Math.max(0, all - D.length)}</b></div></div>
    <div class="row" style="gap:6px"><button class="${f === "all" ? "primary" : "ghost"} small" data-act="edf" data-k="all">${tr("الكل")}</button><button class="${f === "due" ? "primary" : "ghost"} small" data-act="edf" data-k="due">${tr("تحتاج تجديداً")}</button></div>
    ${
      shown.length
        ? `<div class="list">${shown
            .map(
              (e) => `<button class="entry" data-act="edemp" data-id="${esc(e.id)}" style="text-align:start;cursor:pointer;display:grid"><div class="full row" style="justify-content:space-between"><b>${U(e.name || "—")}</b><span class="small muted">${U(e.job || "")}</span></div>
          <div class="full row" style="gap:6px;flex-wrap:wrap">${
            Object.entries(e.docs || {})
              .filter(([, d]) => d.exp)
              .map(([k, d]) => `<span class="chip ${chipC(docColor(d))}">${tr(docLabel(k, d))} · <span class="num">${esc(d.exp)}</span></span>`)
              .join("") || `<span class="small muted">${tr("لا توجد وثائق بعد")}</span>`
          }</div></button>`,
            )
            .join("")}</div>`
        : `<div class="empty">${L.length ? tr("لا توجد وثائق تحتاج تجديداً.") : tr("لا يوجد موظفون بعد. أضف موظفاً، أو تظهر أسماء المرتبات هنا تلقائياً.")}</div>`
    }
    <div class="row"><button class="primary ${S.busy === "eds" ? "busy" : ""}" data-act="edstmt" ${S.busy ? "disabled" : ""}>📄 ${tr("كشف PDF")}</button>${
      S.lastPdf === "eds" && window.__lastFile ? `${navigator.canShare ? `<button data-act="sharefile">📤 ${tr("مشاركة (واتساب…)")}</button>` : ""}<button data-act="dlagain">⬇️ ${tr("تحميل مرة أخرى")}</button>` : ""
    }</div>
    <h3>+ ${tr("موظف")}</h3><div class="row"><input id="ed-new" placeholder="${tr("الاسم")}" style="flex:1"><button data-act="edadd">${tr("إضافة")}</button></div></div>`;
}
function empView(id) {
  const e = S.ed[id],
    docs = e.docs || {},
    keys = [...DOC_T.map((x) => x[0]), ...Object.keys(docs).filter((k) => !DOC_T.some((x) => x[0] === k))];
  return `<div class="top top-site"><div class="brand"><button class="backbtn" data-act="edlist" aria-label="${tr("رجوع")}">${lang === "en" ? "←" : "→"}</button><span class="eyebrow">${tr("وثائق الموظفين")}</span><h1>${U(e.name || "—")}</h1></div><div class="row">${userChip()}</div></div>
   <div class="panel"><div class="grid2"><label>${tr("الاسم")}<input id="ed-${esc(id)}-n" data-ed="name" value="${esc(e.name || "")}" ${e.src === "pay" ? "disabled" : ""}></label><label>${tr("الوظيفة")}<input id="ed-${esc(id)}-j" data-ed="job" value="${esc(e.job || "")}"></label></div>
   ${e.src === "pay" ? `<p class="small muted" style="margin:0">${tr("الاسم من المرتبات.")}</p>` : ""}
   <div class="row"><button class="${S.busy === "edb" ? "busy" : ""}" data-act="edbundle" ${S.busy ? "disabled" : ""}>📎 ${tr("ملف واحد بكل وثائقه (PDF)")}</button>${
     S.lastPdf === "edb:" + id && window.__lastFile ? `${navigator.canShare ? `<button data-act="sharefile">📤 ${tr("مشاركة (واتساب…)")}</button>` : ""}` : ""
   }</div></div>
   ${keys
     .map((k) => {
       const d = docs[k] || {},
         c = docColor(d),
         n0 = docDays(d);
       return `<div class="panel ${c === "r" ? "edred" : ""}" style="gap:8px"><div class="row" style="justify-content:space-between"><b>${tr(docLabel(k, d))}</b>${n0 != null ? `<span class="chip ${chipC(c)}">${dayTxt(n0)}</span>` : `<span class="chip">${tr("لم تُسجّل")}</span>`}</div>
     <div class="grid2"><label>${tr("تاريخ الإصدار")}<input id="ed-${esc(id)}-${k}-i" data-edd="${k}.issue" type="date" value="${esc(d.issue || "")}"></label><label>${tr("تاريخ الانتهاء")}<input id="ed-${esc(id)}-${k}-e" data-edd="${k}.exp" type="date" value="${esc(d.exp || "")}"></label></div>
     <label>${tr("الرقم")}<input id="ed-${esc(id)}-${k}-no" data-edd="${k}.no" dir="ltr" value="${esc(d.no || "")}"></label>
     ${d.fileId ? (d.fileType === "pdf" ? `<p class="small" style="margin:0">📄 ${tr("ملف PDF محفوظ")}</p>` : `<img class="inv" src="${blobUrl(d.fileId)}" alt="${esc(docLabel(k, d))}" data-act="viewdoc" data-k="img" data-id="${d.fileId}" style="cursor:zoom-in">`) : ""}
     <div class="row" style="gap:6px;flex-wrap:wrap"><button class="small" data-act="edfile" data-k="${k}" data-cam="1">📷 ${tr("تصوير")}</button><button class="small" data-act="edfile" data-k="${k}">${d.fileId ? tr("تغيير الصورة / PDF") : tr("صورة أو PDF")}</button>${
       d.fileId ? `<button class="small" data-act="eddl" data-k="${k}">⬇️ ${tr("تنزيل")}</button><button class="small" data-act="edshare" data-k="${k}">📤 ${tr("مشاركة")}</button>` : ""
     }${d.exp ? `<button class="small primary" data-act="edrenew" data-k="${k}">✓ ${tr("جُدّدت")}</button>` : ""}</div>
     ${(d.hist || []).length ? `<p class="small muted" style="margin:0">${tr("السابق")}: ${d.hist.map((h) => `<span class="num">${esc(h.issue || "?")} ← ${esc(h.exp || "?")}</span>`).join(" · ")}</p>` : ""}</div>`;
     })
     .join("")}
   <div class="panel"><div class="row"><input id="ed-newdoc" placeholder="${tr("وثيقة أخرى: شهادة، تصريح…")}" style="flex:1"><button data-act="edadddoc">+ ${tr("وثيقة")}</button></div>
   <button class="ghost danger small ${S.armed === "ed" + id ? "armed" : ""}" data-act="eddel">${S.armed === "ed" + id ? tr("تأكيد: إخفاء هذا الموظف") : tr("إخفاء الموظف (ترك العمل)")}</button></div>`;
}
async function edStatement() {
  const rows = [];
  edList().forEach((e) => {
    const ds = Object.entries(e.docs || {}).filter(([, d]) => d.exp || d.issue);
    ds.forEach(([k, d], i) => {
      const c = docColor(d),
        n0 = docDays(d);
      rows.push(
        `<tr>${i === 0 ? `<td rowspan="${ds.length}"><b>${U(e.name || "")}</b>${e.job ? `<br><span style="color:#5d6b73">${U(e.job)}</span>` : ""}</td>` : ""}<td>${U(docLabel(k, d))}</td><td class="num">${U(d.issue || "—")}</td><td class="num">${U(d.exp || "—")}</td><td style="${c === "r" ? "background:#fbe9e7;color:#8c1d15;font-weight:600" : c === "y" ? "background:#fff3d6;color:#7a4a00;font-weight:600" : ""}">${n0 == null ? "—" : n0 < 0 ? `منتهية منذ <span class="num">${-n0}</span> يوماً` : `<span class="num">${n0}</span> يوماً`}</td></tr>`,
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
async function edBundle(id) {
  const e = S.ed[id],
    blocks = [];
  for (const [k, d] of Object.entries(e.docs || {})) {
    if (!d.fileId) continue;
    const head = `<h2>${U(docLabel(k, d))}</h2><p style="margin:0 0 6px;font-size:13px">${d.issue ? `الإصدار <span class="num">${U(d.issue)}</span> · ` : ""}${d.exp ? `الانتهاء <span class="num">${U(d.exp)}</span>` : ""}</p>`;
    if (d.fileType === "pdf") blocks.push(`<div class="rb">${head}<p>📄 مرفق PDF — يُرسل منفصلاً</p></div>`);
    else blocks.push(`<div class="rb">${head}<img src="${await toDataUrl(d.fileId)}" style="width:100%;max-height:230mm;object-fit:contain;border:1px solid #dfe5e8;border-radius:6px"></div>`);
  }
  if (!blocks.length) throw new Error(tr("لا توجد صور وثائق لهذا الموظف"));
  await cuPdf(`وثائق ${U(e.name || "")}`, blocks, `${tr("وثائق")} ${e.name || ""} ${today()}.pdf`, "edb:" + id);
}
async function edFile(id, k) {
  const d = (S.ed[id].docs || {})[k];
  const blob = await window.__mediaBlob(d.fileId);
  const ext = d.fileType === "pdf" ? "pdf" : (blob.type.split("/")[1] || "jpg").replace("jpeg", "jpg");
  return new File([blob], `${S.ed[id].name || ""} - ${docLabel(k, d)}.${ext}`.replace(/[\\/:*?"<>|]/g, "-"), { type: blob.type || (ext === "pdf" ? "application/pdf" : "image/jpeg") });
}
function edMaybeOpen() {
  if (!/[?&]open=empdocs/.test(location.search) || !S.user || !hasPerm("docs")) return;
  S.view = "empdocs";
  try {
    history.replaceState(null, "", location.pathname);
  } catch (e) {}
}

app.addEventListener("input", (ev) => {
  const t = ev.target;
  if (S.view !== "empdocs" || !S.edCur || !S.ed[S.edCur]) return;
  const e = S.ed[S.edCur];
  if (t.dataset.ed) {
    e[t.dataset.ed] = t.value;
    edSave(S.edCur);
  } else if (t.dataset.edd) {
    const [k, f] = t.dataset.edd.split(".");
    e.docs = e.docs || {};
    e.docs[k] = { ...(e.docs[k] || {}), [f]: t.value };
    edSave(S.edCur);
  }
});
app.addEventListener("change", (ev) => {
  if (S.view === "empdocs" && ev.target.dataset && ev.target.dataset.edd && /\.exp$/.test(ev.target.dataset.edd)) setTimeout(render, 50);
});
app.addEventListener("click", async (ev) => {
  const b = ev.target.closest("[data-act]");
  if (!b) return;
  const a = b.dataset.act,
    id = S.edCur,
    e = id && S.ed[id];
  if (a === "edopen") {
    S.view = "empdocs";
    S.edCur = null;
    render();
    window.scrollTo(0, 0);
  } else if (a === "edback") {
    S.view = "list";
    render();
  } else if (a === "edlist") {
    S.edCur = null;
    render();
  } else if (a === "edemp") {
    S.edCur = b.dataset.id;
    render();
    window.scrollTo(0, 0);
  } else if (a === "edf") {
    S.edF = b.dataset.k;
    render();
  } else if (a === "edadd") {
    const nm = (document.getElementById("ed-new") || {}).value || "";
    if (!nm.trim()) return toast("اكتب الاسم أولاً");
    const nid = uid();
    S.ed[nid] = { name: nm.trim(), job: "", src: "manual", docs: {} };
    edSave(nid);
    S.edCur = nid;
    render();
  } else if (a === "edadddoc" && e) {
    const nm = ((document.getElementById("ed-newdoc") || {}).value || "").trim();
    if (!nm) return toast("اكتب اسم الوثيقة");
    e.docs = e.docs || {};
    e.docs["x" + uid().slice(0, 6)] = { label: nm };
    edSave(id);
    render();
  } else if (a === "edrenew" && e) {
    // renewed: the old dates go to the record, the fields open for the new ones
    const k = b.dataset.k,
      d = e.docs[k];
    e.docs[k] = { label: d.label, no: d.no, hist: (d.hist || []).concat({ issue: d.issue || "", exp: d.exp || "", fileId: d.fileId || "" }).slice(-6) };
    edSave(id);
    render();
    toast("✓ اكتب تاريخي الإصدار والانتهاء الجديدين");
  } else if (a === "edfile" && e) {
    const k = b.dataset.k;
    CAM = b.dataset.cam === "1";
    const files = await pickFiles("image/*,application/pdf", false);
    CAM = false;
    if (!files.length) return;
    b.classList.add("busy");
    try {
      const r = await upload(files[0]);
      if (r) {
        e.docs = e.docs || {};
        e.docs[k] = { ...(e.docs[k] || {}), fileId: r.id, fileType: r.type };
        edSave(id);
        toast("✓ حُفظت الوثيقة");
      }
    } catch (err) {
      if (!err.shown) toast("تعذر رفع الملف");
    }
    render();
  } else if ((a === "eddl" || a === "edshare") && e) {
    try {
      const f = await edFile(id, b.dataset.k);
      if (a === "edshare" && navigator.canShare && navigator.canShare({ files: [f] })) await navigator.share({ files: [f], title: f.name });
      else {
        await downloads.save({ filename: f.name, data: f });
        if (a === "edshare") toast("المشاركة غير متاحة هنا — حُفظ الملف في التنزيلات");
      }
    } catch (err) {
      if (!(err && err.name === "AbortError")) toast("تعذر فتح الملف");
    }
  } else if (a === "edstmt" || a === "edbundle") {
    if (S.busy) return;
    S.busy = a === "edstmt" ? "eds" : "edb";
    render();
    try {
      if (a === "edstmt") await edStatement();
      else await edBundle(id);
    } catch (err) {
      toast((err && err.message) || "تعذر إنشاء الملف");
    }
    S.busy = false;
    render();
  } else if (a === "eddel" && e) {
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
});
