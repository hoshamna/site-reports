// issues and snags, photos and uploads, copying and PDF reports
Object.assign(SITE_ACTS, {
  phface: async ({ b }) => {
    S.phFace = b.dataset.face;
    render();
  },
  newiss: async ({ s }) => {
    s.issues = s.issues || [];
    s.issues.unshift({ id: uid(), date: today(), face: S.face || "", text: "", action: "", status: "open", fileId: null });
    save(s);
    render();
    setTimeout(() => {
      const el = document.querySelector("[data-is='0.text']");
      el && el.focus();
    }, 50);
  },
  issf: async ({ b }) => {
    S.issF = b.dataset.k;
    render();
  },
  newsnag: async ({ s }) => {
    s.issues = s.issues || [];
    s.issues.unshift({
      id: uid(),
      kind: "snag",
      by: "cons",
      date: today(),
      face: "",
      loc: "",
      text: "",
      action: "",
      status: "open",
      fileId: null,
      afterId: null,
    });
    if (S.issF === "issue") S.issF = "all";
    save(s);
    render();
    setTimeout(() => {
      const el = document.querySelector("[data-is='0.text']");
      if (el) el.focus();
    }, 50);
  },
  deliss: async ({ arm, id, s }) => {
    arm(id, () => {
      const x = s.issues.find((y) => y.id === id);
      dropAsset(x && x.fileId);
      dropAsset(x && x.afterId);
      s.issues = s.issues.filter((y) => y.id !== id);
      save(s);
    });
  },
  mvmk: async ({ b }) => {
    const m = S.mk[S.sel && S.sel.id];
    if (!m) return;
    const st = (0.4 / S.zoom) * 2;
    const [dx, dy] = b.dataset.d.split(",").map(Number);
    const rtl = document.documentElement.dir === "rtl";
    m.x = Math.min(100, Math.max(0, +(m.x + dx * st).toFixed(2)));
    m.y = Math.min(100, Math.max(0, +(m.y + dy * st).toFixed(2)));
    snapMark(m, true);
    S.mk[m.id] = m;
    clearTimeout(S.mvT);
    S.mvT = setTimeout(() => putMark(m), 400);
    render();
  },
  delph: async ({ arm, id, s }) => {
    arm(id, () => {
      const p = s.photos.find((x) => x.id === id);
      dropAsset(p && p.fileId);
      s.photos = s.photos.filter((x) => x.id !== id);
      save(s);
    });
  },
  cover: async ({ a, b, s, id }) => {
    const files = await pickFiles(
      a === "inv" || a === "chq" || a === "addquote" ? "image/*,application/pdf" : "image/*",
      a === "addph" || a === "addquote",
    );
    if (!files.length) return;
    b.classList.add("busy");
    b.textContent = tr("جارٍ الرفع…");
    save(s);
    hold(s);
    try {
      if (a === "inv") {
        const p = s.purchases.find((x) => x.id === id);
        await attachInvoice(s, p, files[0], b);
        files.length = 0;
      }
      let list = files;
      if (a === "addquote" || a === "chq") {
        list = [];
        for (const f0 of files) {
          if (f0.type === "application/pdf" || /\.pdf$/i.test(f0.name)) list.push(...(await pdfPages(f0, a === "chq" ? 1 : 8)));
          else list.push(f0);
        }
      }
      for (const file of list) {
        const r = await upload(file);
        if (!r) break;
        if (a === "cover") {
          dropAsset(s.coverId);
          s.coverId = r.id;
        } else if (a === "chq") {
          const p = s.payments.find((x) => x.id === id);
          dropAsset(p.fileId);
          p.fileId = r.id;
          p.fileType = r.type;
          if (r.type === "image" && canRead) {
            save(s);
            b.textContent = tr("جارٍ قراءة الشيك…");
            await readCheque(p, file);
          } else if (isPdfFile(file)) toast("تعذر فتح ملف PDF للقراءة، أدخل المبلغ يدوياً أو ارفع لقطة شاشة");
        } else if (a === "addquote") {
          s.quotes = s.quotes || [];
          s.quotes.push({ id: uid(), fileId: r.id, fileType: r.type });
        } else if (a === "addissa") {
          const is = s.issues.find((x) => x.id === id);
          if (is) {
            dropAsset(is.afterId);
            is.afterId = r.id;
          }
        } else if (a == "addiss") {
          const is = s.issues.find((x) => x.id === id);
          if (is) {
            dropAsset(is.fileId);
            is.fileId = r.id;
          }
        } else
          s.photos.push({
            id: uid(),
            fileId: r.id,
            caption: "",
            date: today(),
            face: b.dataset.face || "",
            fl: b.dataset.fl || (floors(s)[S.planIdx] || {}).id || "",
          });
      }
      save(s);
    } catch (err) {
      console.warn(err);
      if (!(err && err.shown)) toast("تعذر رفع الملف، حاول مرة أخرى");
    }
    release(s);
    save(s);
    if (S.afterTab) {
      S.tab = S.afterTab;
      S.afterTab = null;
    }
    render();
  },
  copy: async ({ s }) => {
    const txt = summaryText(s);
    try {
      await navigator.clipboard.writeText(txt);
      toast("تم نسخ الملخص، الصقه في قروب الواتساب");
    } catch (err) {
      const ta = document.createElement("textarea");
      ta.value = txt;
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand("copy");
        toast("تم نسخ الملخص");
      } catch (x) {
        toast("حدد النص وانسخه يدوياً");
      }
      ta.remove();
    }
  },
  pdf: async ({ b, s }) => {
    if (S.busy) return;
    S.busy = b.dataset.kind;
    S.repInt = b.dataset.int === "1";
    render();
    try {
      await makePdf(s, b.dataset.kind);
    } catch (err) {
      console.error(err);
      toast("تعذر إنشاء التقرير: " + ((err && err.message) || ""));
    }
    S.busy = false;
    render();
  },
});
SITE_ACTS.inv = SITE_ACTS.cover;
SITE_ACTS.addph = SITE_ACTS.cover;
SITE_ACTS.chq = SITE_ACTS.cover;
SITE_ACTS.addquote = SITE_ACTS.cover;
SITE_ACTS.addiss = SITE_ACTS.cover;
SITE_ACTS.addissa = SITE_ACTS.cover;
