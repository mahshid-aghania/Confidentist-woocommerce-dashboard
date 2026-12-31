// Automatic payment reminders: which unpaid payments get an email today.
// Pure (no I/O) so it can be tested with `npm test`.
//
//  - "before": the payment is due in 1–3 days (sent once per due date).
//  - "due":    the payment is due today (sent once per due date).
// A reminder is recorded on the installment (raw.reminders["<kind>:<due date>"]), so each
// one goes out once; if staff move the due date, the new date gets its own reminders.

export const BEFORE_DAYS = 3;

export type ReminderKind = "before" | "due";

export type ReminderRow = {
  id: string;
  sequence: number;
  amount: number;
  dueDate: string | null;      // YYYY-MM-DD
  status: string;              // pending | failed | paid | …
  linkUrl: string | null;
  orderNumber: string;
  orderStatus: string;
  email: string;
  sent: Record<string, string>; // raw.reminders
};

export type SkipRules = {
  isExcludedOrder: (orderNumber: string) => boolean; // postponed, merged parts, hidden, test
  isPaidByCorrection: (orderNumber: string, sequence: number) => boolean;
};

export type PlannedReminder = { row: ReminderRow; kind: ReminderKind; key: string; daysLeft: number };

const DEAD_ORDER = new Set(["cancelled", "refunded", "failed", "trash", "on-hold", "draft", "checkout-draft"]);

export function addDays(iso: string, n: number): string {
  const d = new Date(iso + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function daysBetween(fromIso: string, toIso: string): number {
  return Math.round((Date.parse(toIso + "T12:00:00Z") - Date.parse(fromIso + "T12:00:00Z")) / 86400000);
}

export function torontoToday(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(now);
}

export function planReminders(rows: ReminderRow[], today: string, rules: SkipRules) {
  const send: PlannedReminder[] = [];
  const skipped: { row: ReminderRow; reason: string }[] = [];
  for (const row of rows) {
    if (!row.dueDate) continue;
    const daysLeft = daysBetween(today, row.dueDate);
    const kind: ReminderKind | null = daysLeft === 0 ? "due" : daysLeft >= 1 && daysLeft <= BEFORE_DAYS ? "before" : null;
    if (!kind) continue;
    const key = `${kind}:${row.dueDate}`;
    if (row.sent?.[key]) continue; // already reminded for this date
    if (row.status !== "pending" && row.status !== "failed") continue;
    if (DEAD_ORDER.has(row.orderStatus)) { skipped.push({ row, reason: `order ${row.orderStatus}` }); continue; }
    if (rules.isExcludedOrder(row.orderNumber)) { skipped.push({ row, reason: "postponed / merged / hidden" }); continue; }
    if (rules.isPaidByCorrection(row.orderNumber, row.sequence)) { skipped.push({ row, reason: "paid (verified correction)" }); continue; }
    if (!(row.amount >= 1)) { skipped.push({ row, reason: "amount under $1" }); continue; }
    if (!row.email || !row.email.includes("@")) { skipped.push({ row, reason: "no email" }); continue; }
    if (!row.linkUrl) { skipped.push({ row, reason: "no payment link" }); continue; }
    send.push({ row, kind, key, daysLeft });
  }
  return { send, skipped };
}
