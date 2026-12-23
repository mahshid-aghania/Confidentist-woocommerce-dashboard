// Master Course Schedule: turns the website's schedule feed into calendar sessions.
//
// Source of truth: the schedule tables on www.confidentist.ca. The website build
// (Confidentist-products/scripts/build-course-schedule.mjs) publishes every row of
// every public/*schedule*/ page, unchanged, at /_data/course-schedule.json. This file
// only *interprets* those rows (dates, times, course family, delivery); it never
// invents sessions, and anything it cannot read is surfaced as an alert instead of
// being guessed.
//
// Pure functions only: used on the server (page loader, change tracking) and in the
// browser (calendar).

export const TZ = "America/Toronto";

// ── Feed (as published by the website) ───────────────────────────────────────
export type FeedRow = {
  track: string; phase: string; session: string; format: string; date: string;
  time: string; day: string; topic: string; instructor: string; instructorHref: string; live?: boolean;
};
export type FeedPage = { slug: string; url: string; title: string; rows: FeedRow[] };
export type Feed = { version: number; generatedAt: string; commit: string | null; timezone: string; pages: FeedPage[] };

// ── Calendar model ───────────────────────────────────────────────────────────
export type Kind = "live" | "recorded" | "quiz" | "mock" | "exam";
export type Session = {
  id: string;            // stable across rebuilds: page + track + session label (or topic)
  family: string;        // AFK, ACJ, ADAT, OSCE, NDECC, Workshops, … (from the page slug)
  colorKey: string;      // family, or "Mock Exams" for mock exams
  course: string;        // "AFK Comprehensive", "AFK Extended", "ACJ", "Virtual OSCE"
  cohort: string;        // "May 2027"
  phase: string;         // "Phase 2: Live Learning Phase"
  label: string;         // "Lecture 12", "E3", "Quiz 3" ("" when the table shows —)
  title: string;         // topic
  date: string;          // YYYY-MM-DD (Toronto)
  dayText: string;       // Day column as written
  startMin: number | null; // minutes after local midnight; null = no set time
  endMin: number | null;
  startUtc: string | null; // ISO instants (DST-correct)
  endUtc: string | null;
  allDay: boolean;       // on-demand release / exam day without a time
  kind: Kind;
  delivery: string;      // "Online — live", "On demand (ConfiPortal)", "In person", …
  online: boolean | null;
  instructor: string;    // "" when not assigned
  instructorUrl: string; // public profile on the website
  automated: boolean;    // instructor column says "Website" (auto-released quiz)
  formatText: string;
  timeText: string;
  sourceUrl: string;     // the schedule page (the place to edit)
  sourceSlug: string;
  pageTitle: string;
  issues: string[];      // data problems found in this row (see alerts)
};

export const FAMILY_COLORS: Record<string, string> = {
  AFK: "#2563EB",
  ACJ: "#9333EA",
  ADAT: "#059669",
  "Mock Exams": "#EA580C",
  OSCE: "#0891B2",
  NDECC: "#DB2777",
  Workshops: "#4F46E5",
  Other: "#64748B",
};
// New families get one of these, picked from the family name, so the colour never
// changes between refreshes or dashboards.
const EXTRA_COLORS = ["#0D9488", "#B45309", "#7C3AED", "#BE123C", "#0369A1", "#4D7C0F", "#A21CAF", "#C2410C"];
export function familyColor(key: string): string {
  if (FAMILY_COLORS[key]) return FAMILY_COLORS[key];
  let h = 0;
  for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return EXTRA_COLORS[h % EXTRA_COLORS.length];
}

// ── Toronto date/time helpers ────────────────────────────────────────────────
const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
const pad = (n: number) => String(n).padStart(2, "0");
export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** "Nov 27, 2026" / "November 27, 2026" → "2026-11-27" (null if unreadable). */
export function parseDate(s: string): string | null {
  const m = s.trim().match(/^([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})$/);
  if (!m) return null;
  const mo = MONTHS[m[1].toLowerCase().slice(0, 4)] ?? MONTHS[m[1].toLowerCase().slice(0, 3)];
  const d = +m[2];
  if (!mo || d < 1 || d > 31) return null;
  return `${m[3]}-${pad(mo)}-${pad(d)}`;
}

/** Date-only arithmetic (no time zone involved). */
export function addDays(key: string, n: number): string {
  const [y, m, d] = key.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}
export function weekday(key: string): number {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}
/** Monday of the week containing `key`. */
export function weekStart(key: string): string {
  return addDays(key, -((weekday(key) + 6) % 7));
}
export function monthStart(key: string): string {
  return key.slice(0, 8) + "01";
}

const partsFmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
/** Toronto wall-clock date + minutes for an instant. */
export function torontoNow(at: Date = new Date()): { date: string; minutes: number } {
  const p = Object.fromEntries(partsFmt.formatToParts(at).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: (+p.hour % 24) * 60 + +p.minute };
}
function offsetMs(at: number): number {
  const p = Object.fromEntries(partsFmt.formatToParts(new Date(at)).map((x) => [x.type, x.value]));
  const wall = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute);
  return wall - Math.floor(at / 60000) * 60000;
}
/** The instant of a Toronto wall-clock time (handles daylight saving). */
export function torontoToUtc(dateKey: string, minutes: number): Date {
  const [y, m, d] = dateKey.split("-").map(Number);
  const guess = Date.UTC(y, m - 1, d, 0, minutes);
  let t = guess - offsetMs(guess);
  t = guess - offsetMs(t);
  return new Date(t);
}

export function fmtMin(min: number): string {
  const m = ((min % 1440) + 1440) % 1440;
  const h = Math.floor(m / 60), mm = m % 60;
  const ap = h < 12 ? "AM" : "PM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return mm ? `${h12}:${pad(mm)} ${ap}` : `${h12} ${ap}`;
}
export function fmtRange(s: Session): string {
  if (s.startMin == null) return s.allDay ? (s.kind === "recorded" ? "On demand" : "All day") : "Time not set";
  if (s.endMin == null || s.endMin === s.startMin) return fmtMin(s.startMin);
  return `${fmtMin(s.startMin)} – ${fmtMin(s.endMin)}`;
}
export function fmtDuration(s: Session): string {
  if (s.startMin == null || s.endMin == null || s.endMin <= s.startMin) return "Not available";
  const d = s.endMin - s.startMin, h = Math.floor(d / 60), m = d % 60;
  return [h ? `${h} h` : "", m ? `${m} min` : ""].filter(Boolean).join(" ");
}
export function fmtDateLong(key: string): string {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-CA", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
}
export function fmtDateShort(key: string, opts: Intl.DateTimeFormatOptions = { weekday: "short", month: "short", day: "numeric" }): string {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-CA", { ...opts, timeZone: "UTC" });
}

// ── Time text ("10am–12pm", "Activate 9:00 am/11am-2pm", "ConfiPortal", "TBA") ──
type ParsedTime = { start: number | null; end: number | null; allDay: boolean; issues: string[]; activation: number | null };
const TOKEN = /(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?/gi;
function toMin(h: string, m: string | undefined, ap: string | undefined, fallbackAp?: string): number | null {
  let hh = +h;
  const mm = m ? +m : 0;
  if (hh > 24 || mm > 59) return null;
  const a = (ap || fallbackAp || "").toLowerCase().replace(/\./g, "");
  if (a === "pm" && hh < 12) hh += 12;
  if (a === "am" && hh === 12) hh = 0;
  return hh * 60 + mm;
}
export function parseTime(raw: string): ParsedTime {
  const s = raw.trim();
  const out: ParsedTime = { start: null, end: null, allDay: false, issues: [], activation: null };
  if (!s || /^(tba|tbd|to be (announced|confirmed))$/i.test(s)) { out.issues.push("time-tba"); return out; }
  if (/^(confi ?portal|on ?demand|online exam|platform)/i.test(s)) { out.allDay = true; return out; }

  // Every time written in the text, then the pairs joined by "-", "–" or "to".
  const toks = [...s.matchAll(TOKEN)].filter((m) => m[2] || m[3] || /[-–—]|to/.test(s.slice(m.index! + m[0].length, m.index! + m[0].length + 4)) || /[-–—]\s*$|to\s*$/.test(s.slice(0, m.index!)));
  const pairs: [RegExpMatchArray, RegExpMatchArray][] = [];
  for (let i = 0; i + 1 < toks.length; i++) {
    const between = s.slice(toks[i].index! + toks[i][0].length, toks[i + 1].index!);
    if (/^\s*(?:-|–|—|to)\s*$/i.test(between)) pairs.push([toks[i], toks[i + 1]]);
  }
  const lead = /^\s*(activate|quiz)\b/i.test(s) && toks[0] && !pairs.some(([x]) => x === toks[0]) ? toks[0] : null;
  if (lead) out.activation = toMin(lead[1], lead[2], lead[3], "am");

  if (pairs.length) {
    // The class / discussion time: the last range written.
    const [x, y] = pairs[pairs.length - 1];
    let a = toMin(x[1], x[2], x[3], y[3]);
    const b = toMin(y[1], y[2], y[3], x[3]);
    // "11-1pm" style: the first time has no am/pm and would be after the end → it was am.
    if (a != null && b != null && !x[3] && a > b && a - 720 >= 0) a -= 720;
    out.start = a; out.end = b;
    const extra = toks.filter((t) => t !== x && t !== y && t !== lead);
    if (pairs.length > 1 || extra.length) out.issues.push("time-ambiguous");
  } else if (out.activation != null) {
    out.start = out.activation; out.end = out.activation;
  } else if (toks.length === 1 && (toks[0][2] || toks[0][3])) {
    out.start = toMin(toks[0][1], toks[0][2], toks[0][3]); out.end = out.start;
  } else {
    out.issues.push("time-unreadable"); return out;
  }
  if (out.start != null && out.end != null) {
    if (out.end < out.start) { out.end += 1440; out.issues.push("time-crosses-midnight"); }
    if (out.start < 7 * 60) out.issues.push("time-early");
    if (out.end - out.start > 8 * 60) out.issues.push("time-long");
  }
  return out;
}

/** Rows the calendar can't place because their date isn't a date (e.g. "TBA"). */
export function undatedRows(feed: Feed): { page: FeedPage; row: FeedRow }[] {
  return feed.pages.flatMap((page) => page.rows.filter((r) => !parseDate(r.date)).map((row) => ({ page, row })));
}

// ── Row → session ────────────────────────────────────────────────────────────
function familyOf(slug: string): string {
  const s = slug.toLowerCase();
  if (/^afk/.test(s)) return "AFK";
  if (/^acj/.test(s)) return "ACJ";
  if (/^adat/.test(s)) return "ADAT";
  if (/osce/.test(s)) return "OSCE";
  if (/ndecc|situational|sjt/.test(s)) return "NDECC";
  if (/workshop/.test(s)) return "Workshops";
  const word = s.split(/[-/]/)[0];
  return word && !/schedule/.test(word) ? word.toUpperCase() : "Other";
}
function courseOf(family: string, track: string, label: string, page: FeedPage): string {
  if (family === "AFK") return /extended/i.test(track) || /^E\d/i.test(label) ? "AFK Extended" : "AFK Comprehensive";
  if (family === "OSCE") return "Virtual OSCE";
  const t = track && !/\d{4}/.test(track) ? ` ${track}` : "";
  return `${family}${t}`;
}
function cohortOf(page: FeedPage): string {
  const m = page.title.match(/([A-Z][a-z]+\.?\s+\d{4})\s*$/) || page.slug.match(/([a-z]{3,9})-(\d{4})$/);
  if (!m) return "";
  if (m.length === 3) {
    const full = Object.keys(MONTHS).find((k) => k.length === 3 && m[1].toLowerCase().startsWith(k));
    const name = full ? new Date(Date.UTC(2000, MONTHS[full] - 1, 1)).toLocaleString("en-CA", { month: "long", timeZone: "UTC" }) : m[1];
    return `${name} ${m[2]}`;
  }
  return m[1];
}
function deliveryOf(format: string, allDay: boolean): { delivery: string; online: boolean | null } {
  const f = format.toLowerCase();
  if (/in-?\s?person/.test(f) && /online|recorded/.test(f)) return { delivery: "In person or online", online: null };
  if (/in-?\s?person/.test(f)) return { delivery: "In person", online: false };
  if (/platform/.test(f)) return { delivery: "Online platform (ConfiPortal)", online: true };
  if (/recorded/.test(f) || (allDay && !/exam/.test(f))) return { delivery: "On demand (ConfiPortal)", online: true };
  if (/exam/.test(f)) return { delivery: "Online exam", online: true };
  if (/live|online/.test(f)) return { delivery: "Online — live", online: true };
  return { delivery: format || "Not available", online: null };
}
const DASH = /^[-—–\s]*$/;

export function buildSessions(feed: Feed, siteOrigin = "https://www.confidentist.ca"): Session[] {
  const out: Session[] = [];
  for (const page of feed.pages) {
    const family = familyOf(page.slug);
    const cohort = cohortOf(page);
    const seen = new Map<string, number>();
    for (const r of page.rows) {
      const label = DASH.test(r.session) ? "" : r.session.trim();
      const course = courseOf(family, r.track, label, page);
      const issues: string[] = [];
      const date = parseDate(r.date);
      if (!date) continue; // a row without a readable date is not a session (reported by the feed check)
      const t = parseTime(r.time);
      issues.push(...t.issues);
      if (r.day && WEEKDAYS[weekday(date)].toLowerCase() !== r.day.trim().toLowerCase()) issues.push("day-mismatch");

      const topic = r.topic.trim();
      const fmt = r.format.trim();
      const isQuiz = /\bquiz/i.test(topic) && !/discussion|review/i.test(topic);
      const isMock = /\bmock/i.test(topic) && !/discussion|review|orientation/i.test(topic);
      const recorded = /recorded|platform/i.test(fmt) && !/live|in-?\s?person/i.test(fmt);
      const kind: Kind = isMock ? "mock" : isQuiz ? "quiz" : /exam/i.test(fmt) ? "exam" : recorded ? "recorded" : "live";
      const allDay = t.allDay || (t.start == null && !t.issues.includes("time-tba") && !t.issues.includes("time-unreadable"));
      const { delivery, online } = deliveryOf(fmt, allDay);

      const instr = r.instructor.trim();
      const automated = /^website$/i.test(instr);
      const instructor = automated || DASH.test(instr) || /^(tba|tbd)$/i.test(instr) ? "" : instr;
      const needsTeacher = kind === "live" && !automated;
      if (needsTeacher && !instructor) issues.push("no-instructor");

      const baseKey = `${page.slug}|${course}|${label || topic.toLowerCase()}`;
      const n = (seen.get(baseKey) || 0) + 1;
      seen.set(baseKey, n);

      const startUtc = t.start != null ? torontoToUtc(date, t.start).toISOString() : null;
      const endUtc = t.end != null ? torontoToUtc(date, t.end).toISOString() : null;
      out.push({
        id: n > 1 ? `${baseKey}#${n}` : baseKey,
        family,
        colorKey: kind === "mock" ? "Mock Exams" : family,
        course, cohort,
        phase: r.phase.replace(/^Extended Track \(Pre-Course\)$/, "Extended Pre-Course"),
        label, title: topic || label || "Session",
        date, dayText: r.day,
        startMin: t.start, endMin: t.end, startUtc, endUtc,
        allDay, kind, delivery, online,
        instructor,
        instructorUrl: r.instructorHref ? new URL(r.instructorHref, siteOrigin).toString() : "",
        automated,
        formatText: fmt, timeText: r.time,
        sourceUrl: new URL(page.url, siteOrigin).toString(),
        sourceSlug: page.slug,
        pageTitle: page.title,
        issues,
      });
    }
  }
  out.sort((a, b) => a.date.localeCompare(b.date) || (a.startMin ?? -1) - (b.startMin ?? -1) || a.course.localeCompare(b.course));
  return out;
}

// ── Status (time-derived; the schedule pages record no explicit status) ─────
export type Status = "upcoming" | "in-progress" | "ended" | "released" | "scheduled";
export function statusOf(s: Session, nowMs: number, today: string): Status {
  if (s.startUtc && s.endUtc) {
    const a = Date.parse(s.startUtc), b = Date.parse(s.endUtc);
    if (nowMs < a) return "upcoming";
    if (nowMs <= Math.max(b, a)) return "in-progress";
    return "ended";
  }
  if (s.date > today) return "scheduled";
  return s.kind === "recorded" ? "released" : s.date === today ? "in-progress" : "ended";
}
export const STATUS_LABEL: Record<Status, string> = {
  upcoming: "Upcoming",
  "in-progress": "In progress",
  ended: "Time passed",
  released: "Released",
  scheduled: "Scheduled",
};

// ── Alerts ───────────────────────────────────────────────────────────────────
export type Alert = {
  id: string;
  type: "instructor-overlap" | "no-instructor" | "time-tba" | "time-unreadable" | "time-ambiguous" | "day-mismatch" | "time-odd" | "changed" | "removed";
  severity: "high" | "medium" | "low";
  title: string;
  detail: string;
  date: string;
  sessionIds: string[];
};

const ISSUE_TEXT: Record<string, [Alert["type"], Alert["severity"], string]> = {
  "no-instructor": ["no-instructor", "medium", "No instructor assigned"],
  "time-tba": ["time-tba", "medium", "Time not set (TBA)"],
  "time-unreadable": ["time-unreadable", "medium", "Time can't be read"],
  "time-ambiguous": ["time-ambiguous", "low", "Time is ambiguous"],
  "day-mismatch": ["day-mismatch", "high", "Day doesn't match date"],
  "time-early": ["time-odd", "high", "Unusual start time"],
  "time-long": ["time-odd", "low", "Unusually long session"],
  "time-crosses-midnight": ["time-odd", "medium", "Ends after midnight"],
};

const norm = (s: string) => s.toLowerCase().replace(/^dr\.?\s*/, "").replace(/\s+/g, " ").trim();

/** Operational alerts for sessions from `fromDate` on. Several courses at once is never a conflict by itself. */
export function computeAlerts(sessions: Session[], fromDate: string): Alert[] {
  const alerts: Alert[] = [];
  const upcoming = sessions.filter((s) => s.date >= fromDate);

  for (const s of upcoming) {
    for (const code of s.issues) {
      if (code === "time-long" && s.issues.includes("time-early")) continue; // one typo, one alert
      const spec = ISSUE_TEXT[code];
      if (!spec) continue;
      const [type, severity, title] = spec;
      let detail = "";
      if (code === "no-instructor") detail = "Live session with no instructor in the schedule.";
      else if (code === "time-tba") detail = "The schedule says TBA. Students can't plan around it yet.";
      else if (code === "time-unreadable") detail = `The time "${s.timeText}" isn't a time the calendar understands.`;
      else if (code === "time-ambiguous") detail = `"${s.timeText}" has more than one time. The calendar shows ${fmtRange(s)}.`;
      else if (code === "day-mismatch") detail = `The table says ${s.dayText}, but ${fmtDateShort(s.date, { month: "short", day: "numeric", year: "numeric" })} is a ${WEEKDAYS[weekday(s.date)]}.`;
      else if (code === "time-early") detail = `"${s.timeText}" starts at ${fmtMin(s.startMin ?? 0)}. This is likely a typo (am/pm).`;
      else if (code === "time-long") detail = `"${s.timeText}" runs ${fmtDuration(s)}.`;
      else if (code === "time-crosses-midnight") detail = `"${s.timeText}" ends the next day.`;
      alerts.push({ id: `${code}|${s.id}`, type, severity, title, detail, date: s.date, sessionIds: [s.id] });
    }
  }

  // Same instructor, two different live sessions at overlapping times.
  const timed = upcoming.filter((s) => s.instructor && s.startUtc && s.endUtc && (s.kind === "live" || s.kind === "mock"));
  const byInstr = new Map<string, Session[]>();
  for (const s of timed) {
    const k = norm(s.instructor);
    byInstr.set(k, [...(byInstr.get(k) || []), s]);
  }
  for (const list of byInstr.values()) {
    list.sort((a, b) => a.startUtc!.localeCompare(b.startUtc!));
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i], b = list[j];
        if (b.startUtc! >= a.endUtc!) break;
        // The same class listed for two cohorts at the same time is a shared session, not a clash.
        if (a.startUtc === b.startUtc && a.endUtc === b.endUtc && norm(a.title) === norm(b.title)) continue;
        if (a.startMin === a.endMin || b.startMin === b.endMin) continue;
        alerts.push({
          id: `overlap|${a.id}|${b.id}`,
          type: "instructor-overlap",
          severity: "high",
          title: `${a.instructor} is double-booked`,
          detail: `${a.course} (${a.cohort}) ${fmtRange(a)} overlaps ${b.course} (${b.cohort}) ${fmtRange(b)}.`,
          date: a.date,
          sessionIds: [a.id, b.id],
        });
      }
    }
  }
  const sev = { high: 0, medium: 1, low: 2 };
  return alerts.sort((a, b) => a.date.localeCompare(b.date) || sev[a.severity] - sev[b.severity]);
}

// ── Change tracking (snapshot of what matters, per session id) ───────────────
export type Snap = Record<string, [string, string, string, string, string]>; // date, time, instructor, title, format
export function snapshotOf(sessions: Session[]): Snap {
  const o: Snap = {};
  for (const s of sessions) o[s.id] = [s.date, s.timeText, s.instructor, s.title, s.formatText];
  return o;
}
export type Change = {
  id: string; course: string; cohort: string; label: string;
  kind: "moved" | "time" | "instructor" | "topic" | "added" | "removed";
  before: { date?: string; time?: string; instructor?: string; title?: string } | null;
  after: { date?: string; time?: string; instructor?: string; title?: string } | null;
  sessionDate: string;
  detectedAt: string;
  kindMock?: boolean;
};
export function diffSnapshots(prev: Snap, next: Snap, meta: Map<string, Session>, prevMeta: Record<string, { course: string; cohort: string; label: string }> = {}, detectedAt = new Date().toISOString()): Change[] {
  const out: Change[] = [];
  const info = (id: string) => {
    const s = meta.get(id);
    if (s) return { course: s.course, cohort: s.cohort, label: s.label || s.title };
    const p = prevMeta[id];
    if (p) return p;
    const parts = id.split("|");
    return { course: parts[1] || "", cohort: "", label: (parts[2] || "").replace(/#\d+$/, "") };
  };
  for (const [id, n] of Object.entries(next)) {
    const p = prev[id];
    const base = { id, ...info(id), detectedAt, sessionDate: n[0], kindMock: meta.get(id)?.kind === "mock" || undefined };
    if (!p) { out.push({ ...base, kind: "added", before: null, after: { date: n[0], time: n[1], instructor: n[2], title: n[3] } }); continue; }
    if (p[0] !== n[0]) out.push({ ...base, kind: "moved", before: { date: p[0], time: p[1] }, after: { date: n[0], time: n[1] } });
    else if (p[1] !== n[1]) out.push({ ...base, kind: "time", before: { time: p[1] }, after: { time: n[1] } });
    if (p[2] !== n[2]) out.push({ ...base, kind: "instructor", before: { instructor: p[2] || "Not assigned" }, after: { instructor: n[2] || "Not assigned" } });
    if (p[3] !== n[3]) out.push({ ...base, kind: "topic", before: { title: p[3] }, after: { title: n[3] } });
  }
  for (const [id, p] of Object.entries(prev)) {
    if (!next[id]) out.push({ id, ...info(id), detectedAt, sessionDate: p[0], kind: "removed", before: { date: p[0], time: p[1], instructor: p[2], title: p[3] }, after: null });
  }
  return out;
}

export function hashString(s: string): string {
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619) >>> 0;
    h2 = Math.imul(h2 ^ c, 2246822519) >>> 0;
  }
  return h1.toString(16).padStart(8, "0") + h2.toString(16).padStart(8, "0");
}
