"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { ChevronDown, ChevronRight, Download, FileSpreadsheet, FileText, Printer, X, Info, AlertTriangle } from "lucide-react";
import { filtersToQuery, EMPTY_FILTERS, type Counts, type Filters, type Tree } from "@/lib/report/aggregate";
import { LEVEL_LABELS } from "@/lib/report/classify";
import { courseLabel, levelLabel, describeFilters, exportCsv, exportPdf, exportXlsx } from "./exports";

export type ReportOptions = { status: string[]; year: string[]; course: string[]; level: string[]; type: string[] };
type Flag = { orderId: string; orderNumber: string; student: string; product: string; reason: string };
export type ReportNotes = {
  today: string; generatedAt: string; estimatedStarts: number; exactStarts: number;
  unclassified: Flag[]; review: Flag[]; excludedByStatus: Record<string, number>;
  mergedDuplicates: number; problems: string[];
};

type CellRef = { status: string; year?: string; course?: string; level?: string };
type CountKey = keyof Counts;
const COUNT_KEYS: CountKey[] = ["Repeater", "Retaker", "New", "Total"];
const TYPE_TITLE: Record<CountKey, string> = { Repeater: "Repeaters", Retaker: "Retakers", New: "New students", Total: "All students" };

// ---------------------------------------------------------------- filter widgets
function MultiSelect({ label, values, options, onChange, render }: {
  label: string; values: string[]; options: string[]; onChange: (v: string[]) => void; render?: (v: string) => string;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) ref.current.open = false; };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);
  const summary = values.length === 0 ? "All" : values.length <= 2 ? values.map((v) => render?.(v) ?? v).join(", ") : `${values.length} selected`;
  return (
    <div className="rp-field">
      <span className="rp-field-label">{label}</span>
      <details className="rp-ms" ref={ref}>
        <summary className="rp-ms-btn" aria-label={`${label}: ${summary}`}>
          <span className="rp-ms-value">{summary}</span>
          <ChevronDown size={15} aria-hidden="true" />
        </summary>
        <div className="rp-ms-menu" role="group" aria-label={label}>
          <div className="rp-ms-actions">
            <button type="button" onClick={() => onChange(options)}>Select all</button>
            <button type="button" onClick={() => onChange([])}>Clear</button>
          </div>
          {options.map((o) => (
            <label key={o} className="rp-ms-opt">
              <input type="checkbox" checked={values.includes(o)}
                onChange={(e) => onChange(e.target.checked ? [...values, o] : values.filter((v) => v !== o))} />
              <span>{render?.(o) ?? o}</span>
            </label>
          ))}
        </div>
      </details>
    </div>
  );
}

// ---------------------------------------------------------------- drill-down
type DrillRow = {
  id: string; studentKey: string; studentName: string; email: string; phone: string;
  course: string; level: string; cohort: string; start: string; startExact: boolean;
  status: string; type: string | null; typeReason: string; product: string;
  orderId: string; orderNumber: string; orderDate: string; mergedOrders: string[];
};
type Drill = { title: string; expected: number; cell: CellRef & { type: CountKey } };

function fmtDate(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-CA", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

function DrillDown({ drill, filters, onClose }: { drill: Drill; filters: Filters; onClose: () => void }) {
  const [state, setState] = useState<{ loading: boolean; error?: string; rows?: DrillRow[]; journeys?: Record<string, DrillRow[]> }>({ loading: true });
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [q, setQ] = useState("");
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    let alive = true;
    const qs = Object.fromEntries(new URLSearchParams(filtersToQuery(filters)));
    fetch("/api/reports/enrollments", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ filters: qs, cell: drill.cell }),
    })
      .then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error || `Error ${r.status}`); return j; })
      .then((j) => alive && setState({ loading: false, rows: j.rows, journeys: j.journeys }))
      .catch((e) => alive && setState({ loading: false, error: e.message }));
    return () => { alive = false; };
  }, [drill, filters]);

  const rows = (state.rows || []).filter((r) => !q || `${r.studentName} ${r.email} ${r.orderNumber}`.toLowerCase().includes(q.toLowerCase()));
  const n = state.rows?.length ?? 0;

  return (
    <div className="rp-modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="rp-modal" role="dialog" aria-modal="true" aria-labelledby="rp-drill-title">
        <div className="rp-modal-head">
          <div>
            <h2 id="rp-drill-title" className="rp-modal-title">{drill.title}</h2>
            {!state.loading && !state.error && (
              <p className={`rp-modal-sub ${n === drill.expected ? "" : "rp-bad"}`}>
                {n} enrollment{n === 1 ? "" : "s"}
                {n === drill.expected ? " · matches the count in the table" : ` · the table shows ${drill.expected}. Reload the page, the data changed.`}
              </p>
            )}
          </div>
          <button ref={closeRef} className="rp-icon-btn" onClick={onClose} aria-label="Close"><X size={20} /></button>
        </div>
        {state.loading && <div className="rp-modal-body rp-muted">Loading students…</div>}
        {state.error && <div className="rp-modal-body rp-error" role="alert">Could not load the students: {state.error}</div>}
        {state.rows && (
          <div className="rp-modal-body">
            {n > 8 && (
              <input className="rp-input rp-modal-search" placeholder="Search name, email or order #" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search students" />
            )}
            <table className="rp-drill">
              <thead>
                <tr><th>Student</th><th>Course</th><th>Course start</th><th>Type</th><th>Order</th><th aria-label="Journey" /></tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const journey = state.journeys?.[r.studentKey] || [];
                  const isOpen = !!open[r.id];
                  return (
                    <Fragment key={r.id}>
                      <tr>
                        <td>
                          <div className="rp-strong">{r.studentName}</div>
                          {r.email && <div><a className="rp-link-muted" href={`mailto:${r.email}`}>{r.email}</a></div>}
                          {r.phone && <div><a className="rp-link-muted" href={`tel:${r.phone}`}>{r.phone}</a></div>}
                        </td>
                        <td>
                          <div className="rp-strong">{r.course} · {r.level}</div>
                          <div className="rp-muted">{r.product}</div>
                        </td>
                        <td className="nowrap">
                          {fmtDate(r.start)}
                          {!r.startExact && <div className="rp-muted" title="No published schedule for this cohort: start estimated from the exam month and program length">estimated</div>}
                          <div className="rp-muted">{r.cohort}</div>
                        </td>
                        <td><span className={`rp-type rp-type-${(r.type || "none").toLowerCase()}`} title={r.typeReason}>{r.type || "Unclassified"}</span></td>
                        <td className="nowrap">
                          <Link href={`/orders/${r.orderId}`} className="rp-link">#{r.orderNumber}</Link>
                          {r.mergedOrders.length > 0 && <div className="rp-muted" title="Other orders for the same course offering, counted once">+ {r.mergedOrders.map((o) => `#${o}`).join(", ")}</div>}
                          <div><Link href={`/wc-orders?customer=${encodeURIComponent(r.orderNumber)}`} className="rp-link-muted">Open student</Link></div>
                        </td>
                        <td>
                          <button className="rp-journey-btn" aria-expanded={isOpen} onClick={() => setOpen((o) => ({ ...o, [r.id]: !o[r.id] }))}>
                            {isOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />} Journey ({journey.length})
                          </button>
                        </td>
                      </tr>
                      {isOpen && (
                        <tr className="rp-journey-row">
                          <td colSpan={6}>
                            <ol className="rp-journey">
                              {journey.map((j) => (
                                <li key={j.id} className={j.id === r.id ? "rp-journey-current" : ""}>
                                  <span className="rp-journey-date">{fmtDate(j.start)}</span>
                                  <span className="rp-strong">{j.course} · {j.level}</span>
                                  <span className="rp-muted">{j.cohort}</span>
                                  <span className={`rp-type rp-type-${(j.type || "none").toLowerCase()}`}>{j.type || "Unclassified"}</span>
                                  <span className="rp-muted">{j.status}</span>
                                  <Link href={`/orders/${j.orderId}`} className="rp-link">#{j.orderNumber}</Link>
                                </li>
                              ))}
                            </ol>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
                {!rows.length && <tr><td colSpan={6} className="rp-muted">No students match.</td></tr>}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- main
export default function EnrollmentReport({ tree, filters, options, notes, uniqueStudents }: {
  tree: Tree; filters: Filters; options: ReportOptions; notes: ReportNotes; uniqueStudents: number;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [draft, setDraft] = useState<Filters>(filters);
  useEffect(() => setDraft(filters), [filters]);
  const det = filters.view === "detailed";
  const dirty = filtersToQuery({ ...draft, view: filters.view }) !== filtersToQuery(filters);

  // Collapsed groups (everything starts expanded).
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const toggle = (k: string) => setCollapsed((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const allKeys = useMemo(() => {
    const ks: string[] = [];
    for (const s of tree.statuses) {
      ks.push(`s:${s.status}`);
      for (const y of s.years) {
        ks.push(`y:${s.status}|${y.year}`);
        for (const c of y.courses) ks.push(`c:${s.status}|${y.year}|${c.course}`);
      }
    }
    return ks;
  }, [tree]);

  const [drill, setDrill] = useState<Drill | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const go = (f: Filters) => startTransition(() => router.push(`/reports?${filtersToQuery(f)}`, { scroll: false }));
  const setView = (view: Filters["view"]) => go({ ...filters, view });

  const run = async (kind: string, fn: () => Promise<void> | void) => {
    setBusy(kind); setExportError(null);
    try { await fn(); } catch (e) { setExportError(`${kind} export failed: ${(e as Error).message}`); }
    finally { setBusy(null); }
  };
  const print = () => {
    setCollapsed(new Set());
    setTimeout(() => window.print(), 50);
  };

  // ---- table rows
  type Cell = { key: string; node: React.ReactNode; rowSpan?: number; colSpan?: number; className?: string };
  type Row = { key: string; kind: "detail" | "course" | "year" | "grand"; cells: Cell[] };
  const lead = det ? 4 : 3;

  const countCells = (counts: Counts, ref: CellRef, title: string, bold: boolean): Cell[] =>
    COUNT_KEYS.map((k) => ({
      key: k, className: "rp-num",
      node: counts[k] === 0 ? <span className={bold ? "rp-zero rp-strong" : "rp-zero"}>0</span> : (
        <button type="button" className="rp-count" onClick={() => setDrill({ title: `${title} · ${TYPE_TITLE[k]}`, expected: counts[k], cell: { ...ref, type: k } })}
          title={`Show the ${counts[k]} ${k === "Total" ? "" : k.toLowerCase() + " "}enrollment${counts[k] === 1 ? "" : "s"}`}>
          {counts[k]}
        </button>
      ),
    }));
  const toggler = (k: string, label: string) => (
    <button type="button" className="rp-toggle" aria-expanded={!collapsed.has(k)} onClick={() => toggle(k)}>
      {collapsed.has(k) ? <ChevronRight size={16} aria-hidden="true" /> : <ChevronDown size={16} aria-hidden="true" />}
      <span>{label}</span>
    </button>
  );
  const labelCell = (text: string, colSpan: number, align: "left" | "right" = "right"): Cell =>
    ({ key: "label", node: text, colSpan, className: `rp-sublabel rp-${align}` });

  const rows: Row[] = [];
  for (const s of tree.statuses) {
    const sk = `s:${s.status}`;
    const sRows: Row[] = [];
    if (!collapsed.has(sk)) {
      for (const y of s.years) {
        const yk = `y:${s.status}|${y.year}`;
        const yRows: Row[] = [];
        if (!collapsed.has(yk)) {
          for (const c of y.courses) {
            const ref = { status: s.status, year: y.year, course: c.course };
            if (!det) {
              yRows.push({ key: `${yk}|${c.course}`, kind: "detail", cells: [
                { key: "course", node: courseLabel(c.course), className: "rp-course" },
                ...countCells(c.counts, ref, `${s.status} · ${y.year} · ${c.course}`, false)] });
              continue;
            }
            const ck = `c:${s.status}|${y.year}|${c.course}`;
            const cRows: Row[] = [];
            if (!collapsed.has(ck)) {
              for (const l of c.levels) cRows.push({ key: `${ck}|${l.level}`, kind: "detail", cells: [
                { key: "level", node: <span title={LEVEL_LABELS[l.level] || l.level}>{levelLabel(l.level)}</span>, className: "rp-level" },
                ...countCells(l.counts, { ...ref, level: l.level }, `${s.status} · ${y.year} · ${c.course} · ${l.level}`, false)] });
            }
            cRows.push({ key: `${ck}|total`, kind: "course", cells: [labelCell(`Total (${c.course})`, 1, "left"),
              ...countCells(c.counts, ref, `${s.status} · ${y.year} · ${c.course}`, true)] });
            cRows[0].cells.unshift({ key: "course", node: toggler(ck, courseLabel(c.course)), rowSpan: cRows.length, className: "rp-merged rp-course" });
            yRows.push(...cRows);
          }
        }
        yRows.push({ key: `${yk}|total`, kind: "year", cells: [labelCell(`Total (${y.year})`, lead - 2),
          ...countCells(y.counts, { status: s.status, year: y.year }, `${s.status} · ${y.year}`, true)] });
        yRows[0].cells.unshift({ key: "year", node: toggler(yk, y.year), rowSpan: yRows.length, className: "rp-merged" });
        sRows.push(...yRows);
      }
    }
    sRows.push({ key: `${sk}|total`, kind: "grand", cells: [labelCell(`Grand total (${s.status})`, lead - 1),
      ...countCells(s.counts, { status: s.status }, s.status, true)] });
    sRows[0].cells.unshift({ key: "status", node: toggler(sk, s.status), rowSpan: sRows.length, className: "rp-merged rp-status" });
    rows.push(...sRows);
  }
  if (tree.statuses.length > 1) {
    rows.push({ key: "all-total", kind: "grand", cells: [labelCell("Grand total (all statuses)", lead), ...countCells(tree.counts, { status: "" }, "All statuses", true)] });
  }

  const cards: { label: string; value: number; hint: string; type?: CountKey }[] = [
    { label: "Total Students", value: tree.counts.Total, hint: "Enrollment count (one per student per course offering)", type: "Total" },
    { label: "New Students", value: tree.counts.New, hint: "First enrollment in that course", type: "New" },
    { label: "Retakers", value: tree.counts.Retaker, hint: "Paid again for a course they took before", type: "Retaker" },
    { label: "Repeaters", value: tree.counts.Repeater, hint: "Free repeat after a paid enrollment", type: "Repeater" },
  ];
  const excludedTotal = Object.values(notes.excludedByStatus).reduce((a, b) => a + b, 0);

  return (
    <div className={`rp-root ${pending ? "rp-pending" : ""}`}>
      <div className="rp-titlebar">
        <div>
          <h1 className="rp-h1">Student Enrollment Summary</h1>
          <p className="rp-muted">{describeFilters(filters)} · as of {fmtDate(notes.today)}</p>
        </div>
        <div className="rp-viewswitch rp-noprint" role="tablist" aria-label="Report type">
          <button role="tab" aria-selected={!det} className={!det ? "on" : ""} onClick={() => setView("summary")}>Summary by Course Name</button>
          <button role="tab" aria-selected={det} className={det ? "on" : ""} onClick={() => setView("detailed")}>Detailed by Course Level</button>
        </div>
      </div>

      {/* Filters */}
      <form className="rp-filters rp-noprint" onSubmit={(e) => { e.preventDefault(); go({ ...draft, view: filters.view }); }}>
        <MultiSelect label="Course Status" values={draft.status} options={options.status} onChange={(v) => setDraft({ ...draft, status: v })} />
        <MultiSelect label="Start Year" values={draft.year} options={options.year} onChange={(v) => setDraft({ ...draft, year: v })} />
        <MultiSelect label="Course Name" values={draft.course} options={options.course} onChange={(v) => setDraft({ ...draft, course: v })} />
        <MultiSelect label="Course Level" values={draft.level} options={options.level} onChange={(v) => setDraft({ ...draft, level: v })} render={levelLabel} />
        <MultiSelect label="Student Type" values={draft.type} options={options.type} onChange={(v) => setDraft({ ...draft, type: v })} />
        <div className="rp-field rp-field-range">
          <span className="rp-field-label" id="rp-range-label">Course start date range</span>
          <div className="rp-range" role="group" aria-labelledby="rp-range-label">
            <input type="date" className="rp-input" value={draft.from} max={draft.to || undefined} onChange={(e) => setDraft({ ...draft, from: e.target.value })} aria-label="Course start from" />
            <span>to</span>
            <input type="date" className="rp-input" value={draft.to} min={draft.from || undefined} onChange={(e) => setDraft({ ...draft, to: e.target.value })} aria-label="Course start to" />
          </div>
        </div>
        <div className="rp-filter-actions">
          <button type="submit" className="rp-btn rp-btn-primary" disabled={!dirty || pending}>{pending ? "Applying…" : "Apply Filters"}</button>
          <button type="button" className="rp-btn" onClick={() => { setDraft({ ...EMPTY_FILTERS, view: filters.view }); go({ ...EMPTY_FILTERS, view: filters.view }); }}>Reset Filters</button>
        </div>
      </form>

      {/* Summary cards */}
      <div className="rp-cards">
        {cards.map((c) => (
          <button key={c.label} type="button" className="rp-card" disabled={!c.value}
            onClick={() => c.type && setDrill({ title: c.label, expected: c.value, cell: { status: "", type: c.type } })}>
            <span className="rp-card-label">{c.label}</span>
            <span className="rp-card-value">{c.value.toLocaleString("en-CA")}</span>
            <span className="rp-card-hint">{c.hint}</span>
          </button>
        ))}
      </div>
      <p className="rp-unique"><strong>{uniqueStudents.toLocaleString("en-CA")}</strong> unique individual students in these enrollments (a student in two courses counts once here, twice above).</p>

      {/* Toolbar */}
      <div className="rp-toolbar rp-noprint">
        <div className="rp-toolbar-group">
          <button className="rp-btn" onClick={() => setCollapsed(new Set())}>Expand All</button>
          <button className="rp-btn" onClick={() => setCollapsed(new Set(allKeys))}>Collapse All</button>
        </div>
        <div className="rp-toolbar-group">
          <button className="rp-btn" disabled={!!busy} onClick={() => run("Excel", () => exportXlsx(tree, filters, notes.today))}><FileSpreadsheet size={16} /> {busy === "Excel" ? "Preparing…" : "Excel (.xlsx)"}</button>
          <button className="rp-btn" disabled={!!busy} onClick={() => run("PDF", () => exportPdf(tree, filters, notes.today))}><FileText size={16} /> {busy === "PDF" ? "Preparing…" : "PDF"}</button>
          <button className="rp-btn" disabled={!!busy} onClick={() => run("CSV", () => exportCsv(tree, filters, notes.today))}><Download size={16} /> CSV</button>
          <button className="rp-btn" onClick={print}><Printer size={16} /> Print</button>
        </div>
      </div>
      {exportError && <div className="rp-error rp-noprint" role="alert">{exportError}</div>}
      {notes.problems.length > 0 && (
        <div className="rp-error" role="alert"><AlertTriangle size={16} /> Totals did not reconcile: {notes.problems.slice(0, 3).join("; ")}</div>
      )}

      {/* Report table */}
      {tree.statuses.length === 0 ? (
        <div className="rp-empty">No enrollments match these filters. <button className="rp-linkbtn" onClick={() => go({ ...EMPTY_FILTERS, view: filters.view })}>Reset filters</button></div>
      ) : (
        <div className="rp-tablewrap">
          <table className={`rp-table ${det ? "rp-detailed" : "rp-summary"}`}>
            <colgroup>
              <col className="rp-c-status" /><col className="rp-c-year" /><col className="rp-c-course" />
              {det && <col className="rp-c-level" />}
              <col className="rp-c-num" /><col className="rp-c-num" /><col className="rp-c-num" /><col className="rp-c-num" />
            </colgroup>
            <thead>
              <tr className="rp-h1row">
                <th rowSpan={2} scope="col">Course Status</th>
                <th rowSpan={2} scope="col">Start Date (Year)</th>
                <th rowSpan={2} scope="col">Course Name</th>
                {det && <th rowSpan={2} scope="col">Course Level</th>}
                <th colSpan={4} scope="colgroup">Students Num</th>
              </tr>
              <tr className="rp-h2row">
                <th scope="col">Repeater</th><th scope="col">Retaker</th><th scope="col">New</th><th scope="col">Total</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key} className={`rp-row-${r.kind}`}>
                  {r.cells.map((c) => (
                    <td key={c.key} rowSpan={c.rowSpan} colSpan={c.colSpan} className={c.className}>{c.node}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* How the numbers are counted + data notes */}
      <details className="rp-notes">
        <summary><Info size={16} /> How these numbers are counted, and records that need review ({notes.unclassified.length + notes.review.length})</summary>
        <div className="rp-notes-body">
          <ul>
            <li><strong>Enrollment</strong> = one student in one course offering (course + cohort). Installments and several orders for the same offering (reservation + balance, upgrade) count once; {notes.mergedDuplicates} extra order lines were merged this way.</li>
            <li><strong>Counted orders:</strong> completed and processing (paid, or on an installment plan). Not counted: {excludedTotal ? Object.entries(notes.excludedByStatus).map(([k, v]) => `${v} ${k}`).join(", ") : "none"}. Refunded orders are never counted.</li>
            <li><strong>Start year</strong> uses the course start date, not the order date. For AFK, ACJ and OSCE the date in the product name is the exam; the start comes from the published schedule ({notes.exactStarts} enrollments in this view), otherwise exam month minus the program length ({notes.estimatedStarts}, marked "estimated").</li>
            <li><strong>Status:</strong> Upcoming = not started yet; Ongoing = started, exam or course end not reached; Completed = after the exam / course end.</li>
            <li><strong>Student type</strong> (per student, per course, in start order): <b>New</b> = first enrollment; <b>Retaker</b> = paid again after an earlier enrollment; <b>Repeater</b> = $0 enrollment after a paid one (free repeat). Free repeats that were never entered as an order cannot be counted. Order history starts in Nov 2020, so earlier students show as New.</li>
            <li><strong>Courses:</strong> exam-prep only (AFK, ACJ, OSCE, ADAT, NDECC, Situational Judgement, PLA, ACS, Interview). Mock exams, booklets, CE courses and events are not counted. Course level comes from the product name: {Object.entries(LEVEL_LABELS).map(([k, v]) => `${k} = ${v}`).join(", ")}.</li>
          </ul>
          {notes.unclassified.length > 0 && (
            <>
              <h3 className="rp-h3">Not counted: $0 enrollment with no earlier paid one ({notes.unclassified.length})</h3>
              <FlagTable rows={notes.unclassified} />
            </>
          )}
          {notes.review.length > 0 && (
            <>
              <h3 className="rp-h3">Not counted: payment lines or personalized products ({notes.review.length})</h3>
              <FlagTable rows={notes.review} />
            </>
          )}
        </div>
      </details>

      {drill && <DrillDown drill={drill} filters={filters} onClose={() => setDrill(null)} />}
    </div>
  );
}

function FlagTable({ rows }: { rows: Flag[] }) {
  return (
    <table className="rp-drill rp-flags">
      <thead><tr><th>Order</th><th>Student</th><th>Product</th><th>Why</th></tr></thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={`${r.orderNumber}-${i}`}>
            <td><Link className="rp-link" href={`/orders/${r.orderId}`}>#{r.orderNumber}</Link></td>
            <td>{r.student}</td><td>{r.product}</td><td className="rp-muted">{r.reason}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
