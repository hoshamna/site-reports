// viewing files, reports, scopes and extras, submittals and consultant links, messages, labels
Object.assign(SITE_ACTS, {
  viewdoc: async ({ b, id }) => {
    S.view2 = { k: b.dataset.k, id };
    S.vz = 1;
    S.vr = 0;
    render();
  },
  vclose: async () => {
    S.view2 = null;
    render();
  },
  vzoom: async ({ b }) => {
    const z = [1, 1.5, 2, 3, 4];
    let i = z.indexOf(S.vz || 1);
    i = Math.max(0, Math.min(z.length - 1, i + +b.dataset.z));
    S.vz = z[i];
    render();
  },
  vrot: async () => {
    S.vr = ((S.vr || 0) + 90) % 360;
    render();
  },
  dlagain: async () => {
    if (window.__lastFile && window.__dl) window.__dl(window.__lastFile);
  },
  sharefile: async ({ e }) => {
    try {
      const f = window.__lastFile;
      if (f && navigator.canShare && navigator.canShare({ files: [f] })) await navigator.share({ files: [f] });
      else toast("المشاركة غير متاحة في هذا المتصفح");
    } catch (e) {}
  },
  repopen: async () => {
    S.repSheet = true;
    render();
  },
  repclose: async () => {
    S.repSheet = false;
    render();
  },
  qplan: async () => {
    S.tab = "plan";
    render();
    window.scrollTo(0, 0);
  },
  qiss: async ({ s }) => {
    s.issues = s.issues || [];
    s.issues.unshift({ id: uid(), date: today(), face: "", text: "", action: "", status: "open", fileId: null });
    S.tab = "issues";
    save(s);
    render();
    window.scrollTo(0, 0);
    setTimeout(() => {
      const el = document.querySelector("[data-is='0.text']");
      el && el.focus();
    }, 80);
  },
  addsc: async ({ s }) => {
    s.schedule = s.schedule || [];
    s.schedule.push({ id: uid(), name: "", pct: 0, trigger: "progress", at: 50 });
    save(s);
    render();
  },
  sctpl: async ({ s }) => {
    s.schedule = [
      { id: uid(), name: "دفعة مقدمة", pct: 30, trigger: "sign" },
      { id: uid(), name: "بعد التركيب", pct: 40, trigger: "glass" },
      { id: uid(), name: "بعد التسليم", pct: 30, trigger: "handover", done: false },
    ];
    save(s);
    render();
  },
  addscope: async ({ s }) => {
    // the first work takes the site's current value, schedule and payments, so nothing changes until it is edited
    const sc = { id: uid(), name: "", quoteNo: "", gross: "", vat: true, status: "wait", pct: 0, sched: [] };
    if (!hasScopes(s)) {
      const tot = n(s.total);
      sc.name = tr("العقد الأساسي");
      sc.gross = tot;
      sc.sched = (s.schedule || []).map((m) => ({
        id: uid(),
        name: m.name || "",
        pct: n(m.pct),
        trigger: m.trigger === "sign" ? "sign" : m.trigger === "progress" ? "progress" : "handover",
        at: n(m.at) || 0,
      }));
      s.scopes = [sc];
      (s.payments || []).forEach((p) => {
        if (!p.scope) p.scope = sc.id;
      });
    } else s.scopes.push(sc);
    save(s);
    render();
  },
  addextra: async ({ s }) => {
    s.extras = s.extras || [];
    s.extras.push({ id: uid(), date: today(), desc: "", gross: "", vat: true, ref: "", status: "wait", scope: "" });
    save(s);
    render();
  },
  addsub: async ({ s }) => {
    s.subs = s.subs || [];
    const k = s.subs.filter((x) => /^SD-/.test(x.code || "")).length + 1;
    s.subs.push({
      id: uid(),
      code: "SD-" + String(k).padStart(2, "0"),
      title: "",
      kind: "sd",
      rev: 0,
      subDate: "",
      status: "prep",
      replyDate: "",
      note: "",
    });
    save(s);
    render();
  },
  subfile: async ({ s, e, id }) => {
    const x = (s.subs || []).find((e) => e.id === id);
    const files = await pickFiles("application/pdf,image/*", false);
    if (!x || !files.length) return;
    try {
      const r = await upload(files[0]);
      if (!r) return;
      Object.assign(x, { fileId: r.id, fileType: r.type });
      save(s);
      render();
      toast("✓ أُرفق الرسم");
    } catch (e) {
      if (!e.shown) toast("تعذر رفع الملف");
    }
  },
  subopen: async ({ b, e }) => {
    const fid = b.dataset.fid;
    try {
      const blob = await window.__mediaBlob(fid);
      const u = URL.createObjectURL(blob);
      const w = window.open(u, "_blank");
      if (!w) location.href = u;
    } catch (e) {
      toast("تعذر فتح الملف");
    }
  },
  sublink: async ({ s, e, id, b }) => {
    const x = (s.subs || []).find((e) => e.id === id);
    if (!x || !window.__vo) return;
    if (!String(x.title || x.code || "").trim()) return toast("اكتب رقم التقديم أو موضوعه أولاً");
    b.disabled = true;
    try {
      if (x.status !== "sub") Object.assign(x, { status: "sub", subDate: x.subDate || today() });
      save(s);
      flushAll();
      const t0 = Date.now();
      while (saveState.pending > 0 && Date.now() - t0 < 10000) await new Promise((r) => setTimeout(r, 150));
      const tok = await window.__vo.sub(s.id, x.id);
      const url = location.origin + location.pathname.replace(/[^/]*$/, "") + "sub.html#t=" + tok;
      const text = `${s.name || ""} — ${x.code || ""} ${x.title || ""} Rev.${n(x.rev)}: ${tr("للمراجعة والاعتماد")} / for review`;
      if (navigator.share) await navigator.share({ title: `${x.code || ""} ${x.title || ""}`.trim(), text, url }).catch(() => {});
      else {
        await navigator.clipboard.writeText(text + "\n" + url);
        toast("✓ نُسخ الرابط — أرسله للاستشاري");
      }
      render();
    } catch (e) {
      toast(tr("تعذر إنشاء الرابط") + ": " + ((e && e.message) || ""));
    }
    b.disabled = false;
  },
  subtrn: async ({ id, s }) => {
    if (S.busy) return;
    S.trnSub = id;
    S.busy = "trn";
    try {
      await makePdf(s, "trn");
    } catch (err) {
      toast("تعذر إنشاء الخطاب: " + ((err && err.message) || ""));
    }
    S.busy = false;
    render();
  },
  subrev: async ({ s, e, id }) => {
    // the consultant rejected it or asked for changes: the next revision goes back to him
    const x = (s.subs || []).find((e) => e.id === id);
    if (!x) return;
    x.hist = (x.hist || []).concat({
      rev: x.rev,
      subDate: x.subDate,
      status: x.status,
      replyDate: x.replyDate,
      note: x.note,
      fileId: x.fileId || "",
      replyFileId: x.replyFileId || "",
      reviewer: x.reviewer || "",
      revCode: x.revCode || "",
    });
    Object.assign(x, {
      rev: n(x.rev) + 1,
      status: "prep",
      subDate: "",
      replyDate: "",
      note: "",
      fileId: "",
      replyFileId: "",
      reviewer: "",
      revCode: "",
      viaLink: false,
    });
    save(s);
    render();
  },
  delsub: async ({ arm, id, s }) => {
    arm(id, () => {
      s.subs = (s.subs || []).filter((x) => x.id !== id);
      save(s);
    });
  },
  volink: async ({ s, e, id, b }) => {
    const x = (s.extras || []).find((e) => e.id === id);
    if (!x || !window.__vo) return;
    if (!n(x.gross) || !String(x.desc || "").trim()) return toast("اكتب البيان والمبلغ أولاً");
    b.disabled = true;
    try {
      // the extra must be on the server before the link can reach it
      flushAll();
      const t0 = Date.now();
      while (saveState.pending > 0 && Date.now() - t0 < 10000) await new Promise((r) => setTimeout(r, 150));
      const tok = await window.__vo.create(s.id, x.id);
      const url = location.origin + location.pathname.replace(/[^/]*$/, "") + "vo.html#t=" + tok;
      const text = `${tr("طلب اعتماد إضافة")} — ${s.name || ""}: ${x.desc || ""} (${money(n(x.gross))} ${tr("درهم")})`;
      if (navigator.share) await navigator.share({ title: tr("طلب اعتماد إضافة"), text, url }).catch(() => {});
      else {
        await navigator.clipboard.writeText(text + "\n" + url);
        toast("✓ نُسخ الرابط — الصقه في واتساب العميل");
      }
    } catch (e) {
      toast(tr("تعذر إنشاء الرابط") + ": " + ((e && e.message) || ""));
    }
    b.disabled = false;
  },
  delextra: async ({ arm, id, s }) => {
    arm(id, () => {
      s.extras = (s.extras || []).filter((x) => x.id !== id);
      save(s);
    });
  },
  delscope: async ({ arm, id, s }) => {
    arm(id, () => {
      s.scopes = (s.scopes || []).filter((x) => x.id !== id);
      if (!s.scopes.length) {
        // back to one value: the works' last total becomes the site's value
        delete s.scopes;
      }
      save(s);
    });
  },
  addsms: async ({ s, b }) => {
    const sc = (s.scopes || [])[+b.dataset.i];
    if (!sc) return;
    sc.sched = sc.sched || [];
    sc.sched.push({ id: uid(), name: "", pct: 0, trigger: "handover" });
    save(s);
    render();
  },
  smstpl: async ({ s, b }) => {
    const sc = (s.scopes || [])[+b.dataset.i];
    if (!sc) return;
    const P = b.dataset.t.split(",").map(Number),
      names =
        P.length === 2
          ? ["دفعة مقدمة", "عند التسليم"]
          : P.length === 3
            ? ["دفعة مقدمة", "عند التوريد", "عند التسليم"]
            : P.map((_, k) => `${tr("دفعة")} ${k + 1}`);
    sc.sched = P.map((p, k) => ({
      id: uid(),
      name: tr(names[k]),
      pct: p,
      trigger: k === 0 ? "sign" : k === P.length - 1 ? "handover" : "progress",
      at: k === 0 || k === P.length - 1 ? 0 : Math.round((100 * k) / (P.length - 1)),
    }));
    save(s);
    render();
  },
  delsms: async ({ s, b, arm, id }) => {
    const sc = (s.scopes || [])[+b.dataset.i];
    if (!sc) return;
    arm(id, () => {
      sc.sched = (sc.sched || []).filter((x) => x.id !== id);
      save(s);
    });
  },
  splitpay: async ({ s, id }) => {
    // one payment for two works: a second line with the same date, method and reference, its amount to be typed
    const i = s.payments.findIndex((x) => x.id === id);
    if (i < 0) return;
    const p = s.payments[i];
    const q = {
      ...p,
      id: uid(),
      amount: 0,
      scope: "",
      fileId: null,
      fileType: null,
      rv: null,
      invoice: null,
      note: (p.note || "") + " — " + tr("جزء"),
    };
    s.payments.splice(i + 1, 0, q);
    save(s);
    render();
    toast(tr("أُضيف سطر ثانٍ لنفس الدفعة: اكتب مبلغه واختر عمله، وأنقص مبلغ السطر الأول بالقدر نفسه"));
  },
  delsc: async ({ arm, id, s }) => {
    arm(id, () => {
      s.schedule = s.schedule.filter((x) => x.id !== id);
      save(s);
    });
  },
  addlb: async ({ s }) => {
    s.labor = s.labor || [];
    s.labor.unshift({ id: uid(), date: today(), desc: "", workers: 1, days: 1, rate: 0, mode: "calc", amount: 0 });
    save(s);
    render();
  },
  dellb: async ({ arm, id, s }) => {
    arm(id, () => {
      s.labor = s.labor.filter((x) => x.id !== id);
      save(s);
    });
  },
  addoc: async ({ s }) => {
    s.otherCosts = s.otherCosts || [];
    s.otherCosts.unshift({ id: uid(), date: today(), desc: "", amount: 0 });
    save(s);
    render();
  },
  deloc: async ({ arm, id, s }) => {
    arm(id, () => {
      s.otherCosts = s.otherCosts.filter((x) => x.id !== id);
      save(s);
    });
  },
});
