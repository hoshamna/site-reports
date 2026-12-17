// the payroll sheet as an Excel file (built by hand: a few XML parts zipped)
// styles: 1 title, 2 header, 3 text, 4 number, 5 net, 6 group total, 7 group label, 8 box label, 9 box number, 10 box total label, 11 box total number, 12 note
const XSTY = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.##"/></numFmts>
<fonts count="5"><font><sz val="11"/><name val="Arial"/></font><font><b/><sz val="16"/><color rgb="FF5A3A1E"/><name val="Arial"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Arial"/></font><font><b/><sz val="11"/><name val="Arial"/></font><font><b/><sz val="12"/><color rgb="FF5A3A1E"/><name val="Arial"/></font></fonts>
<fills count="6"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF5A3A1E"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF0E4D6"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFB07A3C"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF7F0E8"/></patternFill></fill></fills>
<borders count="2"><border/><border><left style="thin"><color rgb="FFC9B49A"/></left><right style="thin"><color rgb="FFC9B49A"/></right><top style="thin"><color rgb="FFC9B49A"/></top><bottom style="thin"><color rgb="FFC9B49A"/></bottom></border></borders>
<cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="13"><xf/>
<xf fontId="1" applyFont="1"><alignment horizontal="center"/></xf>
<xf fontId="2" fillId="2" borderId="1" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
<xf fontId="3" borderId="1" applyFont="1" applyBorder="1"/>
<xf numFmtId="164" borderId="1" applyNumberFormat="1" applyBorder="1"><alignment horizontal="center"/></xf>
<xf numFmtId="164" fontId="3" fillId="3" borderId="1" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="center"/></xf>
<xf numFmtId="164" fontId="2" fillId="4" borderId="1" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="center"/></xf>
<xf fontId="4" applyFont="1"/>
<xf fontId="3" fillId="5" borderId="1" applyFont="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="164" fontId="3" borderId="1" applyNumberFormat="1" applyFont="1" applyBorder="1"><alignment horizontal="center"/></xf>
<xf fontId="2" fillId="2" borderId="1" applyFont="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="164" fontId="2" fillId="2" borderId="1" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"><alignment horizontal="center"/></xf>
<xf/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
function payXlsxParts(m) {
  const D = paySheetData(m),
    T = D.T,
    rows = [],
    merges = [];
  let R = 0;
  const col = (i) => String.fromCharCode(65 + i);
  const cell = (c, v, st, fm) => {
    const ref = col(c) + R;
    if (fm) return `<c r="${ref}" s="${st}"><f>${xEsc(fm)}</f><v>${n(v)}</v></c>`;
    if (v === "" || v == null) return `<c r="${ref}" s="${st}"/>`;
    return typeof v === "number"
      ? `<c r="${ref}" s="${st}"><v>${v}</v></c>`
      : `<c r="${ref}" s="${st}" t="inlineStr"><is><t>${xEsc(v)}</t></is></c>`;
  };
  const row = (cs, ht) => {
    R++;
    rows.push(`<row r="${R}"${ht ? ` ht="${ht}" customHeight="1"` : ""}>${cs.map((f) => f()).join("")}</row>`);
  };
  row([() => cell(0, tr("أصيل للألمنيوم والزجاج ذ م م — ASEEL ALUMINIUM & GLASS LLC"), 1)], 24);
  merges.push(`A${R}:J${R}`);
  row([() => cell(0, D.title, 1)], 22);
  merges.push(`A${R}:J${R}`);
  R++;
  const totRefs = {};
  const grp = (L, lbl, k) => {
    if (!L.length) return;
    row([() => cell(0, tr(lbl), 7)]);
    row(
      PAYHEAD.map((h, i) => () => cell(i, tr(h), 2)),
      30,
    );
    const first = R + 1;
    L.forEach((r) => {
      const c = D.cells(r);
      row(c.map((v, i) => () => (i === 9 ? cell(i, v, 5, `C${R}+D${R}-E${R}-G${R}+H${R}`) : cell(i, v, i < 2 || i === 8 ? 3 : 4))));
    });
    row([...Array(9)].map((_, i) => () => cell(i, "", 0)).concat([() => cell(9, T.sum(L, "net"), 6, `SUM(J${first}:J${R - 1})`)]));
    totRefs[k] = `J${R}`;
    R++;
  };
  grp(T.bank, "تحويل بنكي — BANK", "bank");
  grp(T.cash, "نقداً — CASH", "cash");
  const box = (l, v, f, tot) => {
    row([5, 6, 7, 8].map((i) => () => cell(i, i === 5 ? l : "", tot ? 10 : 8)).concat([() => cell(9, v, tot ? 11 : 9, f)]));
    merges.push(`F${R}:I${R}`);
  };
  box(tr("إجمالي البنك"), T.bankT, totRefs.bank || null);
  const rb = R;
  box(tr("إجمالي الكاش"), T.cashT, totRefs.cash || null);
  const rc = R;
  box(tr("المجموع"), T.allT, `J${rb}+J${rc}`);
  const ra = R;
  box("− " + D.carryLbl, T.carry);
  const rk = R;
  box(tr("المرتبات"), T.total, `J${ra}-J${rk}`, true);
  if (D.notes.length) {
    R++;
    D.notes.forEach(([a, b]) => {
      row([() => cell(0, `* ${a}: ${b}`, 12)]);
      merges.push(`A${R}:J${R}`);
    });
  }
  R++;
  row([
    () => cell(0, tr("المحاسب"), 7),
    () => cell(4, tr("المدير العام") + (D.A && D.A.ok ? ` — ✓ ${tr("معتمد")} ${D.A.by} ${D.A.date}` : ""), 7),
    () => cell(8, tr("الختم"), 7),
  ]);
  const widths = [11, 24, 13, 11, 11, 13, 12, 10, 9, 14];
  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView rightToLeft="1" workbookViewId="0"/></sheetViews>
<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols><sheetData>${rows.join("")}</sheetData><mergeCells count="${merges.length}">${merges.map((x) => `<mergeCell ref="${x}"/>`).join("")}</mergeCells>
<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="1"/></worksheet>`;
  return [
    [
      "[Content_Types].xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
    ],
    [
      "_rels/.rels",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    ],
    [
      "xl/workbook.xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView/></bookViews><sheets><sheet name="${xEsc(m)}" sheetId="1" r:id="rId1"/></sheets><calcPr fullCalcOnLoad="1"/></workbook>`,
    ],
    [
      "xl/_rels/workbook.xml.rels",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    ],
    ["xl/styles.xml", XSTY],
    ["xl/worksheets/sheet1.xml", sheet],
  ];
}
async function makePayXlsx(m) {
  const blob = zipStore(payXlsxParts(m));
  if (!downloads) throw new Error(tr("الحفظ غير متاح في هذا العرض"));
  try {
    await downloads.save({ filename: `${tr("كشف المرتبات")} ${m}.xlsx`, data: blob });
    S.lastPdf = "pay";
  } catch (err) {
    if (err && err.code === "declined") toast("لم يُحفظ الملف");
    else throw new Error((err && err.message) || "تعذر الحفظ");
  }
}
async function makeEmpPdf(id) {
  const e = staffById(id);
  if (!e) return;
  const L = salEntries(id).sort(
    (a, b) => (a.salMonth || "").localeCompare(b.salMonth || "") || String(a.date).localeCompare(String(b.date)),
  );
  const blocks = [
    `<div class="rb"><h2>${tr("كشف الموظف")}: ${esc(e.name)}${e.no ? ` (${esc(e.no)})` : ""}</h2><p style="margin:0 0 8px">${tr("الراتب الأساسي")}: <b class="num">${money(e.salary)}</b> · ${tr("البدلات")}: <b class="num">${money(e.allow)}</b> · ${staffMode(e) === "bank" ? "BANK" : "CASH"}</p>${tbl(
      [tr("الشهر"), tr("التاريخ"), tr("البيان"), tr("الأساسي + البدلات"), tr("السلفيات"), tr("خصم الغياب"), tr("أخرى"), tr("المبلغ")],
      L.map((x) => {
        const oth = x.salOther != null ? n(x.salOther) : r2p(n(x.salAdd) - n(x.salDed));
        return `<tr><td>${esc(monthName(x.salMonth || prevMonthOf(x.date)))}</td><td class="num">${esc(x.date || "")}</td><td>${x.salAdv ? tr("سلفة") : tr("راتب")}</td><td class="num">${x.salAdv ? "" : money(n(x.salGross) + n(x.salAllow))}</td><td class="num">${x.salAdv ? "" : money(x.salAdvDed)}</td><td class="num">${x.salAdv ? "" : n(x.salAbsDed) ? money(x.salAbsDed) : ""}</td><td class="num">${x.salAdv || !oth ? "" : money(oth)}</td><td class="num"><b>${money(x.amount)}</b></td></tr>`;
      }),
      `<tr><th colspan="7">${tr("مجموع ما استلمه")}</th><th class="num">${money(r2p(L.reduce((a, x) => a + n(x.amount), 0)))}</th></tr>`,
    )}</div>`,
  ];
  await cuPdf(`${tr("كشف الموظف")} — ${esc(e.name)}`, blocks, `${tr("كشف الموظف")} ${e.name}.pdf`, "pay");
}
