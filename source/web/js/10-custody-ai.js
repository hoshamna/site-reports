// why the AI reading failed, in words the user can act on (shown after the failure message)
function aiWhy(e) {
  const m = String(
    e && e.code === "invalid_json" ? "invalid_json" : (e && (e.message || e.text)) || (e && e.code) || e || "",
  ).toLowerCase();
  let why;
  if (/sign in|not signed|jwt|401/.test(m)) why = tr("الخادم لم يتعرّف على دخولك — اخرج وادخل مرة أخرى");
  else if (/credit|balance|billing|quota/.test(m)) why = tr("رصيد مفتاح Claude في Supabase انتهى");
  else if (/x-api-key|api key|authentication|permission/.test(m)) why = tr("مفتاح Claude في Supabase غير صالح");
  else if (/^limit$|\blimit\b/.test(m)) why = tr("بلغت حد القراءات المسموح (60 كل 10 دقائق)، جرّب بعد قليل");
  else if (/overloaded|rate|429|529/.test(m)) why = tr("الخدمة مزدحمة الآن، جرّب بعد دقيقة");
  else if (/network|failed to fetch|load failed/.test(m)) why = tr("لا يوجد اتصال بالإنترنت");
  else if (/invalid_json/.test(m))
    why = tr("الصورة غير واضحة: افرد الفاتورة وصوّرها قريبة في إضاءة جيدة، ويكفي أن يظهر اسم المحل والإجمالي");
  else why = String((e && (e.message || e.code)) || "").slice(0, 90);
  return why ? " — " + why : "";
}
/* ---- AI reading ---- */
async function cuRead(id, file) {
  const x0 = S.cu[id];
  if (!x0) return;
  if (!canRead || !sample) {
    return;
  }
  x0.reading = true;
  render();
  let d = null;
  try {
    const img = await compress(file, 1400);
    d = await sample.json(
      `هذه صورة فاتورة مشتريات (ألمنيوم/زجاج/سيليكون/مواد/وقود). استخرج منها: اسم المورد (البائع الذي أصدر الفاتورة، وليس المشتري)، والمبلغ الإجمالي النهائي شامل الضريبة كرقم فقط، ومبلغ ضريبة القيمة المضافة VAT المكتوب في الفاتورة كرقم فقط (0 إن لم تُذكر ضريبة)، والرقم الضريبي للمورد TRN إن وُجد، واسم المشتري المكتوب في الفاتورة (العميل: Bill To / Customer / Sold To / اسم العميل) كما هو مكتوب، والرقم الضريبي للمشتري إن وُجد، وهل عنوان المستند «فاتورة ضريبية / Tax Invoice»، وتاريخ الفاتورة بصيغة YYYY-MM-DD، ووصفاً مختصراً للمشتريات ${lang === "en" ? "باللغة الإنجليزية" : "بالعربية الفصحى"} في بضع كلمات. وnet هو المبلغ قبل الضريبة (Subtotal / Net / الصافي) كرقم إن كان مكتوباً. وdocType نوع المستند: "tax" فاتورة ضريبية، "rcpt" إيصال أو فاتورة بسيطة بلا ضريبة، "stmt" كشف حساب أو Statement of Account، "rej" عملية مرفوضة أو ملغاة (Declined / Rejected / Failed)، "vch" سند صرف. أجب بـ JSON فقط بهذا الشكل: {"vat":0,"net":0,"docType":"","trn":"","buyer":"","buyerTrn":"","taxInvoice":false,"supplier":"","amount":0,"date":"","desc":"","invoiceNo":"","plate":"","payment":""}. invoiceNo هو رقم الفاتورة أو الإيصال. plate هو رقم لوحة السيارة إن كان مكتوباً في الفاتورة (شائع في فواتير الوقود والصيانة). payment هو "cash" إذا كُتب أن الدفع نقدي، أو "credit" إذا كُتب آجل/Credit، وإلا اتركه فارغاً. اترك الحقل فارغاً إذا لم يكن واضحاً.`,
      { images: [img], cache: false },
    );
  } catch (e) {
    console.warn("cu read", e);
    toast(tr("تعذرت قراءة الفاتورة، أكمل البيانات يدوياً") + aiWhy(e));
  }
  const x = S.cu[id];
  if (!x) return;
  delete x.reading;
  if (d && typeof d === "object") {
    if (d.supplier && !x.supplier) x.supplier = String(d.supplier).slice(0, 120);
    if (n(d.amount) > 0 && !n(x.amount)) x.amount = n(d.amount);
    if (/^\d{4}-\d{2}-\d{2}$/.test(d.date || "")) x.date = d.date;
    if (d.desc && !x.desc) x.desc = String(d.desc).slice(0, 160);
    if (!x.cat) x.cat = cuGuessCat(`${x.supplier} ${x.desc} ${d.desc || ""}`);
    if (String(x.target || "").startsWith("car:") && (cuCat(x.cat) || {}).t !== "car") x.cat = "fuel";
    if (d.invoiceNo && !x.invNo) x.invNo = String(d.invoiceNo).slice(0, 40);
    if (
      d.vat !== undefined &&
      d.vat !== null &&
      d.vat !== "" &&
      !vatKnown(x) &&
      n(d.vat) >= 0 &&
      n(d.vat) < n(x.amount || d.amount || Infinity)
    )
      x.vat = Math.round(n(d.vat) * 100) / 100;
    if (d.trn && !x.supTrn) {
      const tn = String(d.trn).replace(/\D/g, "");
      if (tn.length >= 15) x.supTrn = tn.slice(0, 15);
    }
    vatBuyerFrom(x, d);
    if (n(d.net) > 0 && !netGiven(x)) x.net = Math.round(n(d.net) * 100) / 100;
    // the type read from the image is a suggestion: shown on the invoice to confirm or change
    if (!x.docType && DOCT.some((t) => t[0] && t[0] === d.docType)) x.docType = d.docType;
    if (d.payment === "credit") x.pay = "credit";
    if (isCreditSup(x.supplier)) {
      x.pay = "credit";
      x.supplier = supCanon(x.supplier);
    }
    const car = carFromText(d.plate, d.desc, x.desc, x.invNo && "");
    if (car && !x.target) {
      x.target = "car:" + car;
      x.autoCar = car;
      if ((cuCat(x.cat) || {}).t !== "car") x.cat = "fuel";
      if (S.cuPick === id) S.cuPick = null;
      setTimeout(() => toast("🚗 تم التعرّف على السيارة " + car + " من رقم اللوحة"), 50);
    } else if (d.plate && !x.target) {
      x.plate = String(d.plate).slice(0, 20);
    }
  }
  cuPut(x, true);
  render();
  if (cuDupOf(x))
    setTimeout(() => {
      toast("⚠️ تنبيه: يبدو أن هذه الفاتورة مسجّلة من قبل");
      buzzOk();
    }, 400);
}
// one bank document (transfer receipt, deposit notice, cheque): amount, and the bank's charges if it shows any
const PAYREAD_PROMPT = `هذه صورة إثبات دفعة: شيك بنكي أو إشعار تحويل أو سند قبض. استخرج المبلغ الأصلي المحوَّل في amount، والتاريخ، ورسوم البنك مع ضريبتها إن ظهرت في fee، والمبلغ الكلي المدفوع أو المخصوم من المرسل في total، والصافي الذي وصل للمستفيد في net. في إيصالات الصرافة ونظام حماية الأجور WPS (مثل لولو والإمارات للصرافة): total هو Total MPN Amount أو Total Amount Payable أو Net Amount Paid، وcollected هو Total Amount Collected (النقد المستلم من العميل)، وchange هو Balance Paid To Customer (الباقي المُرجع). لا تضع رقم Collected في total. اترك ما لا يظهر صفراً، وأجب بنفس JSON حتى لو كانت الصورة غير واضحة. أجب بـ JSON فقط: {"type":"","amount":0,"fee":0,"total":0,"net":0,"collected":0,"change":0,"date":"","chequeNo":"","ref":"","bank":"","payer":""}`;
// a PDF receipt: the totals are usually on the last page (exchange-house WPS summaries are "Page 2 of 2"), so read from the end
async function readBankDoc(file) {
  const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name || "");
  const pages = isPdf ? (await pdfPages(file, 4)).reverse() : [file];
  let last = null;
  for (const p of pages) {
    const img = await compress(p, 1600);
    const d = await sample.json(PAYREAD_PROMPT, { images: [img], cache: false });
    last = d;
    if (d && (n(d.total) > 0 || n(d.amount) > 0 || n(d.collected) > 0)) break;
  }
  if (last && !(n(last.total) > 0) && n(last.collected) > 0) last.total = Math.round((n(last.collected) - n(last.change)) * 100) / 100;
  return last;
}
// bank charges on a document: stated fee, else total debited − amount, else amount − net credited
function bankFeeOf(d) {
  if (!d || typeof d !== "object") return 0;
  const a = n(d.amount),
    f = n(d.fee),
    t = n(d.total),
    nt = n(d.net);
  if (f > 0) return Math.round(f * 100) / 100;
  if (t > a && a > 0) return Math.round((t - a) * 100) / 100;
  if (nt > 0 && a > nt) return Math.round((a - nt) * 100) / 100;
  return 0;
}
function bankFeeEntry(src, fee, desc, d) {
  return {
    id: uid(),
    kind: "exp",
    by: cuMe,
    holder: "main",
    hv: 2,
    target: "gen",
    cat: "bank",
    pay: "cash",
    supplier: (d && d.bank) || tr("البنك"),
    amount: fee,
    date: src.date || today(),
    desc,
    bankFeeOf: src.id,
    vatCo: "no",
    vatCoHand: 1,
    ok: typeof cuEditor === "function" ? cuEditor() : false,
    fileId: src.fileId || null,
    fileType: src.fileType || null,
    createdAt: Date.now() + 1,
  };
}
async function cuReadDep(id, file) {
  const x0 = S.cu[id];
  if (!x0 || !canRead || !sample) return;
  x0.reading = true;
  render();
  let d = null;
  try {
    const img = await compress(file, 1400);
    d = await sample.json(PAYREAD_PROMPT, { images: [img], cache: false });
  } catch (e) {
    toast(tr("تعذرت القراءة، أدخل المبلغ يدوياً") + aiWhy(e));
  }
  const x = S.cu[id];
  if (!x) return;
  delete x.reading;
  if (d && typeof d === "object") {
    if (n(d.amount) > 0) x.amount = n(d.amount);
    if (/^\d{4}-\d{2}-\d{2}$/.test(d.date || "")) x.date = d.date;
    const ref = [d.chequeNo && tr("شيك ") + d.chequeNo, d.ref, d.bank].filter(Boolean).join(" — ");
    if (ref && !x.desc) x.desc = String(ref).slice(0, 120);
    // bank charges taken off on receipt: the deposit stays at the full amount, the charges are their own expense
    const fee = bankFeeOf(d);
    if (n(d.amount) > 0 && fee > 0 && fee < n(d.amount) && !Object.values(S.cu).some((y) => y.bankFeeOf === x.id)) {
      const fx = bankFeeEntry(x, fee, `${tr("رسوم بنكية على توريد")} ${money(d.amount)}`, d);
      S.cu[fx.id] = fx;
      cuPut(fx, true);
      toast(`✓ ${tr("تمت قراءة الإشعار")} · ${tr("رسوم البنك")} ${money(fee)} ${tr("سُجّلت مصروفاً منفصلاً")}`);
    } else toast(n(x.amount) > 0 ? "✓ تمت قراءة الإشعار" : "لم أجد المبلغ، أدخله يدوياً");
  }
  cuPut(x, true);
  render();
}
async function cuUpload(file) {
  let f = file;
  if (f.type === "application/pdf" || /\.pdf$/i.test(f.name || "")) {
    const pages = await pdfPages(f, 1);
    f = pages[0];
  }
  const r = await upload(f);
  return r ? { r, f } : null;
}
