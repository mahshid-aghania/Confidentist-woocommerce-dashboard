// Server-only loader for the Master Course Schedule.
//
// Data flow (single source of truth, nothing entered twice):
//   schedule pages on www.confidentist.ca  →  website build publishes /_data/course-schedule.json
//   →  this loader (cached 5 min, tag "course-schedule", "Refresh" clears it)  →  calendar.
// Change tracking compares each new feed with the last snapshot kept in Supabase
// (sync_log, source "course-schedule") and records what moved, so "Recent schedule
// changes" is built from real edits only.

import { supaInsert, supaSelect } from "@/lib/supa";
import {
  buildSessions, computeAlerts, diffSnapshots, hashString, snapshotOf, torontoNow, undatedRows, addDays,
  type Alert, type Change, type Feed, type Session, type Snap,
} from "./model";

export const SCHEDULE_TAG = "course-schedule";
const FEED_URL = process.env.SCHEDULE_FEED_URL || "https://www.confidentist.ca/_data/course-schedule.json";
const SITE = new URL(FEED_URL).origin.replace("://confidentist", "://www.confidentist");

export type SchedulePage = { slug: string; url: string; title: string; sessions: number };
export type ScheduleData = {
  ok: true;
  sessions: Session[];
  alerts: Alert[];
  changes: Change[];
  changeTrackingSince: string | null;
  pages: SchedulePage[];
  generatedAt: string;      // when the website last published the feed (its last deploy)
  fetchedAt: string;        // when the dashboard last read it
  undated: { course: string; label: string; topic: string; date: string; sourceUrl: string }[];
} | { ok: false; error: string; fetchedAt: string };

async function fetchFeed(): Promise<Feed> {
  const res = await fetch(FEED_URL, {
    next: { revalidate: 300, tags: [SCHEDULE_TAG] },
    headers: { Accept: "application/json", "User-Agent": "ConfiDentist-Dashboard/1.0 (+schedule)" },
  });
  if (!res.ok) throw new Error(`The website schedule feed answered ${res.status}.`);
  const feed = (await res.json()) as Feed;
  if (!feed || !Array.isArray(feed.pages)) throw new Error("The website schedule feed is not in the expected format.");
  return feed;
}

// ── change tracking ─────────────────────────────────────────────────────────
type LogRow = { id: string; entity: string; started_at: string; message: string | null };
const SRC = "course-schedule";

async function trackChanges(sessions: Session[]): Promise<{ changes: Change[]; since: string | null }> {
  const snap = snapshotOf(sessions);
  const hash = hashString(JSON.stringify(snap));
  const latest: LogRow[] = await supaSelect("sync_log", {
    select: "id,entity,started_at", source: `eq.${SRC}`, entity: "like.snapshot:*", order: "started_at.desc", limit: "1",
  });
  const first: LogRow[] = await supaSelect("sync_log", {
    select: "started_at", source: `eq.${SRC}`, entity: "like.snapshot:*", order: "started_at.asc", limit: "1",
  });
  const now = new Date().toISOString();
  const meta = (list: Session[]) => Object.fromEntries(list.map((s) => [s.id, { course: s.course, cohort: s.cohort, label: s.label || s.title }]));

  if (!latest.length) {
    await supaInsert("sync_log", [{ source: SRC, entity: `snapshot:${hash}`, started_at: now, finished_at: now, status: "success", records: sessions.length, message: JSON.stringify({ snap, meta: meta(sessions) }) }]);
  } else if (latest[0].entity !== `snapshot:${hash}`) {
    const full: LogRow[] = await supaSelect("sync_log", { select: "message", id: `eq.${latest[0].id}` });
    const prev = JSON.parse(full[0]?.message || "{}") as { snap?: Snap; meta?: Record<string, { course: string; cohort: string; label: string }> };
    const diff = diffSnapshots(prev.snap || {}, snap, new Map(sessions.map((s) => [s.id, s])), prev.meta || {}, now);
    const rows: any[] = diff.map((c) => ({ source: SRC, entity: `change:${hash}`, started_at: now, finished_at: now, status: "success", records: 1, message: JSON.stringify(c) }));
    rows.push({ source: SRC, entity: `snapshot:${hash}`, started_at: now, finished_at: now, status: "success", records: sessions.length, message: JSON.stringify({ snap, meta: meta(sessions) }) });
    await supaInsert("sync_log", rows);
  }

  const since = addDays(torontoNow().date, -45);
  const recent: LogRow[] = await supaSelect("sync_log", {
    select: "entity,started_at,message", source: `eq.${SRC}`, entity: "like.change:*", started_at: `gte.${since}`, order: "started_at.desc", limit: "300",
  });
  const seen = new Set<string>();
  const changes: Change[] = [];
  for (const r of recent) {
    try {
      const c = JSON.parse(r.message || "") as Change;
      const k = `${r.entity}|${c.id}|${c.kind}`; // two dashboards seeing the same edit at once log it twice
      if (seen.has(k)) continue;
      seen.add(k);
      changes.push(c);
    } catch { /* skip malformed */ }
  }
  return { changes, since: first[0]?.started_at || now };
}

export async function loadSchedule(): Promise<ScheduleData> {
  const fetchedAt = new Date().toISOString();
  let feed: Feed;
  try {
    feed = await fetchFeed();
  } catch (e: any) {
    return { ok: false, error: e?.message || "The schedule couldn't be loaded.", fetchedAt };
  }
  const sessions = buildSessions(feed, SITE);
  const today = torontoNow().date;
  const alerts = computeAlerts(sessions, today);

  let changes: Change[] = [];
  let since: string | null = null;
  try {
    ({ changes, since } = await trackChanges(sessions));
  } catch (e) {
    console.error("schedule change tracking failed", e); // the calendar still works without it
  }
  // Recently moved / removed upcoming sessions are worth an alert too.
  const recentCut = new Date(Date.now() - 14 * 86400e3).toISOString();
  for (const c of changes) {
    if (c.detectedAt < recentCut || c.sessionDate < today) continue;
    if (c.kind === "removed") alerts.push({ id: `removed|${c.id}|${c.detectedAt}`, type: "removed", severity: "medium", title: "Session removed from schedule", detail: `${c.course}${c.cohort ? ` (${c.cohort})` : ""} · ${c.label} was on ${c.sessionDate}. It may have been cancelled.`, date: c.sessionDate, sessionIds: [] });
    if (c.kind === "moved" || c.kind === "time") alerts.push({ id: `changed|${c.id}|${c.detectedAt}`, type: "changed", severity: "low", title: c.kind === "moved" ? "Session rescheduled" : "Session time changed", detail: `${c.course} · ${c.label}: ${[c.before?.date, c.before?.time].filter(Boolean).join(" ")} → ${[c.after?.date, c.after?.time].filter(Boolean).join(" ")}.`, date: c.sessionDate, sessionIds: [c.id] });
  }

  const undated = undatedRows(feed).map(({ page, row }) => ({
    course: page.title, label: row.session, topic: row.topic, date: row.date, sourceUrl: new URL(page.url, SITE).toString(),
  }));
  for (const u of undated) {
    alerts.push({ id: `undated|${u.sourceUrl}|${u.label}|${u.topic}`, type: "time-tba", severity: "medium", title: "Date not set", detail: `${u.course} · ${u.label || u.topic}: the date is "${u.date || "blank"}", so it isn't on the calendar.`, date: "9999-12-31", sessionIds: [] });
  }

  return {
    ok: true,
    sessions,
    alerts,
    changes,
    changeTrackingSince: since,
    pages: feed.pages.map((p) => ({ slug: p.slug, url: new URL(p.url, SITE).toString(), title: p.title, sessions: p.rows.length })),
    generatedAt: feed.generatedAt,
    fetchedAt,
    undated,
  };
}
