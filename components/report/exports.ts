// Excel / PDF / CSV exports for the Enrollment report. Browser-only; the libraries are
// loaded on demand so they never weigh on the page. Every export is built from the
// same Tree the table shows (lib/report/aggregate), always fully expanded.

import { flatten, type Counts, type Filters, type Tree } from "@/lib/report/aggregate";
import { COURSE_LABELS, LEVEL_LABELS } from "@/lib/report/classify";

export const COLORS = {
  header: "FCE4D6", row: "FFFFFF", course: "E2EFDA", year: "FFF2CC", grand: "DDEBF7", text: "1F2937", border: "9CA3AF",
};
const COUNT_KEYS: (keyof Counts)[] = ["Repeater", "Retaker", "New", "Total"];

export const courseLabel = (c: string) => {
  const l = COURSE_LABELS[c];
  if (!l) return c;
  return l.toLowerCase() === c.toLowerCase() ? l : `${c} (${l})`;
};
export const levelLabel = (l: string) => (LEVEL_LABELS[l] ? `${l} – ${LEVEL_LABELS[l]}` : l);

export function describeFilters(f: Filters): string {
  const parts: string[] = [];
  if (f.status.length) parts.push(`Status: ${f.status.join(", ")}`);
  if (f.year.length) parts.push(`Start year: ${f.year.join(", ")}`);
  if (f.course.length) parts.push(`Course: ${f.course.join(", ")}`);
  if (f.level.length) parts.push(`Level: ${f.level.join(", ")}`);
  if (f.type.length) parts.push(`Student type: ${f.type.join(", ")}`);
  if (f.from || f.to) parts.push(`Course start: ${f.from || "…"} to ${f.to || "…"}`);
  return parts.length ? parts.join(" · ") : "All enrollments (no filters)";
}
const title = (f: Filters) => `Student Enrollment Summary – ${f.view === "detailed" ? "Detailed by Course Level" : "Summary by Course Name"}`;
const fileBase = (f: Filters, today: string) => `enrollment-report-${f.view}-${today}`;

function download(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

// ---------- CSV: flat, one row per line of the table, no merged cells ----------
export function exportCsv(tree: Tree, f: Filters, today: string) {
  const head = ["Row Type", "Course Status", "Start Year", "Course Name", ...(f.view === "detailed" ? ["Course Level"] : []), "Repeater", "Retaker", "New", "Total"];
  const kindName = { detail: "Detail", "course-total": "Course subtotal", "year-total": "Year subtotal", "grand-total": "Grand total" };
  const esc = (v: string | number) => { const s = String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const lines = [head.map(esc).join(",")];
  for (const r of flatten(tree, f.view)) {
    lines.push([
      kindName[r.kind], r.status, r.year, r.course, ...(f.view === "detailed" ? [r.level] : []),
      ...COUNT_KEYS.map((k) => r.counts[k]),
    ].map(esc).join(","));
  }
  if (tree.statuses.length > 1) {
    lines.push(["Grand total", "All statuses", "", "", ...(f.view === "detailed" ? [""] : []), ...COUNT_KEYS.map((k) => tree.counts[k])].map(esc).join(","));
  }
  download(new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" }), `${fileBase(f, today)}.csv`);
}

// ---------- Excel: the report layout with merges, colours, borders and formulas ----------
export async function exportXlsx(tree: Tree, f: Filters, today: string) {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "ConfiDentist dashboard";
  const ws = wb.addWorksheet(f.view === "detailed" ? "Detailed" : "Summary", {
    views: [{ state: "frozen", ySplit: 5 }],
    pageSetup: { orientation: "landscape", paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: "4:5" },
  });
  const det = f.view === "detailed";
  const lead = det ? 4 : 3;                  // Status, Year, Course(, Level)
  const nCols = lead + 4;
  const col = (i: number) => String.fromCharCode(64 + i); // 1 -> A
  const cR = lead + 1, cT = lead + 4;         // first count column, Total column
  ws.columns = [
    { width: 16 }, { width: 13 }, { width: 28 }, ...(det ? [{ width: 26 }] : []),
    { width: 12 }, { width: 12 }, { width: 12 }, { width: 12 },
  ];
  const thin = { style: "thin" as const, color: { argb: "FF" + COLORS.border } };
  const border = { top: thin, left: thin, bottom: thin, right: thin };
  const fill = (hex: string) => ({ type: "pattern" as const, pattern: "solid" as const, fgColor: { argb: "FF" + hex } });
  const font = (bold: boolean, size = 11) => ({ name: "Calibri", size, bold, color: { argb: "FF" + COLORS.text } });

  ws.mergeCells(1, 1, 1, nCols);
  ws.getCell(1, 1).value = title(f);
  ws.getCell(1, 1).font = font(true, 14);
  ws.mergeCells(2, 1, 2, nCols);
  ws.getCell(2, 1).value = `${describeFilters(f)} · Generated ${today}`;
  ws.getCell(2, 1).font = font(false, 10);

  // Grouped header (rows 4-5).
  const H1 = 4, H2 = 5;
  const leadNames = ["Course Status", "Start Date (Year)", "Course Name", ...(det ? ["Course Level"] : [])];
  leadNames.forEach((n, i) => { ws.mergeCells(H1, i + 1, H2, i + 1); ws.getCell(H1, i + 1).value = n; });
  ws.mergeCells(H1, cR, H1, cT);
  ws.getCell(H1, cR).value = "Students Num";
  ["Repeater", "Retaker", "New", "Total"].forEach((n, i) => { ws.getCell(H2, cR + i).value = n; });
  for (const r of [H1, H2]) for (let c = 1; c <= nCols; c++) {
    const cell = ws.getCell(r, c);
    cell.fill = fill(COLORS.header); cell.font = font(true); cell.border = border;
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
  }
  ws.getRow(H1).height = 22; ws.getRow(H2).height = 20;

  let r = H2 + 1;
  const sumOf = (cells: number[], c: number) => (cells.length ? `SUM(${cells.map((x) => `${col(c)}${x}`).join(",")})` : "0");
  const writeRow = (row: number, kind: "detail" | "course" | "year" | "grand", counts: Counts, sources?: number[]) => {
    const bg = kind === "detail" ? COLORS.row : kind === "course" ? COLORS.course : kind === "year" ? COLORS.year : COLORS.grand;
    for (let c = 1; c <= nCols; c++) {
      const cell = ws.getCell(row, c);
      cell.border = border;
      cell.font = font(kind !== "detail");
      cell.fill = fill(bg);
    }
    COUNT_KEYS.forEach((k, i) => {
      const c = cR + i, cell = ws.getCell(row, c);
      if (k === "Total") cell.value = { formula: `SUM(${col(cR)}${row}:${col(cR + 2)}${row})`, result: counts.Total };
      else if (sources) cell.value = { formula: sumOf(sources, c), result: counts[k] };
      else cell.value = counts[k];
      cell.alignment = { horizontal: "center", vertical: "middle" };
      cell.numFmt = "0";
    });
  };
  const label = (row: number, c1: number, c2: number, text: string, kind: "course" | "year" | "grand") => {
    if (c2 > c1) ws.mergeCells(row, c1, row, c2);
    const cell = ws.getCell(row, c1);
    cell.value = text; cell.font = font(true);
    cell.alignment = { vertical: "middle", horizontal: kind === "course" ? "left" : "right", indent: 1 };
  };
  const mergeLead = (c: number, r1: number, r2: number, text: string) => {
    if (r2 > r1) ws.mergeCells(r1, c, r2, c);
    const cell = ws.getCell(r1, c);
    cell.value = text; cell.font = font(true);
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
  };

  const statusTotals: number[] = [];
  for (const s of tree.statuses) {
    const sStart = r;
    const yearTotals: number[] = [];
    for (const y of s.years) {
      const yStart = r;
      const courseRows: number[] = [];
      for (const c of y.courses) {
        if (!det) {
          writeRow(r, "detail", c.counts);
          ws.getCell(r, 3).value = courseLabel(c.course);
          ws.getCell(r, 3).alignment = { vertical: "middle", indent: 1 };
          courseRows.push(r); r++;
        } else {
          const cStart = r;
          const levelRows: number[] = [];
          for (const l of c.levels) {
            writeRow(r, "detail", l.counts);
            ws.getCell(r, 4).value = levelLabel(l.level);
            ws.getCell(r, 4).alignment = { vertical: "middle", indent: 1 };
            levelRows.push(r); r++;
          }
          writeRow(r, "course", c.counts, levelRows);
          label(r, 4, 4, `Total (${c.course})`, "course");
          courseRows.push(r);
          mergeLead(3, cStart, r, courseLabel(c.course));
          ws.getCell(cStart, 3).fill = fill(COLORS.row);
          r++;
        }
      }
      writeRow(r, "year", y.counts, courseRows);
      label(r, 3, lead, `Total (${y.year})`, "year");
      yearTotals.push(r);
      mergeLead(2, yStart, r, y.year);
      ws.getCell(yStart, 2).fill = fill(COLORS.row);
      r++;
    }
    writeRow(r, "grand", s.counts, yearTotals);
    label(r, 2, lead, `Grand total (${s.status})`, "grand");
    mergeLead(1, sStart, r, s.status);
    ws.getCell(sStart, 1).fill = fill(COLORS.row);
    statusTotals.push(r);
    r++;
  }
  if (tree.statuses.length > 1) {
    writeRow(r, "grand", tree.counts, statusTotals);
    label(r, 1, lead, "Grand total (all statuses)", "grand");
    r++;
  }
  if (!tree.statuses.length) {
    ws.mergeCells(r, 1, r, nCols);
    ws.getCell(r, 1).value = "No enrollments match these filters.";
  }

  const buf = await wb.xlsx.writeBuffer();
  download(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), `${fileBase(f, today)}.xlsx`);
}

// ---------- PDF: A4 landscape, header repeated on every page ----------
export async function exportPdf(tree: Tree, f: Filters, today: string) {
  const { jsPDF } = await import("jspdf");
  const autoTable = (await import("jspdf-autotable")).default;
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  const det = f.view === "detailed";
  const lead = det ? 4 : 3;
  const rgb = (hex: string): [number, number, number] => [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16)];
  const text = rgb(COLORS.text);

  type C = { content: string | number; rowSpan?: number; colSpan?: number; styles?: Record<string, unknown> };
  const body: C[][] = [];
  const nums = (c: Counts, bg: string, bold: boolean): C[] =>
    COUNT_KEYS.map((k) => ({ content: c[k], styles: { halign: "center", fillColor: rgb(bg), fontStyle: bold ? "bold" : "normal" } }));
  const lbl = (t: string, bg: string, colSpan = 1, halign = "right"): C => ({ content: t, colSpan, styles: { fillColor: rgb(bg), fontStyle: "bold", halign } });
  const leadCell = (t: string, rowSpan: number): C => ({ content: t, rowSpan, styles: { fontStyle: "bold", valign: "middle", halign: "center", fillColor: [255, 255, 255] } });

  // Status and Year are written on the first row of their group (not row-spanned):
  // a row span longer than a page makes the PDF library push the whole group to the
  // next page and leave blank pages. Course names (a few rows each) are row-spanned.
  const plain = (t: string): C => ({ content: t, styles: { fontStyle: "bold", halign: "center", fillColor: [255, 255, 255] } });
  for (const s of tree.statuses) {
    const sRows: C[][] = [];
    for (const y of s.years) {
      const yRows: C[][] = [];
      for (const c of y.courses) {
        if (!det) { yRows.push([{ content: courseLabel(c.course) }, ...nums(c.counts, COLORS.row, false)]); continue; }
        const cRows: C[][] = c.levels.map((l) => [{ content: levelLabel(l.level) }, ...nums(l.counts, COLORS.row, false)]);
        cRows.push([lbl(`Total (${c.course})`, COLORS.course, 1, "left"), ...nums(c.counts, COLORS.course, true)]);
        cRows[0].unshift(leadCell(courseLabel(c.course), cRows.length));
        yRows.push(...cRows);
      }
      yRows.push([lbl(`Total (${y.year})`, COLORS.year, lead - 2), ...nums(y.counts, COLORS.year, true)]);
      yRows.forEach((row, i) => row.unshift(plain(i === 0 ? y.year : "")));
      sRows.push(...yRows);
    }
    sRows.push([lbl(`Grand total (${s.status})`, COLORS.grand, lead - 1), ...nums(s.counts, COLORS.grand, true)]);
    sRows.forEach((row, i) => row.unshift(plain(i === 0 ? s.status : "")));
    body.push(...sRows);
  }
  if (tree.statuses.length > 1) body.push([lbl("Grand total (all statuses)", COLORS.grand, lead), ...nums(tree.counts, COLORS.grand, true)]);
  if (!tree.statuses.length) body.push([{ content: "No enrollments match these filters.", colSpan: lead + 4 }]);

  const headStyle = { fillColor: rgb(COLORS.header), textColor: text, fontStyle: "bold" as const, halign: "center" as const, valign: "middle" as const };
  const leadHead = ["Course Status", "Start Date (Year)", "Course Name", ...(det ? ["Course Level"] : [])].map((t) => ({ content: t, rowSpan: 2, styles: headStyle }));
  doc.setTextColor(...text);
  doc.setFontSize(14); doc.setFont("helvetica", "bold");
  doc.text(title(f), 12, 14);
  doc.setFontSize(9); doc.setFont("helvetica", "normal");
  doc.text(`${describeFilters(f)} · Generated ${today}`, 12, 20);

  autoTable(doc, {
    startY: 25,
    margin: { left: 12, right: 12, top: 14, bottom: 14 },
    head: [
      [...leadHead, { content: "Students Num", colSpan: 4, styles: headStyle }],
      ["Repeater", "Retaker", "New", "Total"].map((t) => ({ content: t, styles: headStyle })),
    ],
    body: body as never,
    showHead: "everyPage",
    theme: "grid",
    styles: { fontSize: 9.5, textColor: text, lineColor: rgb(COLORS.border), lineWidth: 0.2, cellPadding: 2 },
    columnStyles: Object.fromEntries([...Array(4)].map((_, i) => [lead + i, { cellWidth: 24, halign: "center" }])),
    didDrawPage: () => {
      const n = doc.getNumberOfPages();
      doc.setFontSize(8);
      doc.text(`Page ${n}`, doc.internal.pageSize.getWidth() - 24, doc.internal.pageSize.getHeight() - 6);
    },
  });
  download(doc.output("blob"), `${fileBase(f, today)}.pdf`);
}
