// Pure aggregation for the Enrollment report: filters + the Status → Year → Course →
// Level tree. Shared by the page (server), the table and every export (browser), so
// the screen, Excel, PDF and CSV are always built from the same numbers.
//
// Both report views read this one tree: the Summary view shows course rows (the sum
// of their levels), the Detailed view shows the level rows. Their grand totals are
// therefore identical by construction, and verifyTree() re-checks every subtotal.

import { COURSE_ORDER, STATUS_ORDER, type CourseStatus } from "./classify";

export type StudentType = "New" | "Retaker" | "Repeater";
export const TYPES: StudentType[] = ["Repeater", "Retaker", "New"];

/** The fields of an enrollment the table needs (the full record lives in enrollments.ts). */
export type ERec = {
  id: string; course: string; level: string; status: CourseStatus; year: string;
  start: string; type: StudentType | null;
};

export type Filters = {
  view: "summary" | "detailed";
  status: string[]; year: string[]; course: string[]; level: string[]; type: string[];
  from: string; to: string; // course start date range, YYYY-MM-DD
};
export const EMPTY_FILTERS: Filters = { view: "summary", status: [], year: [], course: [], level: [], type: [], from: "", to: "" };

export function parseFilters(sp: Record<string, string | string[] | undefined>): Filters {
  const list = (k: string) => {
    const v = sp[k];
    const s = Array.isArray(v) ? v.join(",") : v || "";
    return s.split(",").map((x) => x.trim()).filter(Boolean);
  };
  const date = (k: string) => { const v = String(sp[k] || ""); return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : ""; };
  return {
    view: sp.view === "detailed" ? "detailed" : "summary",
    status: list("status"), year: list("year"), course: list("course"), level: list("level"), type: list("type"),
    from: date("from"), to: date("to"),
  };
}
export function filtersToQuery(f: Filters): string {
  const q = new URLSearchParams();
  q.set("view", f.view);
  for (const k of ["status", "year", "course", "level", "type"] as const) if (f[k].length) q.set(k, f[k].join(","));
  if (f.from) q.set("from", f.from);
  if (f.to) q.set("to", f.to);
  return q.toString();
}

export function applyFilters<T extends ERec>(rows: T[], f: Filters): T[] {
  return rows.filter((e) =>
    (!f.status.length || f.status.includes(e.status)) &&
    (!f.year.length || f.year.includes(e.year)) &&
    (!f.course.length || f.course.includes(e.course)) &&
    (!f.level.length || f.level.includes(e.level)) &&
    (!f.type.length || (!!e.type && f.type.includes(e.type))) &&
    (!f.from || e.start >= f.from) &&
    (!f.to || e.start <= f.to));
}

export type Counts = { Repeater: number; Retaker: number; New: number; Total: number };
export type Cell = { counts: Counts; ids: Record<StudentType | "Total", string[]> };
export type LevelNode = Cell & { level: string };
export type CourseNode = Cell & { course: string; levels: LevelNode[] };
export type YearNode = Cell & { year: string; courses: CourseNode[] };
export type StatusNode = Cell & { status: CourseStatus; years: YearNode[] };
export type Tree = Cell & { statuses: StatusNode[] };

function emptyCell(): Cell {
  return { counts: { Repeater: 0, Retaker: 0, New: 0, Total: 0 }, ids: { Repeater: [], Retaker: [], New: [], Total: [] } };
}
function add(into: Cell, e: ERec) {
  if (!e.type) return; // unclassified records are never counted (listed in the notes)
  into.counts[e.type]++; into.counts.Total++;
  into.ids[e.type].push(e.id); into.ids.Total.push(e.id);
}
function courseRank(c: string) { const i = COURSE_ORDER.indexOf(c); return i < 0 ? 99 : i; }

export function buildTree(rows: ERec[]): Tree {
  const tree: Tree = { ...emptyCell(), statuses: [] };
  const sMap = new Map<string, StatusNode>(), yMap = new Map<string, YearNode>(),
    cMap = new Map<string, CourseNode>(), lMap = new Map<string, LevelNode>();
  for (const e of rows) {
    const sk = e.status, yk = `${sk}|${e.year}`, ck = `${yk}|${e.course}`, lk = `${ck}|${e.level}`;
    let s = sMap.get(sk); if (!s) { s = { ...emptyCell(), status: e.status, years: [] }; sMap.set(sk, s); tree.statuses.push(s); }
    let y = yMap.get(yk); if (!y) { y = { ...emptyCell(), year: e.year, courses: [] }; yMap.set(yk, y); s.years.push(y); }
    let c = cMap.get(ck); if (!c) { c = { ...emptyCell(), course: e.course, levels: [] }; cMap.set(ck, c); y.courses.push(c); }
    let l = lMap.get(lk); if (!l) { l = { ...emptyCell(), level: e.level }; lMap.set(lk, l); c.levels.push(l); }
    add(tree, e); add(s, e); add(y, e); add(c, e); add(l, e);
  }
  tree.statuses.sort((a, b) => STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status));
  for (const s of tree.statuses) {
    s.years.sort((a, b) => (s.status === "Completed" ? b.year.localeCompare(a.year) : a.year.localeCompare(b.year)));
    for (const y of s.years) {
      y.courses.sort((a, b) => courseRank(a.course) - courseRank(b.course) || a.course.localeCompare(b.course));
      for (const c of y.courses) c.levels.sort((a, b) => b.counts.Total - a.counts.Total || a.level.localeCompare(b.level));
    }
  }
  return tree;
}

/** Re-adds every level up the tree; returns the list of mismatches (empty = all reconcile). */
export function verifyTree(t: Tree): string[] {
  const errs: string[] = [];
  const keys: (keyof Counts)[] = ["Repeater", "Retaker", "New", "Total"];
  const sum = (cells: Cell[], k: keyof Counts) => cells.reduce((n, c) => n + c.counts[k], 0);
  const rowOk = (c: Cell, label: string) => {
    if (c.counts.Total !== c.counts.Repeater + c.counts.Retaker + c.counts.New) errs.push(`${label}: Total ≠ Repeater + Retaker + New`);
  };
  rowOk(t, "Grand total");
  for (const k of keys) if (sum(t.statuses, k) !== t.counts[k]) errs.push(`All statuses ${k}`);
  for (const s of t.statuses) {
    rowOk(s, s.status);
    for (const k of keys) if (sum(s.years, k) !== s.counts[k]) errs.push(`${s.status} ${k}: years ≠ grand total`);
    for (const y of s.years) {
      rowOk(y, `${s.status} ${y.year}`);
      for (const k of keys) if (sum(y.courses, k) !== y.counts[k]) errs.push(`${s.status} ${y.year} ${k}: courses ≠ year`);
      for (const c of y.courses) {
        rowOk(c, `${s.status} ${y.year} ${c.course}`);
        for (const k of keys) if (sum(c.levels, k) !== c.counts[k]) errs.push(`${s.status} ${y.year} ${c.course} ${k}: levels ≠ course`);
      }
    }
  }
  return errs;
}

/** Flat rows in display order, used by the CSV / Excel / PDF exports. */
export type FlatRow = {
  kind: "detail" | "course-total" | "year-total" | "grand-total";
  status: string; year: string; course: string; level: string; counts: Counts;
};
export function flatten(t: Tree, view: Filters["view"]): FlatRow[] {
  const out: FlatRow[] = [];
  for (const s of t.statuses) {
    for (const y of s.years) {
      for (const c of y.courses) {
        if (view === "summary") {
          out.push({ kind: "detail", status: s.status, year: y.year, course: c.course, level: "", counts: c.counts });
        } else {
          for (const l of c.levels) out.push({ kind: "detail", status: s.status, year: y.year, course: c.course, level: l.level, counts: l.counts });
          out.push({ kind: "course-total", status: s.status, year: y.year, course: c.course, level: "", counts: c.counts });
        }
      }
      out.push({ kind: "year-total", status: s.status, year: y.year, course: "", level: "", counts: y.counts });
    }
    out.push({ kind: "grand-total", status: s.status, year: "", course: "", level: "", counts: s.counts });
  }
  return out;
}
