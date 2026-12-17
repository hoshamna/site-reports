// payroll: what typing and the buttons do
function payLive(m) {
  const T = payTotals(m);
  T.rows.forEach((r) => {
    if (r.paid) return;
    const row = document.querySelector(`tr.payrow[data-emp="${CSS.escape(r.e.id)}"]`);
    if (!row) return;
    const nb = row.querySelector("[data-net]");
    if (nb) {
      nb.textContent = money(r.net);
      nb.classList.toggle("neg", r.net < 0);
    }
    const ad = row.querySelector('[data-pk="absDed"]');
    if (ad) ad.placeholder = String(r.absDed);
  });
  const set = (k, v) => {
    const el = document.querySelector(`[data-tot="${k}"]`);
    if (el) el.textContent = money(v);
  };
  set("bank", T.bankT);
  set("cash", T.cashT);
  set("carry", T.carry);
  set("fromcu", T.fromCu);
  set("total", T.total);
  set("all", T.allT);
  set("gbank", T.bankT);
  set("gcash", T.cashT);
}
app.addEventListener("input", (e) => {
  const t = e.target;
  const m = S.payM || prevMonthOf(today());
  if (t.id === "pay-fee") {
    S.payFee = t.value;
    const T = payTotals(m),
      el = document.querySelector('[data-fee="total"]');
    if (el)
      el.textContent = money(
        r2p(
          T.sum(
            T.rows.filter((r) => !r.paid && r.net > 0 && r.mode === "bank"),
            "net",
          ) + n(t.value),
        ),
      );
    return;
  }
  if (t.dataset.pay) {
    const D = payDrafts()[m] || (payDrafts()[m] = {});
    const d = D[t.dataset.pay] || (D[t.dataset.pay] = {});
    d[t.dataset.pk] = t.value;
    payLive(m);
    clearTimeout(S._pdT);
    S._pdT = setTimeout(staffSave, 800);
  } else if (t.dataset.paycarry) {
    const D = payDrafts()[m] || (payDrafts()[m] = {});
    const c = D._carry || (D._carry = { ...(PS().payCarry || {}) });
    c[t.dataset.paycarry] = t.dataset.paycarry === "amount" ? n(t.value) : t.value;
    payLive(m);
    clearTimeout(S._pdT);
    S._pdT = setTimeout(staffSave, 800);
  } else if (t.dataset.staff) {
    const L = staffList();
    const s = L.find((x) => x.id === t.dataset.staff);
    if (!s) return;
    const k = t.dataset.sk;
    s[k] = k === "salary" || k === "allow" ? (t.value === "" ? "" : n(t.value)) : t.value;
    PS().staff = L;
    clearTimeout(S._stT);
    S._stT = setTimeout(staffSave, 700);
  }
});
app.addEventListener("change", (e) => {
  const t = e.target;
  if (t.id === "pay-rcpt") {
    S.payRcpt = (t.files && t.files[0]) || null;
    S.payFee = "";
    S.payRead = null;
    if (S.payRcpt) {
      const m = S.payM || prevMonthOf(today()),
        T = payTotals(m);
      payReadRcpt(
        S.payRcpt,
        T.sum(
          T.rows.filter((r) => !r.paid && r.net > 0 && r.mode === "bank"),
          "net",
        ),
      );
    } else render();
    return;
  }
  if (t.dataset.paym) {
    S.payM = t.value;
    S.payOpen = true;
    render();
  } else if (t.dataset.staff && t.dataset.sk === "mode") {
    clearTimeout(S._stT);
    staffSave();
    S.payOpen = true;
    S.staffOpen = true;
    render();
  }
});
// one advance: taken from the custody now, deducted from the salary from next month's sheet, in N equal instalments
function payAdvRecord(s, v, A) {
  const N = A.length;
  const k = ym(+today().slice(0, 4), +today().slice(5, 7));
  const k2 = nextMonth(k);
  const x = {
    id: uid(),
    kind: "exp",
    by: cuMe,
    holder: "main",
    hv: 2,
    target: "gen",
    cat: "salary",
    pay: "cash",
    supplier: s.name,
    amount: v,
    date: today(),
    desc: `${tr("سلفة")} — ${s.name}${N > 1 ? ` (${N} ${tr("أقساط")})` : ""}`,
    salEmp: s.id,
    salMonth: k2,
    salInstN: N,
    salAmts: A,
    salAdv: 1,
    ok: true,
    fileId: null,
    fileType: null,
    createdAt: Date.now(),
  };
  S.cu[x.id] = x;
  cuPut(x, true);
  toast(`✓ ${tr("سُجّلت سلفة")} ${money(v)} — ${s.name}${N > 1 ? ` · ${N} × ${money(advSched(x)[k2])}` : ""}`);
}
// what each button (data-act) does; the click listener below looks the button up here
const PAY_ACTS = {
  staffadd: async ({ val }) => {
    const nm = val("staff-new");
    if (!nm) {
      toast(tr("اكتب اسم الموظف"));
      return;
    }
    if (staffList().some((x) => String(x.name).trim() === nm)) {
      toast(tr("الاسم موجود"));
      return;
    }
    PS().staff = [
      ...staffList(),
      {
        id: uid(),
        no: val("staff-no"),
        name: nm,
        salary: n(val("staff-sal")),
        allow: n(val("staff-allow")),
        mode: val("staff-mode") === "bank" ? "bank" : "cash",
        active: true,
      },
    ];
    staffSave();
    S.staffOpen = true;
    S.payOpen = true;
    render();
  },
  staffoff: async ({ b }) => {
    const s = staffById(b.dataset.id);
    if (!s) return;
    s.active = s.active === false;
    PS().staff = staffList();
    staffSave();
    render();
  },
  payadvpg: async ({ e }) => {
    e.preventDefault();
    S.view = "adv";
    S.advOpen = null;
    render();
    window.scrollTo(0, 0);
  },
  payadvback: async () => {
    S.view = "ppl";
    render();
    window.scrollTo(0, 0);
  },
  payadvn: async ({ b }) => {
    S.advN = b.dataset.n;
    render();
  },
  payadvdel: async ({ b }) => {
    const x = S.cu[b.dataset.id];
    if (!x || !x.salAdv || !cuEditor() || advStarted(x, b.dataset.emp)) return;
    const k = "cu" + x.id;
    if (!armTwice(k)) return;
    const snap = cuSnap([x.id]);
    cuDel(x.id);
    undoToast("🗑️ " + tr("حُذفت السلفة وأُعيد مبلغها للعهدة"), snap);
    render();
  },
  payadvby: async ({ b }) => {
    S.advBy = b.dataset.by;
    render();
  },
  payadvedit: async ({ b }) => {
    S.advEd = S.advEd && S.advEd.id === b.dataset.id && S.advEd.k === b.dataset.k ? null : { id: b.dataset.id, k: b.dataset.k };
    render();
    setTimeout(() => {
      const i = document.getElementById("adv-ed");
      i && (i.focus(), i.select());
    }, 50);
  },
  payadvedok: async () => {
    const E = S.advEd,
      x = E && S.cu[E.id];
    if (!x || !cuEditor()) return;
    const r = advEditMonth(x, E.k, (document.getElementById("adv-ed") || {}).value);
    if (r.err) return toast(r.err);
    x.salAmts = r.amts;
    x.salInstN = r.amts.length;
    cuPut(x, true);
    S.advEd = null;
    toast(`✓ ${tr("عُدّل القسط")} — ${monthName(E.k)}: ${money(r.v)}`);
    render();
  },
  payadvemp: async ({ b }) => {
    S.advOpen = S.advOpen === b.dataset.id ? null : b.dataset.id;
    render();
  },
  payadvnew: async () => {
    const s = staffById((document.getElementById("adv-emp") || {}).value),
      v = r2p((document.getElementById("adv-amt") || {}).value);
    if (!s) return toast(tr("اختر الموظف"));
    if (!(v > 0)) return toast(tr("اكتب مبلغ السلفة"));
    if (S.advBy === "per" && !(n(S.advPer) > 0)) return toast(tr("اكتب مبلغ القسط"));
    if (!cuMe) return toast(tr("اكتب اسمك أولاً"));
    payAdvRecord(s, v, advPlanOf(v));
    S.advPer = "";
    S.advAmt = "";
    S.advEmp = "";
    S.advN = "1";
    S.advOpen = s.id;
    render();
  },
  payfeeok: async () => {
    const R = S.payRead || {};
    if (R.sug) {
      S.payFee = String(R.sug);
      render();
    }
  },
  payskip: async ({ b }) => {
    const x = S.cu[b.dataset.id];
    if (!x) return;
    const k = b.dataset.m;
    const sk = new Set(x.salSkip || []);
    sk.has(k) ? sk.delete(k) : sk.add(k);
    x.salSkip = [...sk];
    cuPut(x, true);
    render();
  },
  payappr: async ({ m }) => {
    if (!isGM()) return;
    if (!armTwice("payappr", 5000)) return;
    const rec = { total: payTotals(m).total, sig: paySig(m) };
    if (S.payDb === true) {
      try {
        const d = await window.__payApprove(m, rec);
        S.payStore.payAppr[m] = d || { ...rec, by: S.user.name, date: today() };
      } catch (err) {
        toast(tr("لم يُقبل الاعتماد") + ": " + String((err && err.message) || "").slice(0, 80));
        render();
        return;
      }
    } else {
      const ap = PS().payAppr || (PS().payAppr = {});
      ap[m] = { ...rec, by: S.user.name, date: today(), at: Date.now() };
      staffSave();
    }
    toast(`✓ ${tr("اعتُمد كشف")} ${monthName(m)}`);
    const q = (PS().payAsk || {})[m],
      back = [
        ...new Set(
          [q && q.uid]
            .concat(
              (typeof users === "function" ? users() : [])
                .filter((u) => /^(hosham|هشام)$/i.test(String(u.name || "").trim()))
                .map((u) => u.id),
            )
            .filter((x) => x && x !== (S.user && S.user.id)),
        ),
      ];
    payNotify(
      back,
      `✓ ${tr("اعتمد المدير العام كشف")} ${monthName(m)}`,
      `${tr("المرتبات")} ${money(payTotals(m).total)} ${tr("درهم")}. ${tr("يمكنك الصرف الآن.")}`,
      "payok-" + m,
    );
    render();
  },
  payask: async ({ m }) => {
    const T = payTotals(m),
      ids = gmIds();
    if (!ids.length) {
      toast(tr("لا يوجد حساب باسم GM في المستخدمين"));
      return;
    }
    if (
      !payNotify(
        ids,
        `👔 ${tr("كشف مرتبات")} ${monthName(m)} ${tr("بانتظار اعتمادك")}`,
        `${tr("المرتبات")} ${money(T.total)} ${tr("درهم")} · ${T.rows.length} ${tr("موظف")} — ${tr("من")} ${cuMe || ""}. ${tr("افتح التطبيق ← المرتبات ← اعتماد الكشف.")}`,
        "payask-" + m,
      )
    ) {
      toast(tr("الإشعارات غير متاحة الآن"));
      return;
    }
    const ak = PS().payAsk || (PS().payAsk = {});
    ak[m] = { by: cuMe || "", uid: S.user && S.user.id, time: new Date().toTimeString().slice(0, 5) + " " + today(), sig: paySig(m) };
    staffSave();
    toast(`✓ ${tr("أُرسل التنبيه للمدير العام")}`);
    render();
  },
  payunappr: async ({ m }) => {
    if (!isGM()) return;
    if (S.payDb === true) {
      try {
        await window.__payUnapprove(m);
        delete S.payStore.payAppr[m];
      } catch (err) {
        toast(String((err && err.message) || "").slice(0, 80));
      }
      render();
      return;
    }
    const ap = PS().payAppr || {};
    delete ap[m];
    PS().payAppr = ap;
    staffSave();
    render();
  },
  paygo: async ({ m, b }) => {
    const A = payAppr(m);
    if (!A || !A.ok) {
      toast(tr("الكشف يحتاج اعتماد المدير العام أولاً"));
      return;
    }
    if (!cuMe) {
      toast(tr("اكتب اسمك أولاً"));
      return;
    }
    if (!armTwice("paygo", 5000)) return;
    b.classList.add("busy");
    try {
      await payGo(m);
    } catch (err) {
      toast((err && err.message) || tr("تعذر الصرف"));
    }
    render();
  },
  paypdf: async ({ b, a, m }) => {
    if (S.busy) return;
    S.busy = true;
    b.classList.add("busy");
    try {
      if (a === "paypdf") await makePayPdf(m);
      else if (a === "payxlsx") await makePayXlsx(m);
      else await makeEmpPdf(b.dataset.id);
    } catch (err) {
      toast((err && err.message) || tr("تعذر الحفظ"));
    }
    S.busy = false;
    render();
  },
};
PAY_ACTS.payemp = PAY_ACTS.paypdf;
PAY_ACTS.payxlsx = PAY_ACTS.paypdf;
app.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-act]");
  if (!b) return;
  const a = b.dataset.act;
  if (!/^(pay|staff)/.test(a)) return;
  if (a === "payopen" || a === "paygoto") {
    e.preventDefault();
    if (S.view !== "pay") S.payFrom = S.view;
    S.view = "pay";
    S.pick = null;
    if (b.dataset.m) S.payM = b.dataset.m;
    render();
    window.scrollTo(0, 0);
    return;
  }
  if (a === "payback") {
    S.view = S.payFrom && S.payFrom !== "pay" ? S.payFrom : "list";
    render();
    window.scrollTo(0, 0);
    return;
  }
  if (a === "staffopen") {
    e.preventDefault();
    S.staffOpen = !S.staffOpen;
    render();
    return;
  }
  if (!payCan()) return;
  const m = S.payM || prevMonthOf(today());
  const val = (id) => String((document.getElementById(id) || {}).value || "").trim();
  if (a === "paysheet") {
    paySheetApply();
    S.payOpen = true;
    render();
    toast(`✓ ${tr("اعتُمد كشف أكتوبر")}: ${staffActive().length} ${tr("موظف")}`);
    return;
  }
  const h = Object.prototype.hasOwnProperty.call(PAY_ACTS, a) ? PAY_ACTS[a] : null;
  if (h) return h({ e, b, a, m, val });
});
