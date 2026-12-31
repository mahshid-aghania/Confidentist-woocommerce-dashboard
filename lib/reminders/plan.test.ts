// Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { planReminders, addDays, type ReminderRow } from "./plan.ts";

const today = "2026-12-31";
const rules = { isExcludedOrder: (n: string) => n === "POSTPONED", isPaidByCorrection: (n: string, s: number) => n === "FIXED" && s === 2 };
const row = (o: Partial<ReminderRow>): ReminderRow => ({
  id: "i", sequence: 2, amount: 500, dueDate: today, status: "pending", linkUrl: "https://buy.stripe.com/x",
  orderNumber: "1", orderStatus: "processing", email: "s@example.com", sent: {}, ...o,
});

test("due today → 'due'; 1–3 days ahead → 'before'; otherwise nothing", () => {
  const { send } = planReminders([
    row({ id: "today" }),
    row({ id: "d1", dueDate: addDays(today, 1) }),
    row({ id: "d3", dueDate: addDays(today, 3) }),
    row({ id: "d4", dueDate: addDays(today, 4) }),
    row({ id: "late", dueDate: addDays(today, -1) }),
  ], today, rules);
  assert.deepEqual(send.map((s) => `${s.row.id}:${s.kind}`), ["today:due", "d1:before", "d3:before"]);
});

test("each reminder goes once per due date", () => {
  const due = addDays(today, 2);
  assert.equal(planReminders([row({ dueDate: due, sent: { [`before:${due}`]: "x" } })], today, rules).send.length, 0);
  // moved to a new date → reminded again for the new date
  const moved = addDays(today, 1);
  assert.equal(planReminders([row({ dueDate: moved, sent: { [`before:${due}`]: "x" } })], today, rules).send.length, 1);
  // the 'before' reminder doesn't stop the one on the day
  assert.equal(planReminders([row({ sent: { [`before:${today}`]: "x" } })], today, rules).send[0].kind, "due");
});

test("paid, cancelled, postponed, corrected, no link or email → not sent", () => {
  const { send, skipped } = planReminders([
    row({ status: "paid" }),
    row({ orderStatus: "cancelled" }),
    row({ orderNumber: "POSTPONED" }),
    row({ orderNumber: "FIXED", sequence: 2 }),
    row({ linkUrl: null }),
    row({ email: "" }),
    row({ amount: 0.5 }),
  ], today, rules);
  assert.equal(send.length, 0);
  assert.equal(skipped.length, 6); // the paid one is simply not due
});

test("a completed website order with an unpaid instalment is still reminded", () => {
  assert.equal(planReminders([row({ orderStatus: "completed" })], today, rules).send.length, 1);
});
