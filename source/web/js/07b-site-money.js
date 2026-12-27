// the site itself, its items, payments and cheques, purchases, quotations, logos and tax invoices
Object.assign(SITE_ACTS, {
  delsite: async ({ arm, s }) => {
    arm("site", () => {
      removeSite(s.id);
      S.view = "list";
    });
  },
  additem: async ({ s, b }) => {
    s.items.push({ id: uid(), name: tr(b.dataset.name), qty: 0, fix: 0, sil: 0, glass: 0 });
    save(s);
    render();
  },
  delitem: async ({ arm, id, s }) => {
    arm(id, () => {
      s.items = s.items.filter((x) => x.id !== id);
      Object.values(S.mk)
        .filter((m) => m.siteId === s.id && m.itemId === id)
        .forEach((m) => delMark(m.id));
      allFaces(s).forEach((f) => {
        if (f.req) delete f.req[id];
      });
      save(s);
    });
  },
  addpay: async ({ s, b }) => {
    s.payments.push({ id: uid(), date: today(), amount: 0, note: "", method: b.dataset.m || "cash" });
    S.payPick = false;
    save(s);
    if (S.afterTab) {
      S.tab = S.afterTab;
      S.afterTab = null;
    }
    render();
    setTimeout(() => {
      const el = document.querySelector(`[data-p="${s.payments.length - 1}.amount"]`);
      el && (el.scrollIntoView({ block: "center" }), el.focus());
    }, 80);
  },
  setpm: async ({ s, id, b }) => {
    const p = s.payments.find((x) => x.id === id);
    if (p) {
      p.method = b.dataset.m;
      save(s);
      render();
    }
  },
  paypickclose: async () => {
    S.payPick = false;
    render();
  },
  scanpay: async ({ b, s }) => {
    const files = await pickFiles("image/*,application/pdf", false);
    if (!files.length) return;
    S.payPick = false;
    const p = {
      id: uid(),
      date: today(),
      amount: 0,
      note: "",
      chequeNo: "",
      bank: "",
      ref: "",
      method: b.dataset.m || "cheque",
      fileId: null,
      fileType: null,
    };
    s.payments.push(p);
    save(s);
    hold(s);
    b.classList.add("busy");
    b.textContent = tr("جارٍ الرفع…");
    try {
      let f = files[0];
      if (isPdfFile(f)) f = (await pdfPages(f, 1))[0]; // a PDF advice is read from its first page as an image
      const r = await upload(f);
      if (r) {
        p.fileId = r.id;
        p.fileType = r.type;
        save(s);
        if (r.type === "image" && canRead) {
          b.textContent = tr("جارٍ القراءة…");
          await readCheque(p, f);
        } else if (isPdfFile(f)) toast("تعذر فتح ملف PDF للقراءة، أدخل المبلغ يدوياً أو ارفع لقطة شاشة");
      }
    } catch (err) {
      toast("تعذر رفع الملف، حاول مرة أخرى");
    }
    release(s);
    save(s);
    if (S.afterTab) {
      S.tab = S.afterTab;
      S.afterTab = null;
    }
    render();
  },
  delquote: async ({ arm, id, s }) => {
    arm(id, () => {
      const q = s.quotes.find((x) => x.id === id);
      dropAsset(q && q.fileId);
      s.quotes = s.quotes.filter((x) => x.id !== id);
      save(s);
    });
  },
  delpay: async ({ arm, id, s }) => {
    arm(id, () => {
      const pp = s.payments.find((x) => x.id === id);
      dropAsset(pp && pp.fileId);
      s.payments = s.payments.filter((x) => x.id !== id);
      save(s);
    });
  },
  addpur: async ({ s }) => {
    if (!S.purDraft || S.purDraft.site !== s.id) S.purDraft = { site: s.id, date: today(), supplier: "", desc: "", amount: "", note: "" };
    render();
    setTimeout(() => {
      const el = document.getElementById("ud-amount");
      if (el) {
        el.scrollIntoView({ block: "center" });
        el.focus();
      }
    }, 60);
  },
  purdraftx: async () => {
    S.purDraft = null;
    render();
  },
  purdraftok: async ({ s }) => {
    const d = S.purDraft;
    if (!d) return;
    if (!(n(d.amount) > 0)) {
      toast("اكتب المبلغ أولاً");
      const el = document.getElementById("ud-amount");
      el && el.focus();
      return;
    }
    if (!String(d.supplier || "").trim() && !String(d.desc || "").trim()) {
      toast("اكتب اسم المورد أو البيان");
      const el = document.getElementById("ud-supplier");
      el && el.focus();
      return;
    }
    const p = {
      id: uid(),
      date: d.date || today(),
      supplier: String(d.supplier || "").trim(),
      desc: String(d.desc || "").trim(),
      amount: n(d.amount),
      note: d.note || "",
      fileId: null,
      fileType: null,
    };
    s.purchases.push(p);
    S.purDraft = null;
    save(s);
    render();
    const sid = s.id;
    undoToast("✓ حُفظت الفاتورة", () => {
      const x = S.sites[sid];
      if (x) {
        x.purchases = x.purchases.filter((q) => q.id !== p.id);
        save(x);
        render();
      }
    });
  },
  scanpur: async ({ s, b }) => {
    const files = await pickFiles("image/*,application/pdf", false);
    if (!files.length) return;
    const p = { id: uid(), date: today(), supplier: "", desc: "", amount: 0, fileId: null, fileType: null };
    s.purchases.push(p);
    save(s);
    hold(s);
    b.classList.add("busy");
    b.textContent = tr("جارٍ الرفع…");
    try {
      await attachInvoice(s, p, files[0], b);
    } catch (err) {
      console.warn(err);
      toast("تعذر رفع الفاتورة");
    }
    release(s);
    save(s);
    if (S.afterTab) {
      S.tab = S.afterTab;
      S.afterTab = null;
    }
    render();
  },
  readinv: async ({ s, id, b }) => {
    const p = s.purchases.find((x) => x.id === id);
    if (!p || !p.fileId) return;
    if (!canRead) {
      toast("قراءة الفاتورة تلقائياً غير متاحة في هذا العرض، أدخل المبلغ والمورد يدوياً");
      return;
    }
    hold(s);
    b.classList.add("busy");
    b.textContent = tr("جارٍ قراءة الفاتورة…");
    try {
      const blob = await (await mediaFetch(p.fileId)).blob();
      await readInvoice(p, new File([blob], "inv.jpg", { type: blob.type || "image/jpeg" }));
    } catch (err) {
      toast("تعذرت قراءة الفاتورة، اضغط «قراءة الفاتورة» للمحاولة مرة أخرى");
    }
    release(s);
    save(s);
    if (S.afterTab) {
      S.tab = S.afterTab;
      S.afterTab = null;
    }
    render();
  },
  delpur: async ({ arm, id, s }) => {
    arm(id, () => {
      const p = s.purchases.find((x) => x.id === id);
      if (p && p.cuId) return;
      dropAsset(p && p.fileId);
      s.purchases = s.purchases.filter((x) => x.id !== id);
      save(s);
    });
  },
  logoup: async ({ b, e }) => {
    const files = await pickFiles("image/*", false);
    if (!files.length) return;
    b.classList.add("busy");
    try {
      if (!assets) {
        toast("رفع الصور غير متاح في هذا العرض. افتح الصفحة من حسابك في تطبيق Claude أو claude.ai");
      } else {
        const r = await assets.upload(files[0].type === "image/svg+xml" ? files[0] : await compress(files[0], 1200, "image/png"));
        if (S.settings.logoId) dropAsset(S.settings.logoId);
        S.settings.logoId = r.id;
        try {
          const bm = await createImageBitmap(files[0]);
          S.settings.logoWide = bm.width / bm.height > 2.6;
        } catch (x) {
          S.settings.logoWide = false;
        }
        settingsSave();
        toast("تم رفع الشعار");
      }
    } catch (e) {
      toast("تعذر رفع الشعار");
    }
    render();
  },
  imgup: async ({ b, e }) => {
    const k = b.dataset.k;
    const files = await pickFiles("image/*", false);
    if (!files.length) return;
    b.classList.add("busy");
    try {
      if (!assets) toast("رفع الصور غير متاح في هذا العرض. افتح الصفحة من حسابك في تطبيق Claude أو claude.ai");
      else {
        const r = await assets.upload(await compress(files[0], 900, "image/png"));
        if (S.settings[k]) dropAsset(S.settings[k]);
        S.settings[k] = r.id;
        settingsSave();
        toast("تم الرفع");
      }
    } catch (e) {
      toast("تعذر الرفع");
    }
    render();
  },
  logodel: async () => {
    dropAsset(S.settings.logoId);
    S.settings.logoId = null;
    settingsSave();
    render();
  },
  taxinv: async ({ s, id }) => {
    const p = s.payments.find((x) => x.id === id);
    if (!p) return;
    if (!n(p.amount)) {
      toast("اكتب مبلغ الدفعة أولاً");
      return;
    }
    if (p.invoice && !p.invoice.docId) {
      openInv(s, p);
      S.lastInv = null;
      render();
    } // issued before «المستندات»: download it as it was
    else docOpen("tax", s, p);
  },
  msinv: async ({ s, id }) => {
    const sc = schedule(s),
      i = sc.findIndex((x) => x.id === id),
      m = sc[i];
    if (!m) return;
    const d = newDoc("tax", s, null),
      R = retRate(s),
      tot = baseTotal(s);
    const desc =
      m.trigger === "ret"
        ? `Retention Release ${r2s(R * 100)}%`
        : `${ORD[i] || "No. " + (i + 1)} Payment - ${n(m.pct)}% of ${m2(tot)}${R ? ` (less ${r2s(R * 100)}% retention)` : ""}`;
    d.lines = [{ desc, amount: String(vatSplit(m.amt, 5).net) }];
    d.msId = m.id;
    S.docEd = d;
    S.docTab = "tax";
    S.docFrom = s.id;
    S.docDirty = false;
    S.lastDoc = null;
    S.view = "docs";
    render();
    window.scrollTo(0, 0);
  },
  msinvopen: async ({ s, id }) => {
    const d = msDoc(s, { id });
    if (!d) return;
    S.docEd = JSON.parse(JSON.stringify(d));
    S.docTab = d.kind;
    S.docFrom = s.id;
    S.docDirty = false;
    S.lastDoc = null;
    S.view = "docs";
    render();
    window.scrollTo(0, 0);
  },
  payrv: async ({ s, id }) => {
    const p = s.payments.find((x) => x.id === id);
    if (!p) return;
    if (!n(p.amount)) {
      toast("اكتب مبلغ الدفعة أولاً");
      return;
    }
    docOpen("rv", s, p);
  },
  invclose: async () => {
    S.inv = null;
    render();
  },
  invgo: async ({ s }) => {
    if (S.busy) return;
    const p = s.payments.find((x) => x.id === S.inv.pid);
    const d = S.inv.d;
    if (!String(d.to || "").trim()) {
      toast("اكتب اسم العميل بالإنجليزية");
      return;
    }
    if (!p.invoice) {
      const m = String(d.no).match(/(\d+)\s*$/);
      const seq = m ? +m[1] : n(S.settings.invSeq) + 1;
      if (seq > n(S.settings.invSeq)) {
        S.settings.invSeq = seq;
        settingsSave();
      }
    }
    p.invoice = { ...d, issuedAt: Date.now() };
    save(s);
    S.busy = "inv";
    render();
    try {
      await makeInvoicePdf(s, p, p.invoice);
    } catch (err) {
      console.error(err);
      toast("تعذر إنشاء الفاتورة: " + ((err && err.message) || ""));
    }
    S.busy = false;
    render();
  },
});
