// "Payments at a glance": one line per payment of an order (deposit, installments),
// each paid one matched to the Stripe charge that paid it. Used by the WooCommerce order
// page, the dashboard order page and the order preview popup.
import type { StripeCharge } from "./stripe";
import type { InstallmentRow } from "./db";
import { correctionFor } from "./order-corrections";

export type GlanceInst = {
  sequence: number;
  kind: string | null;
  dueDate: string | null;
  amount: number;
  status: string;          // paid | pending | failed | cancelled | refunded
  paidAt: string | null;
  chargeId?: string | null;
  paymentLinkUrl?: string | null; // Stripe payment link for this payment, when one exists
  installmentId?: string | null;  // order_installments.id, so a link can be created from the table
};

export type GlanceRow = {
  sequence: number;
  label: string;            // "Deposit", "Installment 3", "Installment 5 (final)"
  due: string | null;       // YYYY-MM-DD
  amount: number;
  status: "Paid" | "Due" | "Upcoming" | "Failed" | "Cancelled" | "Refunded";
  paidText: string | null;  // "Dec 9, 2026, 07:02" (Toronto) or a date when no charge matched
  note: string | null;      // "6 weeks late · after 2 declined attempts"
  tone: "ok" | "early" | "late" | null;
  card: string | null;      // "Mastercard ···4286"
  linkUrl: string | null;   // payment link to send, for an unpaid payment
  receiptUrl: string | null; // Stripe receipt, for a paid payment
  installmentId: string | null; // set on an unpaid payment without a link → "Create link"
};

const TZ = "America/Toronto";

export function fmtTorontoDateTime(iso: string): string {
  const d = new Date(iso);
  const date = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, month: "short", day: "numeric", year: "numeric" }).format(d);
  const time = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false }).format(d);
  return `${date}, ${time}`;
}
export function torontoDay(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
}
export function fmtDay(d: string | null): string {
  if (!d) return "—";
  const m = d.slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return d;
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${MON[parseInt(m[2], 10) - 1]} ${parseInt(m[3], 10)}, ${m[1]}`;
}
function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
}
function timing(due: string | null, paidDay: string | null): { text: string; tone: "ok" | "early" | "late" } | null {
  if (!due || !paidDay) return null;
  const d = daysBetween(due.slice(0, 10), paidDay);
  if (d === 0) return { text: "On time", tone: "ok" };
  if (d < 0) return { text: `Early (${-d} day${d === -1 ? "" : "s"})`, tone: "early" };
  if (d >= 14) return { text: `${Math.round(d / 7)} weeks late`, tone: "late" };
  return { text: `${d} day${d === 1 ? "" : "s"} late`, tone: "late" };
}

// Dashboard (Supabase) installment rows, with any staff-verified correction applied.
export function fromInstallmentRows(rows: InstallmentRow[], orderNumber?: string): GlanceInst[] {
  const corr = orderNumber ? correctionFor(orderNumber)?.payments : null;
  return rows.map((i) => {
    const c = corr?.[i.sequence];
    return {
      sequence: i.sequence, kind: i.kind, dueDate: i.dueDate,
      amount: c ? c.amount : i.amount,
      status: c ? "paid" : i.status,
      paidAt: c?.paidAt || i.paidAt,
      chargeId: i.chargeId ?? null,
      paymentLinkUrl: i.paymentLinkUrl ?? null,
      installmentId: c ? null : i.id ?? null,
    };
  });
}

// Pairs every paid payment with the Stripe charge that paid it: the charge recorded on the
// payment first, else the unused successful charge of the same amount closest to the
// recorded payment date. Declined attempts are failed charges of the same amount in the
// two days before it.
export function buildGlance(insts: GlanceInst[], charges: StripeCharge[], today: string): GlanceRow[] {
  const sorted = insts.slice().sort((a, b) => a.sequence - b.sequence);
  const ok = charges.filter((c) => c.paid && c.status === "succeeded");
  const used = new Set<string>();
  const matched = new Map<number, StripeCharge>();
  for (const i of sorted) {
    if (i.status !== "paid" || !i.chargeId) continue;
    const c = ok.find((x) => x.id === i.chargeId);
    if (c && !used.has(c.id)) { matched.set(i.sequence, c); used.add(c.id); }
  }
  for (const i of sorted) {
    if (i.status !== "paid" || matched.has(i.sequence)) continue;
    const ref = Date.parse(i.paidAt ? (i.paidAt.length > 10 ? i.paidAt : `${i.paidAt}T12:00:00Z`) : `${i.dueDate || ""}T12:00:00Z`);
    const cands = ok.filter((c) => !used.has(c.id) && Math.abs(c.amount - i.amount) < 0.02);
    if (!cands.length) continue;
    const best = Number.isFinite(ref)
      ? cands.reduce((a, b) => (Math.abs(Date.parse(b.created) - ref) < Math.abs(Date.parse(a.created) - ref) ? b : a))
      : cands[0];
    matched.set(i.sequence, best); used.add(best.id);
  }
  const total = sorted.length;
  return sorted.map((i) => {
    const charge = matched.get(i.sequence) || null;
    const declines = charge
      ? charges.filter((c) => c.status === "failed" && Math.abs(c.amount - charge.amount) < 0.02
          && Date.parse(c.created) < Date.parse(charge.created)
          && Date.parse(charge.created) - Date.parse(c.created) < 2 * 86400000).length
      : 0;
    const paid = i.status === "paid";
    const paidText = charge ? fmtTorontoDateTime(charge.created) : paid && i.paidAt ? fmtDay(i.paidAt.length > 10 ? torontoDay(i.paidAt) : i.paidAt) : null;
    const paidDay = charge ? torontoDay(charge.created) : paid && i.paidAt ? (i.paidAt.length > 10 ? torontoDay(i.paidAt) : i.paidAt) : null;
    const full = i.kind === "full";
    const t = paid && !full ? timing(i.dueDate, paidDay) : null;
    const note = [t?.text, declines ? `after ${declines} declined attempt${declines === 1 ? "" : "s"}` : null].filter(Boolean).join(" · ") || null;
    const base = full ? "Full payment" : i.kind === "deposit" ? "Deposit" : `Installment ${i.sequence}`;
    const due = i.dueDate ? i.dueDate.slice(0, 10) : null;
    const status: GlanceRow["status"] =
      paid ? "Paid" : i.status === "failed" ? "Failed" : i.status === "cancelled" ? "Cancelled" : i.status === "refunded" ? "Refunded"
      : due && due <= today ? "Due" : "Upcoming";
    return {
      sequence: i.sequence,
      label: i.sequence === total && i.kind !== "deposit" && !full && total > 1 ? `${base} (final)` : base,
      due, amount: i.amount, status, paidText, note,
      tone: t?.tone ?? (declines ? "late" : null),
      card: charge?.card ?? null,
      linkUrl: !paid && status !== "Cancelled" && status !== "Refunded" ? i.paymentLinkUrl ?? null : null,
      receiptUrl: charge?.receiptUrl ?? null,
      installmentId: !paid && status !== "Cancelled" && status !== "Refunded" && !i.paymentLinkUrl ? i.installmentId ?? null : null,
    };
  });
}

/**
 * An order paid in one go (no installment plan) as a single "Full payment" line.
 * `status` is the order's status: WooCommerce (processing, completed, on-hold, pending,
 * failed, cancelled, refunded) or dashboard (completed, processing, pending, refunded).
 */
export function singlePayment(o: { total: number; status: string; createdAt: string | null; paidAt: string | null }): GlanceInst {
  const st = (o.status || "").toLowerCase();
  const status =
    st === "refunded" ? "refunded"
    : st === "cancelled" || st === "trash" ? "cancelled"
    : st === "failed" ? "failed"
    : o.paidAt || st === "completed" || st === "processing" ? "paid"
    : "pending";
  const created = o.createdAt ? (o.createdAt.length > 10 ? torontoDay(o.createdAt) : o.createdAt) : null;
  return { sequence: 1, kind: "full", dueDate: created, amount: o.total, status, paidAt: o.paidAt || (status === "paid" ? o.createdAt : null) };
}

export function torontoToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}
