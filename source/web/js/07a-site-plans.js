// the site's plans and maps: floors and elevations, marks, crop and edit, selecting units
Object.assign(SITE_ACTS, {
  olmanual: async ({ s }) => {
    if (S.edit) {
      toast("أنهِ تعديل الواجهة أولاً");
      return;
    }
    const fl = floors(s)[S.planIdx];
    S.outline = { fl: fl.id, step: "points", pts: [], sides: [] };
    S.sel = null;
    render();
  },
  olauto: async ({ s, b, e }) => {
    if (S.edit) {
      toast("أنهِ تعديل الواجهة أولاً");
      return;
    }
    const fl = floors(s)[S.planIdx];
    try {
      const blob = await (await mediaFetch(fl.fileId)).blob();
      await runDetect(s, fl, blob, b);
    } catch (e) {
      toast("تعذر قراءة الخريطة");
    }
  },
  olundo: async () => {
    S.outline.pts.pop();
    render();
  },
  olclose: async () => {
    const o = S.outline;
    if (o.pts.length < 3) return;
    o.sides = autoSides(o.pts);
    o.step = "sides";
    render();
  },
  olredo: async () => {
    S.outline.step = "points";
    S.outline.pts = [];
    S.outline.sides = [];
    render();
  },
  olcancel: async () => {
    S.outline = null;
    render();
  },
  olsave: async ({ s }) => {
    const fl = floors(s)[S.planIdx];
    const o = S.outline;
    fl.outline = { pts: o.pts, sides: o.sides };
    if (o.crop && !fl.crop) fl.crop = o.crop;
    S.outline = null;
    const used = new Set(o.sides);
    if (!used.has(S.face)) S.face = o.sides[0];
    save(s);
    toast("تم حفظ حدود المبنى");
    render();
  },
  olclear: async ({ arm, s }) => {
    arm("olclr", () => {
      const fl = floors(s)[S.planIdx];
      fl.outline = null;
      save(s);
    });
  },
  cropstart: async ({ s }) => {
    if (S.edit) {
      toast("أنهِ تعديل الواجهة أولاً");
      return;
    }
    const fl = floors(s)[S.planIdx];
    fl.crop = null;
    S.crop = { p1: null };
    S.sel = null;
    render();
  },
  cropcancel: async () => {
    S.crop = null;
    render();
  },
  cropclear: async ({ s }) => {
    const fl = floors(s)[S.planIdx];
    fl.crop = null;
    save(s);
    render();
  },
  editstart: async ({ s }) => {
    startEdit(s);
    render();
  },
  editdone: async ({ s }) => {
    S.edit = null;
    S.sel = null;
    save(s);
    toast("تم حفظ الواجهة");
    render();
  },
  editundo: async ({ arm, s }) => {
    arm("undo", () => {
      undoEdit(s);
      toast("تم التراجع");
    });
  },
  floorsel: async ({ b }) => {
    S.planIdx = +b.dataset.i;
    S.sel = null;
    render();
  },
  facesel: async ({ b }) => {
    S.face = b.dataset.face;
    S.sel = null;
    render();
  },
  addfloor: async ({ s }) => {
    const fls = floors(s);
    const used = fls.map((f) => FLOORN.findIndex((x) => tr(x) === f.name));
    const nx = fls.length ? Math.max(...used, fls.length - 1) + 1 : 1;
    fls.push(newFloor(s, nx));
    if (fls.length === 1) ensureFixed(s);
    S.planIdx = fls.length - 1;
    S.face = "front";
    save(s);
    render();
  },
  unitadd: async ({ s, id }) => {
    const fl = floors(s)[S.planIdx];
    const f = fl.faces[S.face];
    unitsOf(s, fl, f, id);
    const el = document.getElementById("ua-" + id);
    const k = Math.max(1, Math.min(200, Math.floor(n(el && el.value) || 1)));
    addUnits(s, fl, f, id, k);
    save(s);
    toast(`+${k}`);
    render();
  },
  unitdel: async ({ s, id, b }) => {
    const fl = floors(s)[S.planIdx];
    const f = fl.faces[S.face];
    const us = unitsOf(s, fl, f, id);
    const [u] = us.splice(+b.dataset.i, 1);
    if (u) unlinkUnit(s, u.id);
    f.req[id] = us.length;
    save(s);
    render();
  },
  selunit: async ({ id, s }) => {
    if (S.sel.mode === "new") S.selUnit = id;
    else {
      const m = S.mk[S.sel.id];
      if (m) {
        m.unit = id;
        putMark(m);
        save(s);
      }
    }
    render();
  },
  addfixed: async ({ s }) => {
    ensureFixed(s);
    save(s);
    render();
  },
  delfloor: async ({ arm, s }) => {
    arm("floor", () => {
      const fls = floors(s);
      const fl = fls[S.planIdx];
      [fl.fileId, ...FACES.map(([k]) => fl.faces[k].fileId)].forEach(dropAsset);
      Object.values(S.mk)
        .filter((m) => m.siteId === s.id && m.fl === fl.id)
        .forEach((m) => delMark(m.id));
      fls.splice(S.planIdx, 1);
      S.planIdx = 0;
      save(s);
    });
  },
  delfaceimg: async ({ arm, s }) => {
    arm("faceimg", () => {
      const f = floors(s)[S.planIdx].faces[S.face];
      dropAsset(f.fileId);
      f.fileId = null;
      save(s);
    });
  },
  zoom: async ({ b }) => {
    const z = [1, 1.5, 2, 3, 4];
    let i = z.indexOf(S.zoom);
    i = Math.max(0, Math.min(z.length - 1, i + +b.dataset.z));
    S.zoom = z[i];
    render();
  },
  selitem: async ({ id, s }) => {
    if (S.sel.mode === "new") {
      S.addItem = id;
      S.selUnit = nextFreeUnit(s, id);
    } else {
      const m = S.mk[S.sel.id];
      if (m) {
        m.itemId = id;
        S.addItem = id;
        putMark(m);
        save(s);
      }
    }
    render();
  },
  seltog: async ({ b, s }) => {
    const k = b.dataset.k;
    const fl = floors(s)[S.planIdx];
    let m;
    if (S.sel.mode === "new") {
      if (!S.addItem) {
        toast("اختر النوع أولاً");
        return;
      }
      m = {
        id: uid(),
        siteId: s.id,
        fl: fl.id,
        face: S.face,
        unit: S.selUnit || null,
        x: S.sel.x,
        y: S.sel.y,
        itemId: S.addItem,
        fix: false,
        glass: false,
        sil: false,
        createdAt: Date.now(),
      };
      S.sel = { mode: "edit", id: m.id };
    } else m = S.mk[S.sel.id];
    if (!m) return;
    m[k] = !m[k];
    putMark(m);
    save(s);
    toast(m[k] ? `${tr(STAGES.find((x) => x[0] === k)[1])} ✓` : "أُلغي");
    render();
  },
  selsave: async ({ s }) => {
    const fl = floors(s)[S.planIdx];
    if (!S.addItem) {
      toast("اختر النوع أولاً");
      return;
    }
    putMark({
      id: uid(),
      siteId: s.id,
      fl: fl.id,
      face: S.face,
      unit: S.selUnit || null,
      x: S.sel.x,
      y: S.sel.y,
      itemId: S.addItem,
      fix: false,
      glass: false,
      sil: false,
      createdAt: Date.now(),
    });
    S.sel = null;
    save(s);
    render();
  },
  selcancel: async () => {
    S.sel = null;
    S.armed = null;
    render();
  },
  seldel: async ({ arm, s }) => {
    arm("mk", () => {
      delMark(S.sel.id);
      S.sel = null;
      save(s);
    });
  },
  floorimg: async ({ b, s, a }) => {
    const files = await pickFiles("image/*,application/pdf", false);
    if (!files.length) return;
    b.classList.add("busy");
    b.textContent = tr("جارٍ تجهيز الخريطة…");
    save(s);
    hold(s);
    try {
      let file = files[0];
      if (file.type === "application/pdf" || /\.pdf$/i.test(file.name)) file = await pdfToImage(file);
      if (!assets) {
        toast("رفع الصور متاح لمالك الصفحة فقط");
      } else {
        const blob = await compress(file, 2600);
        const r = await assets.upload(blob);
        const fl = floors(s)[S.planIdx];
        if (a === "floorimg") {
          dropAsset(fl.fileId);
          fl.fileId = r.id;
          fl.aspect = null;
          fl.crop = null;
          fl.outline = null;
        } else {
          const f = fl.faces[S.face];
          dropAsset(f.fileId);
          f.fileId = r.id;
        }
        S.sel = null;
        if (a === "floorimg" && canRead) {
          release(s);
          save(s);
          render();
          await runDetect(s, fl, blob, null);
          hold(s);
        }
      }
    } catch (err) {
      toast(err && err.pdf ? "تعذر فتح ملف PDF، ارفع الخريطة كصورة" : "تعذر رفع الملف، حاول مرة أخرى");
    }
    release(s);
    save(s);
    if (S.afterTab) {
      S.tab = S.afterTab;
      S.afterTab = null;
    }
    render();
  },
});
SITE_ACTS.faceimg = SITE_ACTS.floorimg;
