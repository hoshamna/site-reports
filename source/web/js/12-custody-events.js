/* ---- events ---- */
app.addEventListener("change", (e) => {
  const t = e.target;
  if (t.dataset && t.dataset.carr) {
    if (t.dataset.carr === "from") S.carFrom = t.value;
    else S.carTo = t.value;
    S.carOpen = true;
    render();
  }
});
app.addEventListener("input", (e) => {
  const t = e.target;
  if (t.dataset.cume) {
    cuMe = t.value.trim();
    try {
      localStorage.setItem("cust-me", cuMe);
    } catch (x) {}
    return;
  }
  if (t.dataset.cucar) {
    const [i, k] = t.dataset.cucar.split(".");
    const L = carList();
    if (L[+i]) {
      L[+i][k] = t.value.trim();
      S.settings.cuCars = L;
      clearTimeout(timers._set);
      timers._set = setTimeout(settingsSave, 600);
    }
    return;
  }
  if (t.dataset.cucat) {
    const k = t.dataset.cucat;
    const own = (S.settings.cuCatsX || []).find((c) => c.k === k);
    if (own) own.l = t.value;
    else {
      S.settings.cuCatNames = { ...(S.settings.cuCatNames || {}), [k]: t.value };
    }
    clearTimeout(timers._set);
    timers._set = setTimeout(settingsSave, 600);
    return;
  }
  if (t.id === "vat-why") {
    S.vatWhy = t.value;
    return;
  }
  if (t.dataset.vch) {
    const v = S.cu[t.dataset.vch];
    if (!v) return;
    if (!cuOrig[v.id]) cuOrig[v.id] = JSON.parse(JSON.stringify(v));
    v.vch = { ...(v.vch || {}), name: t.value };
    const card = t.closest(".cuent");
    card && card.querySelectorAll(".cunsaved,.cucx").forEach((el) => (el.hidden = false));
    return;
  }
  if (!t.dataset.cu) return;
  const [id, k] = t.dataset.cu.split(".");
  if (k === "date" && dayFuture(t.value)) {
    toast(tr("التاريخ في المستقبل. اكتب تاريخ الفاتورة الفعلي."));
    t.value = (S.cu[id] && S.cu[id].date) || today();
    return;
  }
  const x = S.cu[id];
  if (!x) return;
  if (!cuOrig[id]) cuOrig[id] = JSON.parse(JSON.stringify(x));
  x[k] = t.type === "number" ? (t.value === "" ? 0 : n(t.value)) : t.value;
  if (k === "holder" || k === "to") x.hv = 2;
  if (k === "vatCo") {
    x.vatCoHand = 1;
    // chosen «yes, in the company's name»: the buyer's field takes the company's name, if it is empty
    if (x.vatCo === "yes" && !String(x.buyer || "").trim()) x.buyer = S.settings.legalName || S.settings.companyEn || "ASEEL ALUMINIUM & GLASS WORKS L.L.C";
  }
  if (k === "pay" && x.pay === "credit" && x.supplier && !isCreditSup(x.supplier)) {
    S.settings.cuCredit = [...cuCredit(), x.supplier.trim()];
    settingsSave();
  }
  if (k === "supplier" && isCreditSup(x.supplier)) x.pay = "credit";
  if (k === "target" && String(x.target).startsWith("car:") && (cuCat(x.cat) || {}).t !== "car") x.cat = "fuel";
  if (k === "cat" && x.cat === "salary") {
    if (!x.salMonth) x.salMonth = prevMonthOf(x.date);
    if (!String(x.desc || "").trim()) x.desc = salaryDesc(x.salMonth);
  }
  x.updatedAt = Date.now();
  if (k === "paid" || k === "amount") {
    const el = document.getElementById(`cu-${id}-rest`);
    if (el) el.textContent = restTxt(x);
  }
  if (t.tagName === "SELECT") render();
  else {
    const card = t.closest(".cuent");
    card && card.querySelectorAll(".cunsaved,.cucx").forEach((el) => (el.hidden = false));
  }
});
window.addEventListener("beforeunload", (e) => {
  if (Object.keys(cuOrig).length) {
    e.preventDefault();
    e.returnValue = "";
  }
});
app.addEventListener("change", (e) => {
  const t = e.target;
  if (t.id === "cu-mainh") {
    S.cuSetOpen = true;
    setTimeout(render, 50);
    return;
  }
  if (t.dataset && t.dataset.cume && cuMe && S.view === "cust") render();
});
// what each button (data-act) does; the click listener below looks the button up here
const CU_ACTS = {
  cuopen: async () => {
    S.view = "cust";
    S.pick = null;
    S.cuSup = null;
    vatLocksLoad();
    render();
    window.scrollTo(0, 0);
  },
  cufilter: async ({ b }) => {
    S.cuF = b.dataset.k;
    S.cuSup = null;
    S.cuCar = null;
    render();
  },
  cucaropen: async ({ b }) => {
    S.carOpen = !b.closest("details").open;
  },
  cucarp: async ({ b }) => {
    S.carP = b.dataset.k;
    S.carOpen = true;
    render();
  },
  cucarshow: async ({ b }) => {
    S.cuCar = b.dataset.k || null;
    S.cuF = "all";
    render();
    if (S.cuCar)
      setTimeout(() => {
        const el = document.querySelector(".cuent");
        el && el.scrollIntoView({ block: "start" });
      }, 60);
  },
  cusetopen: async ({ b }) => {
    S.cuSetOpen = !b.closest("details").open;
  },
  cuview: async ({ id }) => {
    S.cuView = id;
    render();
  },
  cuviewx: async () => {
    S.cuView = null;
    render();
  },
  cuscan: async ({ needMe, b, a }) => {
    if (!needMe()) return;
    CAM = b.dataset.cam === "1" || a === "cuscanc";
    const pre = b.dataset.site || (S.view === "site" ? S.cur : null);
    const files = await pickFiles("image/*,application/pdf", false);
    if (!files.length) return;
    const lbl = b.querySelector("b") || b;
    const old = lbl.textContent;
    b.classList.add("busy");
    lbl.textContent = tr("جارٍ الرفع…");
    const nx = {
      id: uid(),
      kind: "exp",
      by: cuMe,
      holder: subDefault(cuMe) ? cuMe : "main",
      hv: 2,
      target: b.dataset.site || "",
      cat: "",
      pay: "cash",
      supplier: "",
      amount: 0,
      date: today(),
      desc: "",
      fileId: null,
      fileType: null,
      createdAt: Date.now(),
    };
    try {
      const u = await cuUpload(files[0]);
      if (!u) {
        b.classList.remove("busy");
        lbl.textContent = old;
        return;
      }
      nx.fileId = u.r.id;
      nx.fileType = u.r.type;
      if (u.r.type === "image") nx.reading = !!(canRead && sample);
      cuPut(nx, true);
      if (!nx.target) {
        S.cuPick = nx.id;
        S.cuPre = pre;
      }
      render();
      if (u.r.type === "image") cuRead(nx.id, u.f);
      if (nx.target) undoToast("✓ تم تسجيل الفاتورة على هذا الموقع", { [nx.id]: null });
    } catch (err) {
      console.warn(err);
      if (!(err && err.shown)) toast("تعذر رفع الفاتورة");
      b.classList.remove("busy");
      lbl.textContent = old;
    }
  },
  cupick: async ({ b }) => {
    const y = S.cu[S.cuPick];
    S.cuPick = null;
    if (y) {
      y.target = b.dataset.t;
      if (y.target.startsWith("car:") && (cuCat(y.cat) || {}).t !== "car") y.cat = "fuel";
      cuPut(y, true);
      undoToast("✓ تم تسجيل الفاتورة", { [y.id]: null });
    }
    render();
  },
  cupicknow: async () => {
    S.cuPickNow = S.cuPick;
    render();
  },
  cupickx: async () => {
    S.cuPick = null;
    toast("حُفظت الفاتورة، اختر الموقع لاحقاً");
    render();
  },
  cureread: async ({ x, id }) => {
    if (x) {
      try {
        const r = await mediaFetch(x.fileId);
        if (!r.ok) throw 0;
        const bl = await r.blob();
        const f = bl.type && bl.type.startsWith("image/") ? bl : new Blob([bl], { type: "image/jpeg" });
        await cuRead(id, f);
      } catch (err) {
        toast("تعذر فتح صورة الفاتورة");
      }
    }
  },
  cupickopen: async ({ id, x }) => {
    if (x) {
      S.cuPick = id;
      S.cuPre = null;
      render();
    }
  },
  cumanual: async ({ needMe, a, b }) => {
    if (!needMe()) return;
    const sk = a === "cusalary" ? b.dataset.m || salaryDue() || prevMonthOf(today()) : null;
    const nx = {
      id: uid(),
      kind: "exp",
      by: cuMe,
      holder: subDefault(cuMe) ? cuMe : "main",
      hv: 2,
      target: "gen",
      cat: sk ? "salary" : "",
      pay: "cash",
      supplier: "",
      amount: 0,
      date: today(),
      desc: sk ? salaryDesc(sk) : "",
      fileId: null,
      fileType: null,
      createdAt: Date.now(),
    };
    if (sk) nx.salMonth = sk;
    if (a === "cusalary") S.view = "cust";
    S.cuF = "all";
    S.cuEdit = nx.id;
    cuPut(nx, true);
    render();
    setTimeout(() => {
      const el = document.getElementById("cu-" + nx.id + "-amount");
      if (el) {
        el.scrollIntoView({ block: "center" });
        el.focus();
      }
    }, 80);
  },
  cudep: async ({ needMe, b }) => {
    if (!needMe()) return;
    const files = await pickFiles("image/*,application/pdf", false);
    if (!files.length) return;
    const lbl = b.querySelector("b") || b;
    b.classList.add("busy");
    lbl.textContent = tr("جارٍ الرفع…");
    const nx = {
      id: uid(),
      kind: "dep",
      by: cuMe,
      amount: 0,
      date: today(),
      desc: "",
      fileId: null,
      fileType: null,
      createdAt: Date.now(),
    };
    try {
      const u = await cuUpload(files[0]);
      if (u) {
        nx.fileId = u.r.id;
        nx.fileType = u.r.type;
        S.cuF = "dep";
        cuPut(nx, true);
        render();
        if (u.r.type === "image") await cuReadDep(nx.id, u.f);
        else render();
        if (S.cu[nx.id])
          undoToast(n(S.cu[nx.id].amount) > 0 ? "✓ تم تسجيل توريد " + money(S.cu[nx.id].amount) : "✓ تم تسجيل التوريد", { [nx.id]: null });
      } else render();
    } catch (err) {
      if (!(err && err.shown)) toast("تعذر رفع الإشعار");
      render();
    }
  },
  cufile: async ({ b, x, id }) => {
    if (x) {
      const files = await pickFiles("image/*,application/pdf", false);
      if (!files.length) return;
      b.classList.add("busy");
      b.textContent = tr("جارٍ الرفع…");
      try {
        const u = await cuUpload(files[0]);
        if (u) {
          dropAsset(x.fileId);
          x.fileId = u.r.id;
          x.fileType = u.r.type;
          cuPut(x, true);
          if (u.r.type === "image" && !n(x.amount)) await cuReadDep(id, u.f);
        }
      } catch (err) {
        if (!(err && err.shown)) toast("تعذر رفع الملف");
      }
      render();
    }
  },
  cudel: async ({ x, id }) => {
    if (x) {
      if (isExp(x) && !cuEditor()) {
        toast("حذف الفواتير لهشام وGM فقط");
        return;
      }
      const key = "cu" + id;
      if (S.armed === key) {
        S.armed = null;
        const ids = [
          id,
          ...(x.kind === "xfer"
            ? Object.values(S.cu)
                .filter((y) => y.xferId === id)
                .map((y) => y.id)
            : []),
        ];
        const snap = cuSnap(ids);
        cuDel(id);
        undoToast("🗑️ تم الحذف", snap);
        render();
      } else {
        S.armed = key;
        setTimeout(() => {
          if (S.armed === key) {
            S.armed = null;
            render();
          }
        }, 4000);
        render();
      }
    }
  },
  cuxferdel: async () => {
    if (!isAdmin()) return;
    if (S.armed === "cuxferdel") {
      S.armed = null;
      const ids = Object.values(S.cu)
        .filter((y) => y.kind === "xfer" && !personOn(y))
        .map((y) => y.id);
      const snap = cuSnap(ids);
      ids.forEach(cuDel);
      undoToast("🗑️ " + tr("حُذفت التحويلات القديمة"), snap);
      render();
    } else {
      S.armed = "cuxferdel";
      setTimeout(() => {
        if (S.armed === "cuxferdel") {
          S.armed = null;
          render();
        }
      }, 4000);
      render();
    }
  },
  cuvat5: async ({ x }) => {
    if (x) {
      x.vat = vat5(x.amount);
      cuPut(x, true);
      render();
    }
  },
  vatshowx: async () => {
    S.vatShow = null;
    render();
  },
  curev: async ({ x }) => {
    if (x) {
      if (!cuEditor()) return;
      x.rev = { by: cuMe || "", at: new Date().toISOString() };
      cuPut(x, true);
      render();
    }
  },
  curevall: async () => {
    if (!cuEditor()) return;
    const last = cuLast();
    const xs = Object.values(S.cu).filter((y) => unrev(y) && inPeriod(y, last, null));
    const at = new Date().toISOString();
    xs.forEach((y) => {
      y.rev = { by: cuMe || "", at };
      cuPut(y, true);
    });
    toast("✓ " + tr("رُوجعت") + " " + xs.length);
    render();
  },
  curevopen: async () => {
    S.view = "cust";
    S.cuF = "rev";
    S.cuSup = null;
    render();
    window.scrollTo(0, 0);
  },
  cusup: async ({ b }) => {
    S.cuSup = b.dataset.k;
    render();
    window.scrollTo(0, 0);
  },
  cusupx: async () => {
    S.cuSup = null;
    render();
  },
  cuspay: async ({ needMe, b }) => {
    if (!needMe()) return;
    const s = cuSuppliers().find((v) => v.key === b.dataset.k);
    if (!s) return;
    const nx = {
      id: uid(),
      kind: "spay",
      by: cuMe,
      supplier: s.name,
      amount: Math.max(0, s.bal),
      date: today(),
      method: "transfer",
      desc: "",
      fileId: null,
      fileType: null,
      createdAt: Date.now(),
    };
    cuPut(nx, true);
    render();
    undoToast("تم إنشاء سداد جديد", { [nx.id]: null });
    setTimeout(() => {
      const el = document.getElementById(`cu-${nx.id}-amount`);
      el && (el.scrollIntoView({ block: "center" }), el.select());
    }, 40);
  },
  curangex: async () => {
    S.cuRange = null;
    render();
  },
  curangego: async ({ b }) => {
    const r = S.cuRange;
    if (!r || S.busy) return;
    let range = null;
    if (b.dataset.custom) {
      const f = (document.getElementById("cu-rfrom") || {}).value,
        t = (document.getElementById("cu-rto") || {}).value;
      if (!f || !t) {
        toast("اختر التاريخين");
        return;
      }
      if (f > t) {
        toast("تاريخ البداية بعد تاريخ النهاية");
        return;
      }
      range = { from: f, to: t };
      r.from = f;
      r.to = t;
    } else if (!b.dataset.cur) range = { from: b.dataset.f, to: b.dataset.t };
    const hsel = (document.getElementById("cu-rh") || {}).value || "all";
    S.cuRangeH = hsel;
    S.cuRange = null;
    S.busy = r.k === "cust" ? "cust" : "sup";
    render();
    try {
      if (r.k === "cust" && hsel !== "all") await makeHolderPdf(hsel, range);
      else if (r.k === "cust") await makeCustPdf(null, range);
      else await makeSupPdf(r.key, range);
    } catch (err) {
      console.error(err);
      toast("تعذر إنشاء الملف: " + ((err && err.message) || ""));
    }
    S.busy = false;
    render();
  },
  cusuppdf: async ({ a, b }) => {
    if (S.busy) return;
    S.cuRange = { k: a === "cupdf" ? "cust" : "sup", key: b.dataset.k };
    render();
  },
  culistadd: async ({ b }) => {
    const inp = document.getElementById(b.dataset.in);
    const v = ((inp && inp.value) || "").trim();
    if (!v) return;
    const L = b.dataset.l;
    if (L === "cuCars") {
      const pl = (document.getElementById("cu-newplate") || {}).value || "";
      const cur = carList();
      if (!cur.some((c) => c.n.toLowerCase() === v.toLowerCase())) S.settings.cuCars = [...cur, { n: v, pl: pl.trim() }];
    } else {
      const cur = cuCredit();
      if (!cur.some((c) => c.toLowerCase() === v.toLowerCase())) S.settings[L] = [...cur, v];
    }
    settingsSave();
    S.cuSetOpen = true;
    render();
  },
  culistdel: async ({ b }) => {
    const L = b.dataset.l;
    const cur = L === "cuCars" ? carList() : [...cuCredit()];
    const prev = JSON.parse(JSON.stringify(cur));
    cur.splice(+b.dataset.i, 1);
    S.settings[L] = cur;
    settingsSave();
    S.cuSetOpen = true;
    settingsUndo(L, prev, "🗑️ تم الحذف");
    render();
  },
  cuacopenl: async ({ b }) => {
    S.cuSec = "acct";
    S.acctL = b.dataset.k;
    render();
  },
  cuacl: async ({ b }) => {
    S.acctL = b.dataset.k;
    render();
  },
  cuacopen: async ({ b }) => {
    const id = b.dataset.id,
      x = S.cu[id];
    if (!x) return;
    S.cuOld = true;
    S.cuF = "all";
    S.cuH = null;
    S.cuCar = null;
    S.vatShow = null;
    S.cuSup = null;
    if (!cuLocked(x)) S.cuEdit = id;
    render();
    setTimeout(() => {
      const el = document.getElementById(`cu-${id}-amount`) || document.querySelector(`[data-id="${id}"]`);
      el && el.scrollIntoView({ block: "center" });
    }, 60);
  },
  cuacxls: async ({ b }) => {
    if (S.busy) return;
    const from = (document.getElementById("ax-from") || {}).value,
      to = (document.getElementById("ax-to") || {}).value;
    if (!from || !to || from > to) {
      toast(tr("اختر الفترة: من تاريخ إلى تاريخ"));
      return;
    }
    S.axFrom = from;
    S.axTo = to;
    S.busy = "ax";
    render();
    try {
      if (!downloads) throw new Error(tr("الحفظ غير متاح في هذا العرض"));
      await downloads.save({ filename: `${tr("للمحاسب")} ${from} - ${to}.xlsx`, data: zipStore(acctXlsxParts(from, to)) });
    } catch (err) {
      if (!(err && err.code === "declined")) toast(tr("تعذر إنشاء الملف: ") + ((err && err.message) || ""));
    }
    S.busy = false;
    render();
  },
  cusigclr: async ({ x }) => {
    if (!x) return;
    if (!cuOrig[x.id]) cuOrig[x.id] = JSON.parse(JSON.stringify(x));
    if (x.vch) delete x.vch.sig;
    render();
  },
  cuvchpdf: async ({ x }) => {
    if (!x || S.busy) return;
    S.busy = "cust";
    render();
    try {
      await makeVchPdf(x);
    } catch (err) {
      toast(tr("تعذر إنشاء الملف: ") + ((err && err.message) || ""));
    }
    S.busy = false;
    render();
  },
  // a record that pays old invoices (not a new expense): it becomes a payment to the supplier, same amount, date and image
  cutospay: async ({ x }) => {
    if (!x || !isExp(x) || !cuEditor()) return;
    if (!String(x.supplier || "").trim()) {
      toast(tr("اكتب اسم المورد أولاً"));
      return;
    }
    if (!armTwice("cutospay" + x.id, 5000)) return;
    const snap = cuSnap([x.id]);
    const was = x.pay;
    [
      "pay",
      "paid",
      "target",
      "cat",
      "vat",
      "net",
      "supTrn",
      "buyer",
      "buyerTrn",
      "vatCo",
      "vatCoHand",
      "docType",
      "invNo",
      "due",
      "holder",
    ].forEach((k) => delete x[k]);
    x.kind = "spay";
    x.method = was === "gm" ? "transfer" : "cash";
    x.fromExp = true;
    cuPut(x, true);
    S.cuEdit = null;
    undoToast(tr("✓ صار سداداً للمورد"), snap);
    render();
  },
  cuedit: async ({ x, id }) => {
    if (x) {
      if (cuLocked(x)) {
        toast(
          x.ok && rowLocked(x) ? tr("تاريخها داخل ربع ضريبي مقفل، فلا تُعدَّل ولا تُحذف.") : "هذه الفاتورة محفوظة. تعديلها لهشام وGM فقط",
        );
        return;
      }
      S.cuEdit = id;
      render();
      setTimeout(() => {
        const el = document.getElementById(`cu-${id}-amount`);
        el && el.scrollIntoView({ block: "center" });
      }, 40);
    }
  },
  cuok2: async ({ x, id }) => {
    if (x) {
      const miss = isExp(x) ? cuMissing(x) : [];
      if (miss.length) {
        toast(tr("أكمل أولاً: ") + miss.map((m) => tr(m)).join("، "));
        return;
      }
      if (!(n(x.amount) > 0)) {
        toast("أدخل المبلغ أولاً");
        return;
      }
      const stop = acctCheck(x);
      if (stop) {
        toast(stop);
        render();
        return;
      }
      // an old date: asked once more, and the confirmation kept with the record
      if (dayOld(x.date) && !x.oldOk && !x.lateRev) {
        if (!armTwice("cuold" + id, 6000)) {
          toast(tr("التاريخ أقدم من 30 يوماً. اضغط «✓ موافق» مرة أخرى للتأكيد."));
          return;
        }
        x.oldOk = true;
      }
      const snap = cuOrig[id] ? { [id]: JSON.parse(JSON.stringify(cuOrig[id])) } : cuSnap([id]);
      x.ok = true;
      cuPut(x, true);
      if (S.cuEdit === id) S.cuEdit = null;
      if (cuEditor()) undoToast("✓ تم الحفظ", snap);
      else toast(tr("✓ حُفظت الفاتورة"));
      render();
    }
  },
  cucancel: async ({ id, x }) => {
    if (x) {
      if (cuOrig[id]) {
        S.cu[id] = cuOrig[id];
        delete cuOrig[id];
      }
      if (S.cuEdit === id) S.cuEdit = null;
      toast(tr("↩️ أُلغي التعديل"));
      render();
    }
  },
  cuhold: async ({ b }) => {
    S.cuH = b.dataset.h || null;
    render();
  },
  cuholdsetopen: async ({ e }) => {
    e.preventDefault();
    S.cuHoldSet = !S.cuHoldSet;
    render();
  },
  cuhpdf: async ({ b }) => {
    S.cuRangeH = b.dataset.h;
    S.cuRange = { k: "cust" };
    render();
  },
  cuholdset: async ({ b }) => {
    const name = b.dataset.n;
    const L = cuHolderList();
    S.settings.cuHolders = L.includes(name) ? L.filter((v) => v !== name) : [...L, name];
    settingsSave();
    render();
  },
  cuxferpic: async ({ b }) => {
    // transfer from the bank: photo of the receipt first, amount and date are read from it
    const h = b.dataset.h || (S.cuH && S.cuH !== "main" ? S.cuH : holders()[0] || "");
    const files = await pickFiles("image/*,application/pdf", false);
    if (!files.length) return;
    const nx = {
      id: uid(),
      kind: "xfer",
      hv: 2,
      dir: "out",
      to: h,
      by: cuMe,
      amount: 0,
      date: today(),
      desc: "",
      fileId: null,
      fileType: null,
      createdAt: Date.now(),
    };
    b.classList.add("busy");
    try {
      const u = await cuUpload(files[0]);
      if (u) {
        nx.fileId = u.r.id;
        nx.fileType = u.r.type;
        S.cuF = "all";
        cuPut(nx, true);
        render();
        if (u.r.type === "image") await cuReadDep(nx.id, u.f);
        const y = S.cu[nx.id];
        if (y)
          undoToast(
            n(y.amount) > 0 ? tr("✓ سُجّل تحويل عهدة ") + money(y.amount) + (h ? " → " + h : "") : tr("✓ سُجّل التحويل، أدخل المبلغ"),
            { [nx.id]: null },
          );
      }
    } catch (err) {
      if (!(err && err.shown)) toast("تعذر رفع الملف");
    }
    render();
    setTimeout(() => {
      const el = document.getElementById(`cu-${nx.id}-${h ? "amount" : "to"}`);
      el && el.scrollIntoView({ block: "center" });
    }, 60);
  },
  cuxfer: async () => {
    const h = S.cuH && S.cuH !== "main" ? S.cuH : holders().filter((v) => v !== mainHolder())[0] || "";
    const nx = {
      id: uid(),
      kind: "xfer",
      hv: 2,
      dir: "out",
      to: h,
      by: cuMe,
      amount: 0,
      date: today(),
      desc: "",
      fileId: null,
      fileType: null,
      createdAt: Date.now(),
    };
    S.cuF = "all";
    cuPut(nx, true);
    render();
    undoToast("تم إنشاء تحويل جديد", { [nx.id]: null });
    setTimeout(() => {
      const el = document.getElementById(`cu-${nx.id}-${h ? "amount" : "to"}`);
      el && (el.scrollIntoView({ block: "center" }), el.focus());
    }, 40);
  },
  cuxinv: async ({ x }) => {
    if (x) {
      const nid = uid();
      const snap = cuSnap([x.id, nid]);
      const nx = {
        id: nid,
        kind: "xfer",
        hv: 2,
        dir: "out",
        to: holderOf(x),
        by: cuMe,
        amount: Math.min(n(x.amount), holderShort(holderOf(x))),
        date: today(),
        desc: "",
        inv: [x.id],
        fileId: null,
        fileType: null,
        createdAt: Date.now(),
      };
      cuPut(nx, true);
      x.xferId = nx.id;
      cuPut(x, true);
      undoToast("✓ سُجّل التحويل إلى " + holderOf(x), snap);
      render();
    }
  },
  cuxall: async ({ b }) => {
    const h = b.dataset.h;
    const pend = Object.values(S.cu).filter((y) => needsXfer(y) && holderOf(y) === h);
    if (!pend.length) return;
    const amt = holderShort(h);
    const nid = uid();
    const snap = cuSnap([nid, ...pend.map((y) => y.id)]);
    const nx = {
      id: nid,
      kind: "xfer",
      hv: 2,
      dir: "out",
      to: h,
      by: cuMe,
      amount: Math.round(amt * 100) / 100,
      date: today(),
      desc: "",
      inv: pend.map((y) => y.id),
      fileId: null,
      fileType: null,
      createdAt: Date.now(),
    };
    cuPut(nx, true);
    pend.forEach((y) => {
      y.xferId = nx.id;
      cuPut(y, true);
    });
    undoToast("✓ سُجّل تحويل " + money(amt) + " إلى " + h, snap);
    render();
  },
  cudupok: async ({ id, x }) => {
    if (x) {
      const snap = cuSnap([id]);
      x.dupOk = true;
      cuPut(x, true);
      undoToast("تم: ليست مكررة", snap);
      render();
    }
  },
  cuclose: async () => {
    const k = "cuclose";
    if (!armTwice(k, 5000)) return;
    const last = cuLast();
    const list = Object.values(S.cu).filter((y) => inPeriod(y, last, null));
    const pc = periodCalc(list, last ? n(last.bal) : 0);
    const cc = cuCalc();
    const cl = {
      id: uid(),
      kind: "close",
      by: cuMe,
      date: today(),
      createdAt: Date.now(),
      bal: Math.round(cc.bal * 100) / 100,
      opening: pc.opening,
      dep: pc.dep,
      cash: pc.cash + pc.spCash,
      owed: cc.owed,
      count: list.length,
    };
    const snap = cuSnap([cl.id]);
    cuPut(cl, true);
    undoToast("🔒 تم إقفال الفترة، والرصيد المُرحَّل " + money(cl.bal), snap);
    render();
  },
  cuunclose: async ({ id, x }) => {
    if (x) {
      const k = "cuun" + id;
      if (!armTwice(k)) return;
      const snap = cuSnap([id]);
      cuDel(id);
      undoToast("تم إلغاء الإقفال", snap);
      render();
    }
  },
  cupdfc: async ({ id, x }) => {
    if (x) {
      if (S.busy) return;
      S.busy = "cust";
      render();
      try {
        await makeCustPdf(id);
      } catch (err) {
        console.error(err);
        toast("تعذر إنشاء الملف: " + ((err && err.message) || ""));
      }
      S.busy = false;
      render();
    }
  },
  cucatadd: async () => {
    const v = (document.getElementById("cu-newcat").value || "").trim();
    if (!v) return;
    S.settings.cuCatsX = [...(S.settings.cuCatsX || []), { k: "x" + uid(), l: v, t: document.getElementById("cu-newcatt").value }];
    settingsSave();
    S.cuSetOpen = true;
    render();
  },
  cucatdel: async ({ b }) => {
    const k = b.dataset.k;
    {
      const pX = JSON.parse(JSON.stringify(S.settings.cuCatsX || [])),
        pH = [...(S.settings.cuCatHide || [])];
      undoToast("🗑️ تم حذف البند", () => {
        S.settings.cuCatsX = pX;
        S.settings.cuCatHide = pH;
        settingsSave();
      });
    }
    if ((S.settings.cuCatsX || []).some((c) => c.k === k)) S.settings.cuCatsX = S.settings.cuCatsX.filter((c) => c.k !== k);
    else S.settings.cuCatHide = [...(S.settings.cuCatHide || []), k];
    settingsSave();
    S.cuSetOpen = true;
    render();
  },
  cucatreset: async () => {
    S.settings.cuCatHide = [];
    settingsSave();
    S.cuSetOpen = true;
    render();
  },
};
CU_ACTS.cuscanc = CU_ACTS.cuscan;
CU_ACTS.cusalary = CU_ACTS.cumanual;
CU_ACTS.cupdf = CU_ACTS.cusuppdf;
app.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-act]");
  if (!b) return;
  const a = b.dataset.act;
  if (!/^cu/.test(a)) return;
  const id = b.dataset.id;
  const x = id && S.cu[id];
  const needMe = () => {
    if (cuMe) return true;
    toast("اكتب اسمك أولاً");
    const el = document.getElementById("cu-me") || document.getElementById("cu-me2");
    el && el.focus();
    return false;
  };
  if (a === "cusec") {
    const k = b.dataset.k;
    S.cuSec = S.cuSec === k ? null : k;
    if (S.cuSec === "vat") S.vatOpen = true;
    if (S.cuSec === "car") S.carOpen = true;
    if (S.cuSec === "emp") S.cuHoldSet = S.cuHoldSet || !cuHolderList().length;
    render();
    return;
  }
  if (a === "cuold") {
    S.cuOld = !S.cuOld;
    render();
    return;
  }
  const h = Object.prototype.hasOwnProperty.call(CU_ACTS, a) ? CU_ACTS[a] : null;
  if (h) return h({ e, b, a, id, x, needMe });
});
