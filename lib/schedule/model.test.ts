// Run: npm test   (node --test; Node strips the TypeScript itself)
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addDays, buildSessions, computeAlerts, diffSnapshots, parseDate, parseTime, snapshotOf, statusOf,
  torontoNow, torontoToUtc, weekStart, familyColor, type Feed,
} from "./model.ts";

test("time text formats used on the schedule pages", () => {
  const t = (s: string) => { const p = parseTime(s); return [p.start, p.end, p.allDay]; };
  assert.deepEqual(t("11:00 am - 12:30 pm"), [660, 750, false]);
  assert.deepEqual(t("10am–12pm"), [600, 720, false]);
  assert.deepEqual(t("9:30 AM - 10:30 AM"), [570, 630, false]);
  assert.deepEqual(t("11 am - 12 pm"), [660, 720, false]);
  assert.deepEqual(t("12:30pm–3:30pm"), [750, 930, false]);
  assert.deepEqual(t("Activate 9:00 am"), [540, 540, false]);
  assert.deepEqual(t("Activate 9:00 am/11am-2pm"), [660, 840, false]);
  assert.deepEqual(t("Activate 11:30am-1:30pm"), [690, 810, false]);
  assert.deepEqual(t("Quiz 9:00 AM; Discussion 1:00 PM – 2:00 PM"), [780, 840, false]);
  assert.deepEqual(t("ConfiPortal"), [null, null, true]);
  assert.deepEqual(t("Online exam"), [null, null, true]);
  assert.ok(parseTime("TBA").issues.includes("time-tba"));
  assert.ok(parseTime("1:00 am- 2:30 pm").issues.includes("time-early"));
  assert.ok(parseTime("10:00 am/11:30am - 12:00 pm to 1:30 pm").issues.includes("time-ambiguous"));
  const late = parseTime("11pm - 1am");
  assert.equal(late.end, 1500); // crosses midnight: 1 AM next day
  assert.ok(late.issues.includes("time-crosses-midnight"));
});

test("dates, weeks and Toronto daylight saving", () => {
  assert.equal(parseDate("Nov 27, 2026"), "2026-11-27");
  assert.equal(parseDate("TBA"), null);
  assert.equal(weekStart("2026-12-23"), "2026-12-21"); // Wednesday → Monday
  assert.equal(weekStart("2026-12-27"), "2026-12-21"); // Sunday stays in the same week
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addDays("2027-03-01", -1), "2027-02-28");
  assert.equal(torontoToUtc("2027-01-15", 10 * 60).toISOString(), "2027-01-15T15:00:00.000Z"); // EST −5
  assert.equal(torontoToUtc("2027-07-15", 10 * 60).toISOString(), "2027-07-15T14:00:00.000Z"); // EDT −4
  assert.equal(torontoToUtc("2027-03-14", 10 * 60).toISOString(), "2027-03-14T14:00:00.000Z"); // DST starts that morning
  assert.equal(torontoToUtc("2027-11-07", 10 * 60).toISOString(), "2027-11-07T15:00:00.000Z"); // DST ends that morning
  assert.deepEqual(torontoNow(new Date("2027-01-01T04:30:00Z")), { date: "2026-12-31", minutes: 23 * 60 + 30 });
});

const row = (o: Partial<Feed["pages"][0]["rows"][0]>) => ({ track: "", phase: "", session: "1", format: "Online- live", date: "Mar 6, 2027", time: "10am–12pm", day: "Saturday", topic: "Topic", instructor: "Dr. A", instructorHref: "", ...o });
const feed = (rows: any[], slug = "acj-schedule-may-2027", title = "ACJ — May 2027"): Feed => ({ version: 1, generatedAt: "", commit: null, timezone: "America/Toronto", pages: [{ slug, url: `/${slug}/`, title, rows }] });

test("sessions: family, cohort, kind, colours stay fixed", () => {
  const list = buildSessions(feed([
    row({ session: "1" }),
    row({ session: "2", topic: "Mini mock 7", instructor: "Website", time: "Activate 9:00 am" }),
    row({ session: "3", format: "Pre-recorded", time: "ConfiPortal" }),
  ]));
  const [a, b, c] = ["1", "2", "3"].map((l) => list.find((x) => x.label === l)!);
  assert.equal(a.family, "ACJ"); assert.equal(a.cohort, "May 2027"); assert.equal(a.kind, "live");
  assert.equal(b.kind, "mock"); assert.equal(b.colorKey, "Mock Exams"); assert.equal(b.automated, true);
  assert.equal(c.kind, "recorded"); assert.equal(c.allDay, true);
  const afk = buildSessions(feed([row({ session: "E1" }), row({ session: "5", track: "Comprehensive Program" })], "afk-schedule-aug-2027", "AFK — August 2027"));
  assert.deepEqual(afk.map((x) => `${x.label}:${x.course}`).sort(), ["5:AFK Comprehensive", "E1:AFK Extended"]);
  assert.equal(familyColor("AFK"), "#2563EB");
  assert.equal(familyColor("Implant Workshop"), familyColor("Implant Workshop")); // new families: stable colour
  // New programs are discovered from the page slug, with no code change.
  assert.equal(buildSessions(feed([row({})], "ortho-schedule-jan-2028", "Ortho — January 2028"))[0].family, "ORTHO");
});

test("alerts: real clashes only", () => {
  const s = buildSessions({
    version: 1, generatedAt: "", commit: null, timezone: "",
    pages: [
      { slug: "acj-schedule-may-2027", url: "/a/", title: "ACJ — May 2027", rows: [row({ session: "1", instructor: "Dr. A" }), row({ session: "2", instructor: "" , date: "Mar 7, 2027", day: "Saturday"})] },
      { slug: "adat-schedule-feb-2027", url: "/b/", title: "ADAT — February 2027", rows: [row({ session: "9", instructor: "Dr. A", time: "11am–1pm", topic: "Other" }), row({ session: "10", instructor: "Dr. B" })] },
    ],
  });
  const al = computeAlerts(s, "2027-01-01");
  assert.equal(al.filter((a) => a.type === "instructor-overlap").length, 1); // Dr. A in two places
  assert.ok(al.some((a) => a.type === "no-instructor"));
  assert.ok(al.some((a) => a.type === "day-mismatch")); // Mar 7, 2027 is a Sunday
  // ACJ and ADAT with different instructors at the same time is not a conflict.
  assert.ok(!al.some((a) => a.type === "instructor-overlap" && a.detail.includes("Dr. B")));
});

test("change detection", () => {
  const before = buildSessions(feed([row({ session: "1" }), row({ session: "2" }), row({ session: "3" })]));
  const after = buildSessions(feed([row({ session: "1", date: "Mar 10, 2027", day: "Wednesday" }), row({ session: "2", instructor: "Dr. Z" }), row({ session: "4" })]));
  const d = diffSnapshots(snapshotOf(before), snapshotOf(after), new Map(after.map((x) => [x.id, x])));
  assert.deepEqual(d.map((c) => `${c.kind}:${c.label}`).sort(), ["added:4", "instructor:2", "moved:1", "removed:3"]);
});

test("status is time-derived and never 'completed'", () => {
  const [x] = buildSessions(feed([row({})]));
  const at = (iso: string) => statusOf(x, Date.parse(iso), torontoNow(new Date(iso)).date);
  assert.equal(at("2027-03-06T14:00:00Z"), "upcoming");    // 9 AM Toronto
  assert.equal(at("2027-03-06T15:30:00Z"), "in-progress"); // 10:30 AM
  assert.equal(at("2027-03-06T18:00:00Z"), "ended");       // 1 PM
});
