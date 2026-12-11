// Product name -> exam-prep course offering (course, level, start date, end date).
//
// The database stores no course, level or start-date fields: only WooCommerce /
// website product names such as "AFK Comprehensive - Feb 2027". These rules read
// those names. They are the single source of truth for the Enrollment report.
//
// Key facts (from the course schedules on confidentist.ca):
//  - For AFK, ACJ and OSCE the date in the product name is the NDEB EXAM date, not the
//    course start. e.g. "AFK Comprehensive - Feb 2027" started Jul 12, 2026.
//    Start = exact date from KNOWN_STARTS, else exam month minus the program length
//    (flagged as estimated).
//  - For ADAT, NDECC, Situational Judgement, PLA, ACS and Interview the date in the
//    name is when the course runs. With no month in the name, the year is taken
//    from the name, or failing that from the order date (flagged as estimated).
//
// Anything that is not an exam-prep course (mock exams, booklets, CE courses,
// events, shipping, payments, practice rentals) returns null and is not counted.
// Products that are clearly a payment or are personalized ("Dr X ACJ") return a
// "review" result so the report can list them for staff instead of guessing.

export type Offering = {
  course: string;        // AFK, ACJ, OSCE, ADAT, NDECC, SJ, PLA, ACS, INTERVIEW
  level: string;         // COM, EXT, REG, PRE, CRASH, ...
  start: string;         // YYYY-MM-DD
  end: string;           // YYYY-MM-DD (exam date or course end)
  startExact: boolean;   // true when the start date comes from a published schedule
  cohort: string;        // human label, e.g. "Feb 2027 exam"
};

export type Classified =
  | { kind: "course"; offerings: Offering[] }
  | { kind: "review"; reason: string }
  | null;

const MONTHS: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5,
  jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9,
  oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
};
const MON_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MON_RE = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";

// Exact start dates published on the website schedules (course + level + exam YYYY-MM).
const KNOWN_STARTS: Record<string, string> = {
  "AFK|COM|2027-02": "2026-07-12",
  "AFK|EXT|2027-02": "2026-06-06",
  "AFK|COM|2027-08": "2027-01-17",
  "AFK|EXT|2027-08": "2026-11-27",
  "ACJ|COM|2027-05": "2026-10-16",
  "OSCE|REG|2027-03": "2026-12-19",
};

// Months between course start and the exam, per course + level (from the schedules).
const LEAD_MONTHS: Record<string, number> = {
  "AFK|COM": 7, "AFK|EXT": 9, "AFK|REG": 6, "AFK|LEC": 6, "AFK|CRASH": 2, "AFK|BUNDLE": 7,
  "ACJ|COM": 7, "ACJ|EXT": 9, "ACJ|REG": 6, "ACJ|CRASH": 2, "ACJ|BUNDLE": 7,
  "OSCE|REG": 3, "OSCE|CRASH": 1,
};

const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (y: number, m: number, d = 1) => `${y}-${pad(m)}-${pad(d)}`;
function addMonths(y: number, m: number, delta: number): [number, number] {
  const t = y * 12 + (m - 1) + delta;
  return [Math.floor(t / 12), (t % 12) + 1];
}
function lastDay(y: number, m: number) { return new Date(Date.UTC(y, m, 0)).getUTCDate(); }

/** First "Month YYYY" / "Month YY" / "MonthYY" in the name. */
function findMonthYear(n: string): { y: number; m: number } | null {
  const re = new RegExp(`\\b${MON_RE}[\\s\\-,]*'?(20\\d\\d|\\d\\d)\\b`, "i");
  const mm = n.match(re);
  if (!mm) return null;
  let y = Number(mm[2]);
  if (y < 100) y += 2000;
  return { y, m: MONTHS[mm[1].toLowerCase()] ?? MONTHS[mm[1].toLowerCase().slice(0, 3)] };
}
function findYear(n: string): number | null {
  const mm = n.match(/\b(20\d\d)\b/);
  return mm ? Number(mm[1]) : null;
}
/** First month name that is NOT followed by a year (e.g. "ADAT ... 2024 - March-June"). */
function findMonths(n: string): number[] {
  const out: number[] = [];
  const re = new RegExp(`\\b${MON_RE}\\b`, "gi");
  let mm: RegExpExecArray | null;
  while ((mm = re.exec(n))) out.push(MONTHS[mm[1].toLowerCase()] ?? MONTHS[mm[1].toLowerCase().slice(0, 3)]);
  return out;
}

function courseOf(n: string): string | null {
  if (/\bAFK\b/i.test(n) && /\bACJ\b/i.test(n)) return "AFK+ACJ";
  if (/\bAFK\b/i.test(n)) return "AFK";
  if (/\bACJ\b/i.test(n)) return "ACJ";
  if (/\bOSCE\b|^Board Exam\b/i.test(n)) return "OSCE";
  if (/\bADAT\b|EBD & Biostats/i.test(n)) return "ADAT";
  if (/\bNDECC\b|Brilliant bundle/i.test(n)) return "NDECC";
  if (/Situational Judgement|^SJ\b/i.test(n)) return "SJ";
  if (/^PLA\b/i.test(n)) return "PLA";
  if (/^ACS\b/i.test(n)) return "ACS";
  if (/Interview Prep|Admission Prep|Application Prep|Get Into Canadian Dental School/i.test(n)) return "INTERVIEW";
  return null;
}

function levelOf(course: string, n: string): string {
  if (/pre-?recorded|\brecorded\b|self-study/i.test(n)) return "PRE";
  if (/\bcrash\b/i.test(n)) return "CRASH";
  if (/\bextended\b/i.test(n)) return "EXT";
  if (/comprehensive/i.test(n)) return "COM";
  if (/lecture only/i.test(n)) return "LEC";
  if (/\bbundle\b/i.test(n)) return "BUNDLE";
  if (course === "ADAT" && /BMS\/EBD|EBD & Biostats/i.test(n)) return "MOD";
  if (course === "NDECC") {
    if (/\bcore\b/i.test(n)) return "CORE";
    if (/mastery/i.test(n)) return "MAST";
    if (/advanced/i.test(n)) return "ADV";
    if (/beginner/i.test(n)) return "BEG";
    if (/work check|WC\+SV\+PR|practice plan/i.test(n)) return "WC";
  }
  if (course === "SJ" && /in-person/i.test(n)) return "INP";
  return "REG"; // Regular / Full Package / Full Course / Complete Package / Course
}

// Payment lines (balance, partial, error): never an enrollment of their own.
const PAYMENT_RE = /remaining|payment error|payment for|^payment\b|\bpayment$|\bpartial\b|^\$/i;
// Products made out to one person ("Dr X ACJ", "... - Manpreet Kaur"). Counted only when
// the name still says which level and which cohort; otherwise listed for review.
const PERSONAL_RE = /^Dr\.? [A-Z]|^Tahmina|^Erfan|^Priyansh|^Tarunpreet|- Manpreet|customized package|special osce/i;
// Exam-prep words that still are not a course enrollment.
const EXCLUDE_RE = /\bmocks?\b|booklet|consultation|shipping|lab\b|dental chair|pre-cut teeth|proctor|skills practice|skills payment|skills demo|how to master afk|get into canadian dental school|material payment|for university dds/i;

export function classify(rawName: string, orderDate: string): Classified {
  const n = rawName.replace(/&#8211;|–|—/g, "-").replace(/\s+/g, " ").trim();
  const course = courseOf(n);
  if (!course) return null;
  if (EXCLUDE_RE.test(n)) return null;
  if (PAYMENT_RE.test(n)) return { kind: "review", reason: "Payment line (balance / partial / error), not an enrollment" };
  if (PERSONAL_RE.test(n) && (course === "AFK+ACJ" || levelOf(course, n) === "REG" || !findMonthYear(n))) {
    return { kind: "review", reason: "Personalized product without a clear level and cohort" };
  }

  if (course === "AFK+ACJ") {
    // AFK-ACJ Bundle: the student is enrolled in both courses.
    const a = build("AFK", "BUNDLE", n, orderDate);
    const b = build("ACJ", "BUNDLE", n, orderDate);
    return { kind: "course", offerings: [a, b] };
  }
  // "AFK with 5 Months Payment Plan" (2023-24): an AFK enrollment sold as a plan.
  return { kind: "course", offerings: [build(course, levelOf(course, n), n, orderDate)] };
}

function build(course: string, level: string, n: string, orderDate: string): Offering {
  const od = orderDate.slice(0, 10);
  const oy = Number(od.slice(0, 4)), om = Number(od.slice(5, 7));
  const examBased = (course === "AFK" || course === "ACJ" || course === "OSCE") && level !== "PRE";
  const my = findMonthYear(n);

  if (examBased && my) {
    const key = `${course}|${level}|${my.y}-${pad(my.m)}`;
    const exam = ymd(my.y, my.m, lastDay(my.y, my.m));
    const cohort = `${MON_NAMES[my.m - 1]} ${my.y} exam`;
    if (KNOWN_STARTS[key]) return { course, level, start: KNOWN_STARTS[key], end: exam, startExact: true, cohort };
    const lead = LEAD_MONTHS[`${course}|${level}`] ?? 6;
    const [sy, sm] = addMonths(my.y, my.m, -lead);
    return { course, level, start: ymd(sy, sm), end: exam, startExact: false, cohort };
  }

  // Start-based names, or no exam month in the name.
  const dur = (() => {
    const d = n.match(/(\d+)[\s-]*months?/i);
    if (d) return Number(d[1]);
    if (course === "SJ") return 2;
    if (course === "OSCE") return 3;
    if (course === "ADAT") return 4;
    return 6;
  })();
  if (my) {
    const [ey, em] = addMonths(my.y, my.m, dur - 1);
    return { course, level, start: ymd(my.y, my.m), end: ymd(ey, em, lastDay(ey, em)), startExact: false, cohort: `${MON_NAMES[my.m - 1]} ${my.y}` };
  }
  const y = findYear(n);
  const months = findMonths(n);
  if (y && months.length) {
    // "ADAT Comprehensive 2024 - March-June": runs March to June 2024.
    const sm = months[0];
    let ey: number, em: number;
    if (months.length > 1) {
      em = months[months.length - 1];
      ey = em >= sm ? y : y + 1; // "November-February" runs into the next year
    } else {
      [ey, em] = addMonths(y, sm, dur - 1);
    }
    return { course, level, start: ymd(y, sm), end: ymd(ey, em, lastDay(ey, em)), startExact: false, cohort: `${MON_NAMES[sm - 1]} ${y}` };
  }
  // Only a year, or nothing: the course starts no earlier than the purchase.
  let sy = oy, sm = om;
  if (y && y > oy) { sy = y; sm = 1; }
  const [ey, em] = addMonths(sy, sm, dur - 1);
  return { course, level, start: ymd(sy, sm), end: ymd(ey, em, lastDay(ey, em)), startExact: false, cohort: y ? String(y) : `bought ${MON_NAMES[om - 1]} ${oy}` };
}

export const LEVEL_LABELS: Record<string, string> = {
  COM: "Comprehensive", EXT: "Extended", REG: "Regular / Full", PRE: "Pre-recorded",
  CRASH: "Crash", LEC: "Lecture only", BUNDLE: "Bundle", MOD: "BMS/EBD Module",
  CORE: "Core", MAST: "Mastery", ADV: "Advanced", BEG: "Beginner", WC: "Work check / Practice",
  INP: "In-person",
};
export const COURSE_ORDER = ["AFK", "ACJ", "OSCE", "ADAT", "NDECC", "SJ", "PLA", "ACS", "INTERVIEW"];
export const COURSE_LABELS: Record<string, string> = { SJ: "Situational Judgement", INTERVIEW: "Interview" };

export type CourseStatus = "Upcoming" | "Ongoing" | "Completed";
export const STATUS_ORDER: CourseStatus[] = ["Ongoing", "Upcoming", "Completed"];
export function statusOf(o: Offering, today: string): CourseStatus {
  if (o.start > today) return "Upcoming";
  if (o.end >= today) return "Ongoing";
  return "Completed";
}
