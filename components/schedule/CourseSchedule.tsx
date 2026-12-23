"use client";

// Master Course Schedule — one calendar component shared by every dashboard screen that
// shows it (full page /schedule and the compact block at the top of WC Orders), so the
// colours, filters and session details are identical everywhere.
//
// Data comes from lib/schedule/source.ts (website schedule pages → feed → here). This
// component only displays it; it never adds or edits sessions.

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle, CalendarDays, ChevronDown, ChevronLeft, ChevronRight, Clock, ExternalLink, Filter, History,
  ListChecks, Maximize2, Minimize2, MonitorPlay, PlayCircle, RefreshCw, Search, Target, Video, X, MapPin,
} from "lucide-react";
import {
  addDays, familyColor, fmtDateLong, fmtDateShort, fmtDuration, fmtMin, fmtRange, monthStart, STATUS_LABEL,
  statusOf, torontoNow, weekStart, weekday, type Alert, type Change, type Session, type Status,
} from "@/lib/schedule/model";
import type { ScheduleData } from "@/lib/schedule/source";
import s from "./CourseSchedule.module.css";

type View = "week" | "month" | "day" | "agenda";
type Filters = {
  keys: string[];          // colour keys (course families + "Mock Exams"); empty = all
  course: string; cohort: string; instructor: string;
  delivery: "" | "live" | "demand" | "inperson";
  kind: "" | "mock" | "quiz" | "live" | "recorded";
  status: "" | Status;
  q: string;
  attention: boolean;
};
const NO_FILTERS: Filters = { keys: [], course: "", cohort: "", instructor: "", delivery: "", kind: "", status: "", q: "", attention: false };
const VIEW_KEY = "cd.schedule.view";
const COLLAPSE_KEY = "cd.schedule.compact.collapsed";

const KIND_ICON = { mock: Target, quiz: ListChecks, recorded: PlayCircle, live: Video, exam: Target } as const;
const KIND_LABEL = { mock: "Mock exam", quiz: "Quiz", recorded: "Pre-recorded", live: "Live class", exam: "Exam" } as const;

const labelText = (l: string) => (/^\d+$/.test(l) ? `Session ${l}` : l);
const shortCourse = (x: Session) => x.course.replace("Comprehensive", "Comp.").replace("Extended", "Ext.");
const tint = (hex: string, a: number) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
};

function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);
  return now;
}
function useNarrow() {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 760px)");
    const on = () => setNarrow(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return narrow;
}
function ago(iso: string, now: number): string {
  const m = Math.round((now - Date.parse(iso)) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 36) return `${h} h ago`;
  return new Date(iso).toLocaleDateString("en-CA", { month: "short", day: "numeric", timeZone: "America/Toronto" });
}

// ─────────────────────────────────────────────────────────────────────────────
export default function CourseSchedule({ data, variant = "full" }: { data: ScheduleData; variant?: "full" | "compact" }) {
  const router = useRouter();
  const compact = variant === "compact";
  const now = useNow();
  const narrow = useNarrow();
  const { date: today, minutes: nowMin } = useMemo(() => torontoNow(new Date(now)), [now]);

  const [view, setView] = useState<View>("week");
  const [anchor, setAnchor] = useState(today);
  const [f, setF] = useState<Filters>(NO_FILTERS);
  const [openId, setOpenId] = useState<string | null>(null);
  const [full, setFull] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  // Remember each person's preferred view (full calendar only) and the compact block's state.
  useEffect(() => {
    try {
      if (!compact) {
        const v = localStorage.getItem(VIEW_KEY) as View | null;
        if (v && ["week", "month", "day", "agenda"].includes(v)) setView(v);
        // Deep links: /schedule?date=2027-03-01&view=month
        const sp = new URLSearchParams(window.location.search);
        const qv = sp.get("view") as View | null;
        if (qv && ["week", "month", "day", "agenda"].includes(qv)) setView(qv);
        const qd = sp.get("date");
        if (qd && /^\d{4}-\d{2}-\d{2}$/.test(qd)) setAnchor(qd);
      } else setCollapsed(localStorage.getItem(COLLAPSE_KEY) === "1");
    } catch {}
  }, [compact]);
  const pickView = (v: View) => {
    setView(v);
    if (!compact) try { localStorage.setItem(VIEW_KEY, v); } catch {}
  };
  const toggleCollapsed = () => {
    setCollapsed((c) => {
      try { localStorage.setItem(COLLAPSE_KEY, c ? "0" : "1"); } catch {}
      return !c;
    });
  };

  useEffect(() => {
    if (!full && !openId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (openId) setOpenId(null);
      else setFull(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [full, openId]);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try { await fetch("/api/schedule/refresh", { method: "POST" }); } catch {}
    router.refresh();
    setTimeout(() => setRefreshing(false), 1200);
  }, [router]);

  if (!data.ok) {
    return (
      <section className={`${s.root} ${compact ? s.compact : ""}`} aria-label="Course Schedule">
        <Head compact={compact} />
        <div className={s.error} role="alert">
          <AlertTriangle size={18} aria-hidden="true" />
          <div>
            <strong>The course schedule couldn’t be loaded.</strong>
            <p>{data.error} This is a loading problem. It doesn’t mean there are no sessions.</p>
          </div>
          <button className={s.btn} onClick={refresh} disabled={refreshing}>
            <RefreshCw size={14} className={refreshing ? s.spin : ""} aria-hidden="true" /> Retry
          </button>
        </div>
      </section>
    );
  }

  return (
    <Calendar
      data={data} compact={compact} narrow={narrow} now={now} today={today} nowMin={nowMin}
      view={view} pickView={pickView} anchor={anchor} setAnchor={setAnchor} f={f} setF={setF}
      openId={openId} setOpenId={setOpenId} full={full} setFull={setFull}
      showFilters={showFilters} setShowFilters={setShowFilters}
      collapsed={collapsed} toggleCollapsed={toggleCollapsed} refresh={refresh} refreshing={refreshing}
    />
  );
}

function Head({ compact, children }: { compact: boolean; children?: React.ReactNode }) {
  return (
    <div className={s.head}>
      <div className={s.headTitle}>
        <span className={s.headIcon} aria-hidden="true"><CalendarDays size={18} strokeWidth={1.75} /></span>
        <div>
          <h2 className={s.h2}>Course Schedule</h2>
          <p className={s.sub}>Every session from every course schedule on confidentist.ca · Toronto time</p>
        </div>
      </div>
      <div className={s.headActions}>
        {children}
        {compact && <Link href="/schedule" className={s.btnGhost}>Open full calendar <ChevronRight size={14} aria-hidden="true" /></Link>}
      </div>
    </div>
  );
}

type CalProps = {
  data: Extract<ScheduleData, { ok: true }>; compact: boolean; narrow: boolean; now: number; today: string; nowMin: number;
  view: View; pickView: (v: View) => void; anchor: string; setAnchor: (d: string) => void;
  f: Filters; setF: React.Dispatch<React.SetStateAction<Filters>>;
  openId: string | null; setOpenId: (id: string | null) => void; full: boolean; setFull: (b: boolean) => void;
  showFilters: boolean; setShowFilters: (b: boolean) => void; collapsed: boolean; toggleCollapsed: () => void;
  refresh: () => void; refreshing: boolean;
};

function Calendar(p: CalProps) {
  const { data, compact, narrow, now, today, nowMin, f, setF } = p;
  const view: View = compact ? "week" : p.view;
  const all = data.sessions;
  const byId = useMemo(() => new Map(all.map((x) => [x.id, x])), [all]);

  const attention = useMemo(() => {
    const m = new Map<string, Alert[]>();
    for (const a of data.alerts) for (const id of a.sessionIds) m.set(id, [...(m.get(id) || []), a]);
    return m;
  }, [data.alerts]);

  // Filter options come from the data itself, so new courses, cohorts and instructors appear automatically.
  const opts = useMemo(() => {
    const uniq = (xs: string[]) => [...new Set(xs.filter(Boolean))].sort((a, b) => a.localeCompare(b));
    const keys = uniq(all.map((x) => x.colorKey));
    const order = ["AFK", "ACJ", "ADAT", "Mock Exams", "OSCE", "NDECC", "Workshops"];
    keys.sort((a, b) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99) || a.localeCompare(b));
    return { keys, courses: uniq(all.map((x) => x.course)), cohorts: uniq(all.map((x) => x.cohort)), instructors: uniq(all.map((x) => x.instructor)) };
  }, [all]);

  const q = f.q.trim().toLowerCase();
  const filtered = useMemo(() => all.filter((x) => {
    if (f.keys.length && !f.keys.includes(x.colorKey)) return false;
    if (f.course && x.course !== f.course) return false;
    if (f.cohort && x.cohort !== f.cohort) return false;
    if (f.instructor && x.instructor !== f.instructor) return false;
    if (f.delivery === "live" && !(x.online && x.kind !== "recorded" && x.delivery !== "On demand (ConfiPortal)")) return false;
    if (f.delivery === "demand" && !/ConfiPortal/.test(x.delivery)) return false;
    if (f.delivery === "inperson" && x.online !== false && x.online !== null) return false;
    if (f.kind && x.kind !== f.kind) return false;
    if (f.status && statusOf(x, now, today) !== f.status) return false;
    if (f.attention && !attention.has(x.id)) return false;
    if (q && !`${x.course} ${x.cohort} ${x.title} ${x.label} ${x.instructor} ${x.phase}`.toLowerCase().includes(q)) return false;
    return true;
  }), [all, f, q, now, today, attention]);

  const activeFilters = f.keys.length + (f.course ? 1 : 0) + (f.cohort ? 1 : 0) + (f.instructor ? 1 : 0) + (f.delivery ? 1 : 0) + (f.kind ? 1 : 0) + (f.status ? 1 : 0) + (f.q ? 1 : 0) + (f.attention ? 1 : 0);

  // Range for the current view.
  const range = useMemo(() => {
    if (view === "day") return { from: p.anchor, to: p.anchor };
    if (view === "month") { const ms = monthStart(p.anchor); const from = weekStart(ms); return { from, to: addDays(from, 41) }; }
    if (view === "agenda") return { from: p.anchor, to: addDays(p.anchor, 59) };
    const from = weekStart(p.anchor);
    return { from, to: addDays(from, 6) };
  }, [view, p.anchor]);
  const inRange = useMemo(() => filtered.filter((x) => x.date >= range.from && x.date <= range.to), [filtered, range]);

  // Summary for the real current week (not the week being browsed), from the full data.
  const summary = useMemo(() => {
    const ws = weekStart(today), we = addDays(ws, 6);
    const todays = all.filter((x) => x.date === today);
    const week = all.filter((x) => x.date >= ws && x.date <= we);
    const programs = new Set(week.map((x) => `${x.course} · ${x.cohort}`));
    const mocks = all.filter((x) => x.kind === "mock" && x.date >= today && x.date <= addDays(today, 30));
    const attn = data.alerts.filter((a) => a.date >= today);
    return { todays, week, programs, mocks, attn };
  }, [all, today, data.alerts]);

  const step = (dir: 1 | -1) => {
    if (view === "day") p.setAnchor(addDays(p.anchor, dir));
    else if (view === "month") { const [y, m] = p.anchor.split("-").map(Number); const d = new Date(Date.UTC(y, m - 1 + dir, 1)); p.setAnchor(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-01`); }
    else if (view === "agenda") p.setAnchor(addDays(p.anchor, dir * 30));
    else p.setAnchor(addDays(p.anchor, dir * 7));
  };
  const goToday = () => p.setAnchor(today);

  const rangeLabel = (() => {
    if (view === "day") return fmtDateLong(p.anchor);
    if (view === "month") return fmtDateShort(p.anchor, { month: "long", year: "numeric" });
    const sameYear = range.from.slice(0, 4) === range.to.slice(0, 4);
    return `${fmtDateShort(range.from, { month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }) })} – ${fmtDateShort(range.to, { month: "short", day: "numeric", year: "numeric" })}`;
  })();
  const isCurrent = view === "month" ? monthStart(today) === monthStart(p.anchor) : view === "day" ? p.anchor === today : weekStart(today) === weekStart(p.anchor);

  const open = (id: string) => p.setOpenId(id);
  const session = p.openId ? byId.get(p.openId) || null : null;

  const cardClick = (k: "today" | "week" | "programs" | "mocks" | "attention") => {
    if (k === "today") { setF(NO_FILTERS); p.setAnchor(today); if (!compact) p.pickView("day"); }
    if (k === "week" || k === "programs") { setF(NO_FILTERS); p.setAnchor(today); p.pickView("week"); }
    if (k === "mocks") { setF({ ...NO_FILTERS, kind: "mock" }); p.setAnchor(today); if (!compact) p.pickView("agenda"); }
    if (k === "attention") { setF({ ...NO_FILTERS, attention: true }); p.setAnchor(today); if (!compact) p.pickView("agenda"); }
  };

  const rootCls = [s.root, compact ? s.compact : "", p.full ? s.fullscreen : ""].join(" ");

  return (
    <section className={rootCls} aria-label="Course Schedule">
      <Head compact={compact}>
        <span className={s.sync} title={`Website schedule published ${new Date(data.generatedAt).toLocaleString("en-CA", { timeZone: "America/Toronto" })}. The dashboard re-reads it every 5 minutes.`}>
          <span className={s.syncDot} aria-hidden="true" /> Synced from website · {ago(data.generatedAt, now)}
        </span>
        <button className={s.iconBtn} onClick={p.refresh} title="Refresh now" aria-label="Refresh schedule">
          <RefreshCw size={15} className={p.refreshing ? s.spin : ""} aria-hidden="true" />
        </button>
        {!compact && (
          <button className={s.iconBtn} onClick={() => p.setFull(!p.full)} title={p.full ? "Exit full screen (Esc)" : "Full screen"} aria-label={p.full ? "Exit full screen" : "Full screen"}>
            {p.full ? <Minimize2 size={15} aria-hidden="true" /> : <Maximize2 size={15} aria-hidden="true" />}
          </button>
        )}
        {compact && (
          <button className={s.iconBtn} onClick={p.toggleCollapsed} aria-expanded={!p.collapsed} title={p.collapsed ? "Show schedule" : "Hide schedule"} aria-label={p.collapsed ? "Show schedule" : "Hide schedule"}>
            <ChevronDown size={16} style={{ transform: p.collapsed ? "rotate(-90deg)" : undefined, transition: "transform var(--cd-fast) var(--cd-ease)" }} aria-hidden="true" />
          </button>
        )}
      </Head>

      {/* Weekly operational summary */}
      <div className={s.cards}>
        <SummaryCard label="Today" value={summary.todays.length} hint={summary.todays.length === 1 ? "session" : "sessions"} onClick={() => cardClick("today")} />
        <SummaryCard label="This week" value={summary.week.length} hint={`${summary.week.filter((x) => x.kind !== "recorded").length} live, quiz or mock`} onClick={() => cardClick("week")} />
        <SummaryCard label="Active programs" value={summary.programs.size} hint="running this week" onClick={() => cardClick("programs")} title={[...summary.programs].join("\n") || "None this week"} />
        <SummaryCard label="Mock exams" value={summary.mocks.length} hint="in the next 30 days" accent={familyColor("Mock Exams")} onClick={() => cardClick("mocks")} />
        <SummaryCard label="Needs attention" value={summary.attn.length} hint={summary.attn.length ? "open the list" : "nothing flagged"} warn={summary.attn.length > 0} onClick={() => cardClick("attention")} />
      </div>

      {!(compact && p.collapsed) && (
        <>
          {/* Toolbar */}
          <div className={s.toolbar}>
            <div className={s.navGroup}>
              <button className={s.btn} onClick={goToday} disabled={isCurrent && p.anchor === today}>Today</button>
              <div className={s.arrows}>
                <button className={s.iconBtn} onClick={() => step(-1)} aria-label="Previous"><ChevronLeft size={16} aria-hidden="true" /></button>
                <button className={s.iconBtn} onClick={() => step(1)} aria-label="Next"><ChevronRight size={16} aria-hidden="true" /></button>
              </div>
              <h3 className={s.range} aria-live="polite">{rangeLabel}</h3>
              {!isCurrent && <button className={s.linkBtn} onClick={goToday}>Back to this {view === "month" ? "month" : view === "day" ? "day" : "week"}</button>}
            </div>
            <div className={s.navGroup}>
              {!compact && (
                <label className={s.datePick}>
                  <span className="sr-only">Go to date</span>
                  <input type="date" value={p.anchor} onChange={(e) => e.target.value && p.setAnchor(e.target.value)} />
                </label>
              )}
              {!compact && (
                <div className={s.seg} role="tablist" aria-label="Calendar view">
                  {(["week", "month", "day", "agenda"] as View[]).map((v) => (
                    <button key={v} role="tab" aria-selected={view === v} className={view === v ? s.segOn : ""} onClick={() => pickView(p, v)}>
                      {v[0].toUpperCase() + v.slice(1)}
                    </button>
                  ))}
                </div>
              )}
              {!compact && (
                <button className={`${s.btn} ${showFiltersCls(p.showFilters, activeFilters)}`} onClick={() => p.setShowFilters(!p.showFilters)} aria-expanded={p.showFilters}>
                  <Filter size={14} aria-hidden="true" /> Filters{activeFilters ? ` · ${activeFilters}` : ""}
                </button>
              )}
            </div>
          </div>

          {/* Legend = family filter */}
          <div className={s.legend} role="group" aria-label="Filter by course family">
            {opts.keys.map((k) => {
              const on = f.keys.includes(k);
              const n = inRangeCount(filteredExceptKeys(all, f, q, now, today, attention), k, range);
              return (
                <button
                  key={k}
                  className={`${s.chip} ${on ? s.chipOn : ""} ${f.keys.length && !on ? s.chipOff : ""}`}
                  style={{ ["--c" as any]: familyColor(k) }}
                  aria-pressed={on}
                  onClick={() => setF((x) => ({ ...x, keys: on ? x.keys.filter((y) => y !== k) : [...x.keys, k] }))}
                >
                  <span className={s.chipDot} aria-hidden="true" />{k}<span className={s.chipN}>{n}</span>
                </button>
              );
            })}
            {activeFilters > 0 && <button className={s.linkBtn} onClick={() => setF(NO_FILTERS)}>Reset filters</button>}
            {f.attention && <span className={s.flagPill}><AlertTriangle size={12} aria-hidden="true" /> Needs attention only</span>}
          </div>

          {/* Smart filters */}
          {!compact && p.showFilters && (
            <div className={s.filters}>
              <label className={s.search}>
                <Search size={14} aria-hidden="true" />
                <input placeholder="Search course, session or instructor" value={f.q} onChange={(e) => setF((x) => ({ ...x, q: e.target.value }))} />
                {f.q && <button onClick={() => setF((x) => ({ ...x, q: "" }))} aria-label="Clear search"><X size={13} /></button>}
              </label>
              <Select label="Course" value={f.course} onChange={(v) => setF((x) => ({ ...x, course: v }))} options={opts.courses} />
              <Select label="Cohort" value={f.cohort} onChange={(v) => setF((x) => ({ ...x, cohort: v }))} options={opts.cohorts} />
              <Select label="Instructor" value={f.instructor} onChange={(v) => setF((x) => ({ ...x, instructor: v }))} options={opts.instructors} />
              <Select label="Delivery" value={f.delivery} onChange={(v) => setF((x) => ({ ...x, delivery: v as Filters["delivery"] }))} options={[["live", "Online — live"], ["demand", "On demand / platform (ConfiPortal)"], ["inperson", "In person / hybrid"]]} />
              <Select label="Type" value={f.kind} onChange={(v) => setF((x) => ({ ...x, kind: v as Filters["kind"] }))} options={[["mock", "Mock exams"], ["quiz", "Quizzes"], ["live", "Live classes"], ["recorded", "Pre-recorded"]]} />
              <Select label="Status" value={f.status} onChange={(v) => setF((x) => ({ ...x, status: v as Filters["status"] }))} options={(Object.keys(STATUS_LABEL) as Status[]).map((k) => [k, STATUS_LABEL[k]])} />
              <label className={s.check}><input type="checkbox" checked={f.attention} onChange={(e) => setF((x) => ({ ...x, attention: e.target.checked }))} /> Needs attention</label>
              {activeFilters > 0 && <button className={s.linkBtn} onClick={() => setF(NO_FILTERS)}>Reset filters</button>}
            </div>
          )}

          <div className={`${s.main} ${view === "month" ? s.mainWide : ""}`}>
            <div className={s.calWrap}>
              {view === "week" && !narrow && <TimeGrid days={7} from={range.from} sessions={inRange} today={today} nowMin={nowMin} open={open} attention={attention} compact={compact} onDay={(d) => { if (!compact) { p.setAnchor(d); pickView(p, "day"); } }} />}
              {view === "week" && narrow && <DayList from={range.from} days={7} sessions={inRange} today={today} now={now} open={open} attention={attention} />}
              {view === "day" && <TimeGrid days={1} from={range.from} sessions={inRange} today={today} nowMin={nowMin} open={open} attention={attention} compact={false} />}
              {view === "month" && <MonthGrid from={range.from} anchor={p.anchor} sessions={inRange} today={today} narrow={narrow} onDay={(d) => { p.setAnchor(d); pickView(p, "day"); }} open={open} />}
              {view === "agenda" && <DayList from={range.from} days={60} sessions={inRange} today={today} now={now} open={open} attention={attention} hideEmpty />}
              {inRange.length === 0 && (
                <p className={s.emptyRange}>
                  {activeFilters ? "No sessions match these filters in this period." : "No sessions are scheduled in this period."}
                </p>
              )}
            </div>
            <TodayPanel sessions={summary.todays} now={now} today={today} open={open} attention={attention} />
          </div>

          {!compact && (
            <div className={s.lower}>
              <AlertsPanel alerts={data.alerts.filter((a) => a.date >= today)} byId={byId} open={open} />
              <ChangesPanel changes={data.changes} since={data.changeTrackingSince} today={today} />
            </div>
          )}
          {!compact && (
            <p className={s.footnote}>
              Sources: {data.pages.map((pg, i) => (
                <span key={pg.slug}>{i ? " · " : ""}<a href={pg.url} target="_blank" rel="noreferrer">{pg.title}</a></span>
              ))}. To add or change a session, edit its schedule page on the website. The calendar updates within 5 minutes of the site deploying.
            </p>
          )}
        </>
      )}

      {session && <Drawer x={session} now={now} today={today} alerts={attention.get(session.id) || []} onClose={() => p.setOpenId(null)} />}
    </section>
  );
}

// helpers used in JSX above
function pickView(p: CalProps, v: View) { p.pickView(v); }
function showFiltersCls(open: boolean, n: number) { return open || n ? s.btnActive : ""; }
function filteredExceptKeys(all: Session[], f: Filters, q: string, now: number, today: string, attention: Map<string, Alert[]>) {
  return all.filter((x) =>
    (!f.course || x.course === f.course) && (!f.cohort || x.cohort === f.cohort) && (!f.instructor || x.instructor === f.instructor) &&
    (!f.kind || x.kind === f.kind) && (!f.status || statusOf(x, now, today) === f.status) && (!f.attention || attention.has(x.id)) &&
    (!q || `${x.course} ${x.cohort} ${x.title} ${x.label} ${x.instructor} ${x.phase}`.toLowerCase().includes(q)));
}
function inRangeCount(list: Session[], key: string, r: { from: string; to: string }) {
  let n = 0;
  for (const x of list) if (x.colorKey === key && x.date >= r.from && x.date <= r.to) n++;
  return n;
}

// ── pieces ───────────────────────────────────────────────────────────────────
function SummaryCard({ label, value, hint, onClick, warn, accent, title }: { label: string; value: number; hint: string; onClick: () => void; warn?: boolean; accent?: string; title?: string }) {
  return (
    <button className={`${s.card} ${warn ? s.cardWarn : ""}`} onClick={onClick} title={title}>
      <span className={s.cardLabel}>{accent && <span className={s.cardDot} style={{ background: accent }} aria-hidden="true" />}{label}</span>
      <span className={s.cardValue}>{value}</span>
      <span className={s.cardHint}>{hint}</span>
    </button>
  );
}

function Select({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: (string | [string, string])[] }) {
  return (
    <label className={s.select}>
      <span className="sr-only">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} className={value ? s.selectOn : ""}>
        <option value="">{label}: all</option>
        {options.map((o) => {
          const [v, t] = Array.isArray(o) ? o : [o, o];
          return <option key={v} value={v}>{t}</option>;
        })}
      </select>
    </label>
  );
}

function StatusPill({ st }: { st: Status }) {
  return <span className={`${s.status} ${s["st_" + st.replace("-", "_")]}`} title="Worked out from the scheduled time. The schedule pages don’t record attendance or completion.">{STATUS_LABEL[st]}</span>;
}

function EventCard({ x, onClick, flagged, style, dense, narrow }: { x: Session; onClick: () => void; flagged?: boolean; style?: React.CSSProperties; dense?: boolean; narrow?: boolean }) {
  const c = familyColor(x.colorKey);
  const Icon = KIND_ICON[x.kind];
  return (
    <button
      className={`${s.ev} ${dense ? s.evDense : ""} ${narrow ? s.evNarrow : ""} ${x.kind === "recorded" ? s.evRec : ""}`}
      style={{ ...style, ["--c" as any]: c, ["--bg" as any]: tint(c, x.kind === "recorded" ? 0.07 : 0.12) }}
      onClick={onClick}
      title={`${x.course} · ${x.cohort}\n${x.label ? x.label + " · " : ""}${x.title}\n${fmtRange(x)}${x.instructor ? " · " + x.instructor : ""}`}
    >
      <span className={s.evTop}>
        <Icon size={11} aria-hidden="true" className={s.evIcon} />
        <span className={s.evCourse}>{narrow ? x.family : shortCourse(x)}</span>
        {flagged && <AlertTriangle size={11} className={s.evFlag} aria-label="Needs attention" />}
      </span>
      <span className={s.evTitle}>{x.title}</span>
      {!dense && <span className={s.evMeta}>{x.startMin != null ? fmtRange(x) : KIND_LABEL[x.kind]}{x.instructor ? ` · ${x.instructor}` : ""}</span>}
    </button>
  );
}

// Week / day time grid.
function TimeGrid({ days, from, sessions, today, nowMin, open, attention, compact, onDay }: {
  days: number; from: string; sessions: Session[]; today: string; nowMin: number; open: (id: string) => void;
  attention: Map<string, Alert[]>; compact: boolean; onDay?: (d: string) => void;
}) {
  const keys = Array.from({ length: days }, (_, i) => addDays(from, i));
  const timed = sessions.filter((x) => x.startMin != null && !x.allDay);
  const untimed = sessions.filter((x) => x.startMin == null || x.allDay);
  let lo = 9 * 60, hi = 17 * 60;
  for (const x of timed) { lo = Math.min(lo, x.startMin!); hi = Math.max(hi, Math.min(x.endMin ?? x.startMin!, 24 * 60)); }
  lo = Math.max(0, Math.floor(lo / 60) * 60 - 60); hi = Math.min(24 * 60, Math.ceil(hi / 60) * 60 + 60);
  const HOUR = compact ? 40 : days === 1 ? 60 : 50;
  const px = (m: number) => ((m - lo) / 60) * HOUR;
  const hours = Array.from({ length: (hi - lo) / 60 }, (_, i) => lo + i * 60);
  const maxChips = days === 1 ? 50 : 3;
  const gridRef = useRef<HTMLDivElement>(null);

  return (
    <div className={`${s.grid} ${days === 1 ? s.gridDay : ""}`} style={{ ["--cols" as any]: days }}>
      <div className={s.gridHead}>
        <div className={s.gutter} />
        {keys.map((k) => {
          const isToday = k === today;
          const n = sessions.filter((x) => x.date === k).length;
          return (
            <button key={k} className={`${s.dayHead} ${isToday ? s.dayHeadToday : ""}`} onClick={() => onDay?.(k)} disabled={!onDay} aria-label={`${fmtDateLong(k)}, ${n} sessions`}>
              <span className={s.dow}>{fmtDateShort(k, { weekday: "short" })}</span>
              <span className={s.dnum}>{Number(k.slice(8))}</span>
              {n > 0 && <span className={s.dcount}>{n}</span>}
            </button>
          );
        })}
      </div>
      {untimed.length > 0 && (
        <div className={s.allDay}>
          <div className={s.gutter}><span className={s.allDayLbl}>On demand<br />/ all day</span></div>
          {keys.map((k) => {
            const list = untimed.filter((x) => x.date === k);
            return (
              <div key={k} className={`${s.allDayCell} ${k === today ? s.colToday : ""}`}>
                {list.slice(0, maxChips).map((x) => <EventCard key={x.id} x={x} dense onClick={() => open(x.id)} flagged={attention.has(x.id)} />)}
                {list.length > maxChips && <button className={s.more} onClick={() => onDay?.(k)}>+{list.length - maxChips} more</button>}
              </div>
            );
          })}
        </div>
      )}
      <div className={s.gridBody} ref={gridRef} style={{ height: px(hi) }}>
        <div className={s.gutter}>
          {hours.map((h) => <span key={h} className={s.hourLbl} style={{ top: px(h) }}>{fmtMin(h)}</span>)}
        </div>
        {keys.map((k) => {
          const laid = layout(timed.filter((x) => x.date === k));
          return (
            <div key={k} className={`${s.col} ${k === today ? s.colToday : ""}`}>
              {hours.map((h) => <span key={h} className={s.hourLine} style={{ top: px(h) }} />)}
              {laid.map(({ x, col, cols }) => {
                const top = px(x.startMin!);
                const end = x.endMin != null && x.endMin > x.startMin! ? Math.min(x.endMin, hi) : x.startMin! + 30;
                const h = Math.max(px(end) - top - 2, 22);
                return (
                  <EventCard
                    key={x.id} x={x} onClick={() => open(x.id)} flagged={attention.has(x.id)} dense={h < 44} narrow={cols > 1 && days > 1}
                    style={{ position: "absolute", top, height: h, left: `calc(${(col / cols) * 100}% + 2px)`, width: `calc(${100 / cols}% - 4px)` }}
                  />
                );
              })}
              {k === today && nowMin >= lo && nowMin <= hi && <span className={s.nowLine} style={{ top: px(nowMin) }} aria-label={`Now, ${fmtMin(nowMin)}`} />}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// Side-by-side columns for overlapping sessions so each stays readable.
function layout(list: Session[]) {
  const items = [...list].sort((a, b) => a.startMin! - b.startMin! || (b.endMin ?? 0) - (a.endMin ?? 0));
  const out: { x: Session; col: number; cols: number }[] = [];
  let cluster: { x: Session; col: number; cols: number }[] = [];
  let clusterEnd = -1;
  const colsEnd: number[] = [];
  const endOf = (x: Session) => Math.max(x.endMin ?? x.startMin!, x.startMin! + 30);
  const flush = () => { const n = Math.max(1, ...cluster.map((c) => c.col + 1)); cluster.forEach((c) => (c.cols = n)); out.push(...cluster); cluster = []; colsEnd.length = 0; };
  for (const x of items) {
    if (cluster.length && x.startMin! >= clusterEnd) flush();
    let col = colsEnd.findIndex((e) => e <= x.startMin!);
    if (col === -1) { col = colsEnd.length; colsEnd.push(0); }
    colsEnd[col] = endOf(x);
    cluster.push({ x, col, cols: 1 });
    clusterEnd = Math.max(clusterEnd, endOf(x));
  }
  if (cluster.length) flush();
  return out;
}

function MonthGrid({ from, anchor, sessions, today, narrow, onDay, open }: { from: string; anchor: string; sessions: Session[]; today: string; narrow: boolean; onDay: (d: string) => void; open: (id: string) => void }) {
  const month = anchor.slice(0, 7);
  const keys = Array.from({ length: 42 }, (_, i) => addDays(from, i));
  return (
    <div className={s.month}>
      {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <div key={d} className={s.monthDow}>{d}</div>)}
      {keys.map((k) => {
        const list = sessions.filter((x) => x.date === k);
        const mocks = list.filter((x) => x.kind === "mock").length;
        const show = narrow ? 0 : 3;
        return (
          <div key={k} className={`${s.mCell} ${k.slice(0, 7) !== month ? s.mOut : ""} ${k === today ? s.mToday : ""}`}>
            <button className={s.mNum} onClick={() => onDay(k)} aria-label={`${fmtDateLong(k)}, ${list.length} sessions`}>
              {Number(k.slice(8))}
              {list.length > 0 && <span className={s.mCount}>{list.length}</span>}
            </button>
            {mocks > 0 && <span className={s.mMock} style={{ ["--c" as any]: familyColor("Mock Exams") }}><Target size={10} aria-hidden="true" />{mocks} mock{mocks > 1 ? "s" : ""}</span>}
            {narrow ? (
              <div className={s.mDots}>{list.slice(0, 6).map((x) => <span key={x.id} style={{ background: familyColor(x.colorKey) }} />)}</div>
            ) : (
              <>
                {list.filter((x) => x.kind !== "mock").slice(0, show).map((x) => (
                  <button key={x.id} className={s.mEv} style={{ ["--c" as any]: familyColor(x.colorKey) }} onClick={() => open(x.id)} title={`${x.course} · ${x.cohort}\n${x.label ? x.label + " · " : ""}${x.title}\n${fmtRange(x)}`}>
                    <span className={s.chipDot} aria-hidden="true" />
                    <span className={s.mEvT}>{x.startMin != null ? <b>{fmtMin(x.startMin).replace(":00", "")} </b> : null}{x.title}</span>
                  </button>
                ))}
                {list.filter((x) => x.kind !== "mock").length > show && <button className={s.more} onClick={() => onDay(k)}>+{list.filter((x) => x.kind !== "mock").length - show} more</button>}
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}

function DayList({ from, days, sessions, today, now, open, attention, hideEmpty }: { from: string; days: number; sessions: Session[]; today: string; now: number; open: (id: string) => void; attention: Map<string, Alert[]>; hideEmpty?: boolean }) {
  const keys = Array.from({ length: days }, (_, i) => addDays(from, i));
  return (
    <div className={s.list}>
      {keys.map((k) => {
        const list = sessions.filter((x) => x.date === k);
        if (hideEmpty && !list.length) return null;
        return (
          <div key={k} className={s.listDay}>
            <div className={`${s.listDate} ${k === today ? s.listToday : ""}`}>
              <span className={s.dow}>{fmtDateShort(k, { weekday: "short" })}</span>
              <span className={s.dnum}>{Number(k.slice(8))}</span>
              <span className={s.listMon}>{fmtDateShort(k, { month: "short" })}</span>
            </div>
            <div className={s.listItems}>
              {list.length === 0 && <span className={s.none}>No sessions</span>}
              {list.map((x) => <Row key={x.id} x={x} now={now} today={today} onClick={() => open(x.id)} flagged={attention.has(x.id)} />)}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function Row({ x, now, today, onClick, flagged, highlight }: { x: Session; now: number; today: string; onClick: () => void; flagged?: boolean; highlight?: boolean }) {
  const c = familyColor(x.colorKey);
  const Icon = KIND_ICON[x.kind];
  return (
    <button className={`${s.row} ${highlight ? s.rowNext : ""}`} style={{ ["--c" as any]: c, ["--bg" as any]: tint(c, 0.09) }} onClick={onClick}>
      <span className={s.rowTime}>{x.startMin != null ? fmtRange(x) : x.kind === "recorded" ? "On demand" : "All day"}</span>
      <span className={s.rowBody}>
        <span className={s.rowCourse}><Icon size={12} aria-hidden="true" /> {x.course} · {x.cohort}{flagged && <AlertTriangle size={12} className={s.evFlag} aria-label="Needs attention" />}</span>
        <span className={s.rowTitle}>{x.label ? <b>{labelText(x.label)} · </b> : null}{x.title}</span>
        <span className={s.rowMeta}>{x.instructor || (x.automated ? "Released by the website" : "Instructor not assigned")} · {x.delivery}</span>
      </span>
      <StatusPill st={statusOf(x, now, today)} />
    </button>
  );
}

function TodayPanel({ sessions, now, today, open, attention }: { sessions: Session[]; now: number; today: string; open: (id: string) => void; attention: Map<string, Alert[]> }) {
  const sorted = [...sessions].sort((a, b) => (a.startMin ?? -1) - (b.startMin ?? -1));
  const next = sorted.find((x) => x.startUtc && Date.parse(x.startUtc) > now);
  return (
    <aside className={s.today} aria-label="Today's schedule">
      <div className={s.panelHead}>
        <Clock size={15} aria-hidden="true" />
        <h3>Today’s Schedule</h3>
        <span className={s.panelSub}>{fmtDateShort(today, { weekday: "short", month: "short", day: "numeric" })}</span>
      </div>
      {sorted.length === 0 ? (
        <p className={s.empty}>No sessions scheduled for today.</p>
      ) : (
        <div className={s.todayList}>
          {sorted.map((x) => (
            <div key={x.id} className={s.todayItem}>
              {x === next && <span className={s.nextTag}>Next up</span>}
              <Row x={x} now={now} today={today} onClick={() => open(x.id)} flagged={attention.has(x.id)} highlight={x === next} />
            </div>
          ))}
        </div>
      )}
    </aside>
  );
}

function AlertsPanel({ alerts, byId, open }: { alerts: Alert[]; byId: Map<string, Session>; open: (id: string) => void }) {
  const [all, setAll] = useState(false);
  const shown = all ? alerts : alerts.slice(0, 8);
  return (
    <section className={s.panel} aria-label="Operational alerts">
      <div className={s.panelHead}>
        <AlertTriangle size={15} aria-hidden="true" />
        <h3>Needs attention</h3>
        <span className={s.panelSub}>{alerts.length ? `${alerts.length} upcoming` : "All clear"}</span>
      </div>
      {alerts.length === 0 && <p className={s.empty}>No instructor clashes, missing times or schedule errors in upcoming sessions.</p>}
      <ul className={s.alertList}>
        {shown.map((a) => {
          const x = a.sessionIds.map((id) => byId.get(id)).find(Boolean);
          return (
            <li key={a.id}>
              <button className={`${s.alert} ${s["sev_" + a.severity]}`} onClick={() => x && open(x.id)} disabled={!x}>
                <span className={s.alertTop}>
                  <span className={s.alertTitle}>{a.title}</span>
                  {a.date !== "9999-12-31" && <span className={s.alertDate}>{fmtDateShort(a.date)}</span>}
                </span>
                {x && <span className={s.alertWhat}>{x.course} · {x.cohort} · {x.label ? labelText(x.label) : x.title}</span>}
                <span className={s.alertDetail}>{a.detail}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {alerts.length > 8 && <button className={s.linkBtn} onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${alerts.length}`}</button>}
      <p className={s.note}>The schedule pages don’t record classrooms or meeting links, so room clashes and missing links can’t be checked. Several courses at the same time are not flagged; only the same instructor in two places is.</p>
    </section>
  );
}

function changeText(c: Change & { count?: number }): { head: string; body: string } {
  if (c.count) return { head: "New cohort schedule", body: `${c.course}${c.cohort ? ` ${c.cohort}` : ""}: ${c.count} sessions added (${fmtDateShort(c.after!.date!, { month: "short", day: "numeric" })} – ${fmtDateShort(c.after!.time!, { month: "short", day: "numeric", year: "numeric" })})` };
  const where = `${c.course}${c.cohort ? ` ${c.cohort}` : ""} · ${labelText(c.label)}`;
  const d = (k?: string) => (k && /^\d{4}-\d{2}-\d{2}$/.test(k) ? fmtDateShort(k) : k || "");
  switch (c.kind) {
    case "moved": return { head: "Rescheduled", body: `${where}: ${d(c.before?.date)} ${c.before?.time || ""} → ${d(c.after?.date)} ${c.after?.time || ""}` };
    case "time": return { head: "Time changed", body: `${where}: ${c.before?.time} → ${c.after?.time}` };
    case "instructor": return { head: "Instructor updated", body: `${where}: ${c.before?.instructor} → ${c.after?.instructor}` };
    case "topic": return { head: "Topic updated", body: `${where}: “${c.before?.title}” → “${c.after?.title}”` };
    case "added": return { head: c.kindMock ? "New mock exam" : "Session added", body: `${where} on ${d(c.after?.date)} ${c.after?.time || ""}` };
    case "removed": return { head: "Removed from schedule", body: `${where} (was ${d(c.before?.date)} ${c.before?.time || ""})` };
  }
}

function ChangesPanel({ changes, since, today }: { changes: Change[]; since: string | null; today: string }) {
  const [all, setAll] = useState(false);
  // Many sessions added at once for one cohort = a new cohort schedule: one line, not dozens.
  const list = useMemo(() => {
    const recent = changes.filter((c) => c.sessionDate >= addDays(today, -7) || c.kind === "added");
    const groups = new Map<string, Change[]>();
    for (const c of recent) if (c.kind === "added") { const k = `${c.course}|${c.cohort}|${c.detectedAt}`; groups.set(k, [...(groups.get(k) || []), c]); }
    const out: (Change & { count?: number })[] = [];
    const done = new Set<string>();
    for (const c of recent) {
      const k = `${c.course}|${c.cohort}|${c.detectedAt}`;
      const g = c.kind === "added" ? groups.get(k)! : null;
      if (g && g.length > 5) {
        if (done.has(k)) continue;
        done.add(k);
        const dates = g.map((x) => x.sessionDate).sort();
        out.push({ ...c, label: "", count: g.length, sessionDate: dates[dates.length - 1], before: null, after: { date: dates[0], time: dates[dates.length - 1] } });
      } else if (c.sessionDate >= addDays(today, -7)) out.push(c);
    }
    return out;
  }, [changes, today]);
  const shown = all ? list : list.slice(0, 8);
  return (
    <section className={s.panel} aria-label="Recent schedule changes">
      <div className={s.panelHead}>
        <History size={15} aria-hidden="true" />
        <h3>Recent schedule changes</h3>
        <span className={s.panelSub}>{since ? `Tracked since ${new Date(since).toLocaleDateString("en-CA", { month: "short", day: "numeric", year: "numeric", timeZone: "America/Toronto" })}` : "Tracking not available"}</span>
      </div>
      {list.length === 0 && <p className={s.empty}>{since ? "No changes to upcoming sessions since tracking started." : "Change history couldn’t be loaded. The calendar itself is up to date."}</p>}
      <ul className={s.changeList}>
        {shown.map((c, i) => {
          const t = changeText(c);
          return (
            <li key={`${c.id}|${c.kind}|${c.detectedAt}|${i}`} className={`${s.change} ${s["ch_" + c.kind]}`}>
              <span className={s.changeHead}>{t.head}<span className={s.changeWhen}>{new Date(c.detectedAt).toLocaleDateString("en-CA", { month: "short", day: "numeric", timeZone: "America/Toronto" })}</span></span>
              <span className={s.changeBody}>{t.body}</span>
            </li>
          );
        })}
      </ul>
      {list.length > 8 && <button className={s.linkBtn} onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${list.length}`}</button>}
    </section>
  );
}

function Drawer({ x, now, today, alerts, onClose }: { x: Session; now: number; today: string; alerts: Alert[]; onClose: () => void }) {
  const c = familyColor(x.colorKey);
  const Icon = KIND_ICON[x.kind];
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.focus(); }, [x.id]);
  const NA = <span className={s.na}>Not available</span>;
  const rows: [string, React.ReactNode][] = [
    ["Course", x.course],
    ["Cohort / intake", x.cohort || NA],
    ["Phase / block", x.phase || NA],
    ["Session", x.label ? labelText(x.label) : NA],
    ["Date", fmtDateLong(x.date)],
    ["Time", x.startMin != null ? `${fmtRange(x)} (Toronto)` : x.kind === "recorded" ? "On demand: released on ConfiPortal" : x.issues.includes("time-tba") ? <span className={s.na}>Not set (TBA)</span> : "All day"],
    ["As written", x.timeText || NA],
    ["Duration", x.startMin != null && x.endMin != null && x.endMin > x.startMin ? fmtDuration(x) : NA],
    ["Instructor", x.instructor ? (x.instructorUrl ? <a href={x.instructorUrl} target="_blank" rel="noreferrer">{x.instructor} <ExternalLink size={11} /></a> : x.instructor) : x.automated ? "None (released automatically by the website)" : <span className={s.na}>Not assigned</span>],
    ["Delivery", <span key="d" className={s.inline}>{x.online === false ? <MapPin size={13} /> : x.kind === "recorded" ? <MonitorPlay size={13} /> : <Video size={13} />} {x.delivery} <span className={s.muted}>({x.formatText || "format not stated"})</span></span>],
    ["Classroom / location", NA],
    ["Meeting link", NA],
    ["Enrolled students", NA],
    ["Status", <span key="s" className={s.inline}><StatusPill st={statusOf(x, now, today)} /> <span className={s.muted}>from the scheduled time</span></span>],
    ["Source", <a key="src" href={x.sourceUrl} target="_blank" rel="noreferrer">{x.pageTitle} schedule <ExternalLink size={11} /></a>],
  ];
  return (
    <div className={s.drawerWrap} role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={s.drawer} role="dialog" aria-modal="true" aria-labelledby="cs-drawer-title" tabIndex={-1} ref={ref} style={{ ["--c" as any]: c, ["--bg" as any]: tint(c, 0.1) }}>
        <div className={s.drawerHead}>
          <span className={s.drawerKind}><Icon size={13} aria-hidden="true" /> {KIND_LABEL[x.kind]} · {x.colorKey}</span>
          <button className={s.iconBtn} onClick={onClose} aria-label="Close"><X size={16} /></button>
        </div>
        <h3 id="cs-drawer-title" className={s.drawerTitle}>{x.title}</h3>
        <p className={s.drawerSub}>{x.course} · {x.cohort}{x.label ? ` · ${labelText(x.label)}` : ""}</p>
        {alerts.length > 0 && (
          <div className={s.drawerAlerts}>
            {alerts.map((a) => <p key={a.id}><AlertTriangle size={13} aria-hidden="true" /> <b>{a.title}.</b> {a.detail}</p>)}
          </div>
        )}
        <dl className={s.dl}>
          {rows.map(([k, v]) => (<div key={k}><dt>{k}</dt><dd>{v}</dd></div>))}
        </dl>
        <p className={s.note}>
          The schedule pages don’t store classrooms, meeting links, internal notes or enrolment, so those show as not available. To change this session, edit the {x.pageTitle} schedule page on the website. The calendar follows automatically.
        </p>
        <a className={s.btnPrimary} href={x.sourceUrl} target="_blank" rel="noreferrer">Open schedule page <ExternalLink size={13} aria-hidden="true" /></a>
      </div>
    </div>
  );
}

