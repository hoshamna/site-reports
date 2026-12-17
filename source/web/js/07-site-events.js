/* ---------- events ---------- */
function setPath(obj, path, val) {
  const [i, k] = path.split(".");
  obj[+i][k] = val;
}
app.addEventListener("input", (e) => {
  const t = e.target,
    s = site();
  if (t.dataset.set) {
    S.settings[t.dataset.set] = t.value;
    clearTimeout(timers._set);
    timers._set = setTimeout(settingsSave, 600);
    return;
  }
  if (!s) return;
  const num = t.type === "number";
  const v = num ? (t.value === "" ? 0 : n(t.value)) : t.value;
  if (t.dataset.iv && S.inv) {
    S.inv.d[t.dataset.iv] = t.type === "checkbox" ? t.checked : t.type === "number" ? t.value : v;
    if (["gross", "rate"].includes(t.dataset.iv)) {
      clearTimeout(S.ivT);
      S.ivT = setTimeout(() => {
        const el = document.activeElement;
        const id0 = el && el.id;
        render();
        const e2 = id0 && document.getElementById(id0);
        if (e2) {
          e2.focus();
          try {
            const L = e2.value.length;
            e2.setSelectionRange && e2.type !== "number" && e2.setSelectionRange(L, L);
          } catch (x) {}
        }
      }, 500);
    }
    return;
  }
  if (t.dataset.f) s[t.dataset.f] = t.type === "checkbox" ? t.checked : v;
  else if (t.dataset.stw) s.stW = { ...(s.stW || {}), [t.dataset.stw]: v };
  else if (t.dataset.i) setPath(s.items, t.dataset.i, v);
  else if (t.dataset.p) setPath(s.payments, t.dataset.p, v);
  else if (t.dataset.bud) {
    // a work's budget line
    const [wid, k] = t.dataset.bud.split(".");
    const w = (s.scopes || []).find((x) => x.id === wid);
    if (w) w.bud = { ...(w.bud || {}), [k]: v };
  } else if (t.dataset.pm) {
    const [pid, k] = t.dataset.pm.split(".");
    s.purMap = { ...(s.purMap || {}) };
    s.purMap[pid] = { ...(s.purMap[pid] || {}), [k]: v };
  } else if (t.dataset.lw) {
    const l = (s.labor || []).find((x) => x.id === t.dataset.lw);
    if (l) l.scope = v;
  } else if (t.dataset.ud) {
    if (S.purDraft) S.purDraft[t.dataset.ud] = v;
    return;
  } else if (t.dataset.u) setPath(s.purchases, t.dataset.u, v);
  else if (t.dataset.ph) setPath(s.photos, t.dataset.ph, v);
  else if (t.dataset.is) {
    const x = s.issues[+t.dataset.is.split(".")[0]];
    // a delivery note (snag) is closed only with a photo after the repair
    if (/\.status$/.test(t.dataset.is) && v === "done" && x && isSnag(x) && !x.afterId) {
      t.value = "open";
      toast("التقط صورة «بعد الإصلاح» أولاً ثم أقفل الملاحظة");
      return;
    }
    setPath(s.issues, t.dataset.is, t.type === "checkbox" ? t.checked : v);
    if (/\.status$/.test(t.dataset.is) && x) x.doneDate = v === "done" ? today() : "";
  } else if (t.dataset.sc) setPath(s.schedule, t.dataset.sc, t.type === "checkbox" ? t.checked : v);
  else if (t.dataset.scp && /\.in$/.test(t.dataset.scp)) {
    // the «counted» tick: kept as out = true only when removed
    const sc = s.scopes[+t.dataset.scp.split(".")[0]];
    if (t.checked) delete sc.out;
    else sc.out = true;
  } else if (t.dataset.scp) setPath(s.scopes, t.dataset.scp, t.type === "checkbox" ? t.checked : v);
  else if (t.dataset.ex) setPath(s.extras, t.dataset.ex, t.type === "checkbox" ? t.checked : v);
  else if (t.dataset.sb) {
    setPath(s.subs, t.dataset.sb, v);
    // a reply recorded: its date is today unless written
    const x = s.subs[+t.dataset.sb.split(".")[0]];
    if (/\.status$/.test(t.dataset.sb)) {
      if (["ok", "okc", "rej"].includes(v) && !x.replyDate) x.replyDate = today();
      if (v === "sub" && !x.subDate) x.subDate = today();
    }
  } else if (t.dataset.sms) {
    const [i, j, k] = t.dataset.sms.split(".");
    const sc = (s.scopes || [])[+i];
    if (sc && sc.sched && sc.sched[+j]) sc.sched[+j][k] = v;
  } else if (t.dataset.lb) setPath(s.labor, t.dataset.lb, v);
  else if (t.dataset.oc) setPath(s.otherCosts, t.dataset.oc, v);
  else if (t.dataset.fl) {
    const fl = floors(s)[S.planIdx];
    if (fl) {
      const old = floorCode(s, fl);
      fl[t.dataset.fl] =
        t.dataset.fl === "code"
          ? String(v)
              .toUpperCase()
              .replace(/[^A-Z0-9]/g, "")
          : v;
      const nw = floorCode(s, fl);
      if (old !== nw && nw) recodeFloor(s, fl, old, nw);
    }
  } else if (t.dataset.rq) {
    return;
  } else if (t.dataset.un) {
    const fl = floors(s)[S.planIdx];
    if (fl) {
      const [id, i] = t.dataset.un.split("|");
      const u = unitsOf(s, fl, fl.faces[S.face], id)[+i];
      if (u) u.name = String(v).trim() || u.name;
    }
  } else return;
  save(s, true);
});
let pd = null;
let drag = null;
app.addEventListener("pointerdown", (e) => {
  const box = e.target.closest("#pbox");
  pd = box ? { x: e.clientX, y: e.clientY, t: Date.now() } : null;
  const mk = S.edit ? e.target.closest(".mk.on[data-mid]") : null;
  if (mk && S.sel && S.sel.id === mk.dataset.mid) {
    drag = { el: mk, id: mk.dataset.mid, moved: false };
    try {
      mk.setPointerCapture(e.pointerId);
    } catch (x) {}
    e.preventDefault();
  }
});
app.addEventListener("pointermove", (e) => {
  if (!drag) return;
  const img = document.getElementById("planImg");
  if (!img) return;
  const r = img.getBoundingClientRect();
  const x = Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100)),
    y = Math.min(100, Math.max(0, ((e.clientY - r.top) / r.height) * 100));
  drag.el.style.left = x + "%";
  drag.el.style.top = y + "%";
  drag.x = +x.toFixed(2);
  drag.y = +y.toFixed(2);
  drag.moved = true;
  e.preventDefault();
});
app.addEventListener("pointerup", (e) => {
  if (drag) {
    const d = drag;
    drag = null;
    pd = null;
    if (d.moved) {
      const m = S.mk[d.id];
      if (m) {
        m.x = d.x;
        m.y = d.y;
        snapMark(m);
        putMark(m);
      }
      render();
      return;
    }
  }
  const box = e.target.closest("#pbox");
  if (!box || !pd) return;
  if (S.outline || S.crop) {
    const moved0 = Math.hypot(e.clientX - pd.x, e.clientY - pd.y);
    pd = null;
    if (moved0 > 10) return;
    const im = document.getElementById("planImg"),
      rr = im.getBoundingClientRect();
    const px = +(((e.clientX - rr.left) / rr.width) * 100).toFixed(2),
      py = +(((e.clientY - rr.top) / rr.height) * 100).toFixed(2);
    if (px < 0 || px > 100 || py < 0 || py > 100) return;
    if (S.crop) {
      if (!S.crop.p1) {
        S.crop.p1 = [px, py];
        render();
        return;
      }
      const [x1, y1] = S.crop.p1;
      const fl = floors(site())[S.planIdx];
      const c = { x: Math.min(x1, px), y: Math.min(y1, py), w: Math.abs(px - x1), h: Math.abs(py - y1) };
      if (c.w < 5 || c.h < 5) {
        toast("المساحة صغيرة جداً");
        return;
      }
      fl.crop = c;
      S.crop = null;
      save(site());
      toast("تم القص");
      render();
      return;
    }
    if (S.outline.step === "points") {
      S.outline.pts.push([px, py]);
      render();
    }
    return;
  }
  {
    const s0 = site();
    const fl0 = s0 && floors(s0)[S.planIdx];
    if (s0 && fl0 && !isEditing(s0, fl0)) {
      pd = null;
      toast("اضغط «✏️ تعديل الواجهة» أولاً");
      return;
    }
  }
  const moved = Math.hypot(e.clientX - pd.x, e.clientY - pd.y);
  const start = pd;
  pd = null;
  if (moved > 10 || Date.now() - start.t > 900) return;
  const s = site();
  if (!s) return;
  const mk = e.target.closest("[data-mid]");
  if (mk) {
    S.sel = { mode: "edit", id: mk.dataset.mid };
    S.armed = null;
    render();
    return;
  }
  const img = document.getElementById("planImg"),
    r = img.getBoundingClientRect();
  let x = ((e.clientX - r.left) / r.width) * 100,
    y = ((e.clientY - r.top) / r.height) * 100;
  if (x < 0 || x > 100 || y < 0 || y > 100) return;
  {
    const fl = floors(s)[S.planIdx],
      f = fl.faces[S.face];
    if (!f.fileId && fl.outline && fl.outline.pts && fl.outline.pts.length >= 3) {
      const ed = faceEdges(fl, S.face);
      if (!ed.length) {
        toast("هذه الواجهة غير محددة على حدود المبنى. حدّد لها ضلعاً من «تعديل الحدود»");
        return;
      }
      const nb = nearestOn(fl, ed, x, y);
      const px = (nb.d * r.width) / 100;
      if (px > 45) {
        toast("اضغط قريباً من خط " + tr(faceName(S.face)));
        return;
      }
      x = nb.x;
      y = nb.y;
    }
  }
  if (!S.addItem && s.items[0]) S.addItem = s.items[0].id;
  S.sel = { mode: "new", x: +x.toFixed(2), y: +y.toFixed(2) };
  S.selFace = S.face;
  S.selUnit = nextFreeUnit(s, S.addItem);
  S.armed = null;
  render();
});
app.addEventListener("pointercancel", () => {
  pd = null;
});
app.addEventListener("change", (e) => {
  const t = e.target;
  if (t.dataset && t.dataset.side !== undefined && S.outline) {
    S.outline.sides[+t.dataset.side] = t.value;
    render();
    return;
  }
  if (t.dataset && t.dataset.rq) {
    const s = site();
    if (!s) return;
    const v = t.value;
    if (true) {
      const fl = floors(s)[S.planIdx];
      if (fl) {
        const f = fl.faces[S.face];
        const id = t.dataset.rq;
        const us = unitsOf(s, fl, f, id);
        const want = Math.max(0, Math.floor(n(v)));
        if (want > us.length) addUnits(s, fl, f, id, want - us.length);
        else if (want < us.length) {
          us.splice(want).forEach((u) => unlinkUnit(s, u.id));
          f.req[id] = us.length;
        }
      }
    }
    save(s);
    clearTimeout(S.chgT);
    S.chgT = setTimeout(render, 300);
    return;
  }
  if (
    e.target.matches(
      "[data-f],[data-i],[data-p],[data-u],[data-rq],[data-un],[data-fl],[data-iv],[data-sc],[data-lb],[data-oc],[data-is],select[data-ph],[data-scp],[data-sms],[data-ex],[data-sb],[data-bud],[data-pm],[data-lw],select[data-p],[data-stw]",
    )
  ) {
    clearTimeout(S.chgT);
    S.chgT = setTimeout(() => {
      if (!document.activeElement || !document.activeElement.matches("input:not([type=checkbox]),textarea")) render();
    }, 350);
  }
});
// what each button (data-act) does; the click listener below looks the button up here
const SITE_ACTS = {
  new: async () => {
    const ns = newSite();
    S.sites[ns.id] = ns;
    save(ns);
    S.cur = ns.id;
    S.newSite = ns.id;
    S.view = "site";
    S.tab = "summary";
    render();
    setTimeout(() => {
      const el = document.getElementById("f-name");
      if (el) {
        el.scrollIntoView({ block: "center" });
        el.focus();
        el.select();
      }
    }, 60);
    toast("اكتب اسم المشروع");
  },
  open: async ({ id }) => {
    goSite(id);
    render();
    window.scrollTo(0, 0);
  },
  lang: async ({ e }) => {
    lang = lang === "en" ? "ar" : "en";
    try {
      localStorage.setItem("sites-lang", lang);
    } catch (e) {}
    render();
  },
  back: async () => {
    if (Object.keys(unsaved).some((k) => unsaved[k])) {
      flushAll();
      toast("✓ حُفظت تعديلاتك");
    }
    S.view = "list";
    S.armed = null;
    render();
  },
  tab: async ({ b, s }) => {
    S.tab = b.dataset.tab;
    S.sel = null;
    if (S.tab === "plan" && s) {
      const had = !!s.floors;
      const fls = floors(s);
      if (!fls.length) {
        fls.push(newFloor(s, 1));
        ensureFixed(s);
      }
      if (!had || fls.length) save(s);
    }
    S.armed = null;
    render();
  },
};
app.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-act]");
  if (!b) return;
  CAM = b.dataset.cam === "1";
  let a = b.dataset.act;
  let s = site();
  const id = b.dataset.id;
  const QA = ["qvoice", "qphoto", "qplan", "qinv", "qchq", "qiss", "repopen"];
  if (S.view === "list" && QA.includes(a)) {
    const act = activeSites();
    if (act.length === 1) {
      goSite(act[0].id);
      s = site();
    } else if (!act.length) {
      toast("أضف موقعاً أولاً");
      return;
    } else {
      S.pick = a;
      render();
      return;
    }
  }
  if (a === "pickgo") {
    goSite(id);
    s = site();
    a = b.dataset.q;
    S.pick = null;
  }
  if (a === "pickclose") {
    S.pick = null;
    render();
    return;
  }
  if (a === "qchq") {
    S.payPick = true;
    S.afterTab = "money";
    render();
    return;
  }
  if (a === "qvoice") {
    if (!s) return;
    S.tab = "summary";
    S.voice = { siteId: s.id, text: "", stage: "text", rec: false };
    render();
    if (SR) recStart();
    return;
  }
  if (a === "qphoto" || a === "qinv") {
    const map = { qphoto: ["addph", "photos"], qinv: ["scanpur", "purchases"] };
    S.afterTab = map[a][1];
    a = map[a][0];
    CAM = true;
  }
  const arm = (key, fn) => {
    if (S.armed === key) {
      S.armed = null;
      const snapS = s && key !== "undo" ? JSON.parse(JSON.stringify(s)) : null;
      const snapM = snapS
        ? Object.values(S.mk)
            .filter((m) => m.siteId === s.id)
            .map((m) => ({ ...m }))
        : null;
      fn();
      if (snapS) siteUndo(snapS, snapM, key === "site" ? "🗑️ تم حذف الموقع" : key === "olclr" ? "تم مسح الحدود" : "🗑️ تم الحذف");
    } else {
      S.armed = key;
      setTimeout(() => {
        if (S.armed === key) {
          S.armed = null;
          render();
        }
      }, 4000);
    }
    render();
  };
  if (
    (a === "floorsel" ||
      a === "facesel" ||
      a === "tab" ||
      a === "back" ||
      a === "addfloor" ||
      a === "delfloor" ||
      a === "open" ||
      a === "editstart") &&
    (S.outline || S.crop)
  ) {
    toast("أكمل تحديد الحدود أو القص، أو اضغط إلغاء");
    return;
  }
  if (
    (a === "floorsel" || a === "facesel" || a === "tab" || a === "back" || a === "addfloor" || a === "delfloor" || a === "open") &&
    S.edit &&
    s &&
    S.edit.siteId === s.id
  ) {
    toast("أنهِ تعديل الواجهة أو تراجع عنه أولاً");
    const el = document.querySelector(".editbar");
    el && el.scrollIntoView({ behavior: "smooth", block: "center" });
    return;
  }
  const h = Object.prototype.hasOwnProperty.call(SITE_ACTS, a) ? SITE_ACTS[a] : null;
  if (h) return h({ e, b, a, s, id, QA, arm });
});
