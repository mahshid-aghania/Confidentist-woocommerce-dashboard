// Real data layer — reads from Supabase (synced from WooCommerce) and returns the
// same shapes the pages used to get from lib/data.ts (mock). All server-side.
import { supaSelect } from "@/lib/supa";
import type {
  Order, Student, Course, MonthlyRevenue, Address, Transaction, InstallmentPlan,
} from "@/lib/data";
import { taxFactsFromDb, paymentTax, recordedTax, correctedFacts } from "@/lib/order-tax";
import { correctionFor } from "@/lib/order-corrections";
import { isPostponedOrder } from "@/lib/merged-orders";

const num = (v: any) => (v == null || v === "" ? 0 : Number(v));

// A bare date ("2027-01-08", e.g. a due date) is a calendar day, not an instant:
// format it as-is. Converting it to Toronto time shifted it a day early.
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
function fmtDate(d: string | null): string {
  if (!d) return "—";
  const dt = new Date(d);
  if (isNaN(dt.getTime())) return "—";
  const timeZone = DATE_ONLY.test(d) ? "UTC" : "America/Toronto";
  return dt.toLocaleDateString("en-CA", { year: "numeric", month: "short", day: "numeric", timeZone });
}
function monthKey(d: string | null): string {
  if (!d) return "—";
  const dt = new Date(d);
  const timeZone = DATE_ONLY.test(d) ? "UTC" : "America/Toronto";
  return dt.toLocaleDateString("en-US", { month: "short", timeZone }) + " '" +
    dt.toLocaleDateString("en-US", { year: "2-digit", timeZone });
}
function daysOverdue(due: string | null): number {
  if (!due) return 0;
  const MS = 86400000;
  const d = new Date(due + "T00:00:00-04:00").getTime();
  const now = Date.now();
  return d < now ? Math.floor((now - d) / MS) : 0;
}

// Course family + tier derived from the WooCommerce product name.
function courseFamily(name = ""): string {
  const n = name.toLowerCase();
  if (n.includes("afk")) return "AFK";
  if (n.includes("acj")) return "ACJ";
  if (n.includes("ndecc")) return "NDECC";
  if (n.includes("osce") || n.includes("board exam booklet")) return "OSCE";
  if (n.includes("adat")) return "ADAT";
  if (n.includes("situational") || n.includes("sjt")) return "Situational Judgement";
  if (n.includes("clinical skills")) return "Clinical Skills";
  if (n.includes("orthodont") || n.includes("aligner")) return "Ortho";
  if (n.includes("interview")) return "Interview";
  if (n.includes("shipping") || n.includes("booklet") || n.includes("material")) return "Materials";
  if (
    n.includes("veneer") || n.includes("botox") || n.includes("filler") || n.includes("aesthetic") ||
    n.includes("masterclass") || n.includes("porcelain") || n.includes("smile") || n.includes("composite") ||
    n.includes("crown") || n.includes("dermal") || n.includes("lip")
  ) return "Aesthetics / CE";
  if (n.includes("consult")) return "Consulting";
  return "Other";
}
function courseTier(name = ""): string {
  const n = name.toLowerCase();
  if (n.includes("comprehensive")) return "Comprehensive";
  if (n.includes("extended")) return "Extended";
  if (n.includes("full package")) return "Full Package";
  if (n.includes("mock")) return "Mock Exam";
  if (n.includes("crash")) return "Crash";
  return "Standard";
}

function parseAddress(str: string | null, name: string, phone: string): Address {
  // raw.billing_address is a comma-joined string "line1, line2, city, PROV postal, country"
  const parts = (str || "").split(",").map((s) => s.trim()).filter(Boolean);
  const country = parts.length ? parts[parts.length - 1] : "";
  return {
    name,
    line1: parts[0] || "",
    line2: parts.length > 4 ? parts[1] : undefined,
    city: parts.length >= 3 ? parts[parts.length - 3] : "",
    province: parts.length >= 2 ? (parts[parts.length - 2].split(" ")[0] || "") : "",
    postal: parts.length >= 2 ? parts[parts.length - 2].split(" ").slice(1).join(" ") : "",
    country,
    phone,
  };
}

// An address row from order_addresses (website orders store their addresses there; synced
// WooCommerce orders keep a text copy in raw.billing_address / raw.shipping_address).
function addressFromRow(a: Row | undefined, name: string, phone: string): Address | null {
  if (!a || !(a.address_1 || a.city || a.postcode)) return null;
  const who = `${a.first_name || ""} ${a.last_name || ""}`.trim();
  return {
    name: who || name,
    line1: [a.company, a.address_1].filter(Boolean).join(", "),
    line2: a.address_2 || undefined,
    city: a.city || "",
    province: a.state || "",
    postal: a.postcode || "",
    country: a.country || "",
    phone: a.phone || phone,
  };
}

const ORDER_SELECT =
  "id,order_number,status,total_amount,total_tax,shipping_total,discount_total,date_created,date_paid,payment_method_title,raw," +
  "customers(first_name,last_name,email,phone)," +
  "order_line_items(name,total)," +
  "order_addresses(type,first_name,last_name,company,address_1,address_2,city,state,postcode,country,phone)," +
  "order_installments(id,sequence,kind,label,wc_payment_id,due_date,amount,status,payment_method,paid_at,stripe_payment_link_url,stripe_payment_link_id,raw)";

type Row = any;

function mapOrder(o: Row): Order {
  const corr = correctionFor(o.order_number);
  if (corr?.payments) {
    // Staff-verified amounts (lib/order-corrections) win over the synced WooCommerce plan.
    o = {
      ...o,
      order_installments: (o.order_installments || []).map((i: Row) => {
        const c = corr.payments![i.sequence];
        return c
          ? { ...i, amount: c.amount, status: "paid", paid_at: c.paidAt || i.paid_at || null, raw: { ...(i.raw || {}), tax: c.tax } }
          : i;
      }),
    };
  }
  const cust = o.customers || {};
  const name = `${cust.first_name || ""} ${cust.last_name || ""}`.trim() || "—";
  const insts = (o.order_installments || []).slice().sort((a: Row, b: Row) => a.sequence - b.sequence);
  const productName = o.order_line_items?.[0]?.name || "—";
  const family = courseFamily(productName);
  const tier = courseTier(productName);

  const paidInsts = insts.filter((i: Row) => i.status === "paid");
  const dueInsts = insts.filter((i: Row) => i.status === "pending" || i.status === "failed");
  // One-time (pay-in-full) orders from the new website have no installment rows:
  // a completed/processing order with none is paid in full.
  const paidInFull = insts.length === 0 && (o.status === "completed" || o.status === "processing");
  // (Synced WooCommerce orders without a plan carry raw.payments = 0, so check this first.)
  // The payment rows are kept current (Stripe links mark them paid); raw.payments is a
  // summary from the last WooCommerce sync and goes stale, so it is only a fallback.
  const paidAmount = paidInFull
    ? num(o.total_amount)
    : insts.length
      ? paidInsts.reduce((s: number, i: Row) => s + num(i.amount), 0)
      : num(o.raw?.payments?.amount_paid_to_date);

  const hasPlan = insts.length > 1;
  // Website plan orders store only the first payment as total_amount; the plan's
  // real total is the sum of its (non-cancelled) payments.
  const liveInstTotal = insts
    .filter((i: Row) => !["cancelled", "refunded"].includes(String(i.status)))
    .reduce((s: number, i: Row) => s + num(i.amount), 0);
  const planTotal = corr?.total ?? (hasPlan ? Math.max(num(o.total_amount), Math.round(liveInstTotal * 100) / 100) : num(o.total_amount));
  let installmentPlan: InstallmentPlan | undefined;
  if (hasPlan) {
    const nonDeposit = insts.filter((i: Row) => i.kind !== "deposit");
    const nextDue = dueInsts.slice().sort((a: Row, b: Row) =>
      String(a.due_date).localeCompare(String(b.due_date)))[0];
    installmentPlan = {
      method: insts.some((i: Row) => i.kind === "deposit") ? "deposit" : "installment",
      totalInstallments: insts.length,
      paidInstallments: paidInsts.length,
      installmentAmount: num(nonDeposit[0]?.amount ?? insts[0]?.amount),
      nextDueDate: nextDue?.due_date ? fmtDate(nextDue.due_date) : null,
      overdueDays: nextDue && !isPostponedOrder(o.order_number) ? daysOverdue(nextDue.due_date) : 0,
    };
  }

  const statusMap: Record<string, Order["status"]> = {
    completed: "completed", processing: "processing", "on-hold": "processing",
    refunded: "refunded", cancelled: "refunded", failed: "pending", pending: "pending",
  };
  const status = statusMap[o.status] || "processing";

  const facts = correctedFacts(o.order_number, taxFactsFromDb(o));
  const transactions: Transaction[] = insts.map((i: Row): Transaction => ({
    tax: paymentTax(num(i.amount), facts, recordedTax(i.raw?.tax)),
    id: i.wc_payment_id || `${o.order_number}-${i.sequence}`,
    date: fmtDate(i.paid_at ? i.paid_at.slice(0, 10) : i.due_date),
    amount: num(i.amount),
    status: i.status === "paid" ? "success" : i.status === "failed" ? "failed" : "pending",
    gateway: i.stripe_payment_link_url ? "Stripe" : (i.payment_method || o.payment_method_title || "WooCommerce"),
    method: i.label || (i.kind === "deposit" ? "Deposit" : `Installment ${i.sequence}`),
    note:
      i.status === "failed" ? "Payment failed — re-collect via Stripe link" :
      i.status === "pending" && i.stripe_payment_link_url ? "Payment link ready" :
      i.status === "pending" ? "Awaiting payment link" : undefined,
  }));
  if (paidInFull && num(o.total_amount) > 0) {
    const paidOn = String(o.date_paid || o.date_created || "").slice(0, 10);
    transactions.push({
      id: `${o.order_number}-1`,
      date: fmtDate(paidOn),
      amount: num(o.total_amount),
      status: "success",
      gateway: o.payment_method_title || "Stripe",
      method: "Paid in full",
      tax: facts.totalTax || paymentTax(num(o.total_amount), facts),
    });
  }

  return {
    id: o.id,
    orderId: `#${o.order_number}`,
    student: name,
    email: cust.email || "",
    phone: cust.phone || "",
    course: family,
    productName,
    variation: tier,
    amount: planTotal,
    paidAmount,
    paymentType: hasPlan ? "partial" : "full",
    installmentPlan,
    status,
    date: fmtDate(o.date_created),
    // Prefer the structured address row; fall back to the synced WooCommerce text copy.
    billingAddress:
      addressFromRow((o.order_addresses || []).find((a: Row) => a.type === "billing"), name, cust.phone || "")
      ?? parseAddress(o.raw?.billing_address ?? null, name, cust.phone || ""),
    shippingAddress:
      addressFromRow((o.order_addresses || []).find((a: Row) => a.type === "shipping"), name, cust.phone || "")
      ?? (o.raw?.shipping_address ? parseAddress(o.raw.shipping_address, name, cust.phone || "") : undefined),
    transactions,
    registeredFor: (() => {
      const md = o.raw?.session?.metadata || {};
      return md.registered_for_name && md.registered_for_email
        ? { name: String(md.registered_for_name), email: String(md.registered_for_email), phone: String(md.registered_for_phone || "") }
        : null;
    })(),
    correctionNote: corr?.note,
    // Website plan orders store only the first payment's tax on the order: the plan's
    // total tax is the tax inside all of its (non-cancelled) payments.
    taxFacts: hasPlan
      ? {
          ...facts,
          totalTax: Math.max(
            facts.totalTax,
            Math.round(insts
              .filter((i: Row) => !["cancelled", "refunded"].includes(String(i.status)))
              .reduce((t: number, i: Row) => t + (paymentTax(num(i.amount), facts, recordedTax(i.raw?.tax)) || 0), 0) * 100) / 100,
          ),
        }
      : facts,
  };
}

// Cache within a single request/render to avoid re-fetching across functions.
let _cache: { orders: Order[]; at: number } | null = null;
async function fetchOrders(): Promise<Order[]> {
  if (_cache && Date.now() - _cache.at < 5000) return _cache.orders;
  // PostgREST caps at 1000 rows/request — page through all orders.
  const all: Row[] = [];
  for (let off = 0; off < 40000; off += 1000) {
    const rows: Row[] = await supaSelect("orders", {
      select: ORDER_SELECT, order: "date_created.desc", limit: "1000", offset: String(off),
    });
    if (!rows || rows.length === 0) break;
    all.push(...rows);
    if (rows.length < 1000) break;
  }
  const orders = all.map(mapOrder);
  _cache = { orders, at: Date.now() };
  return orders;
}

export async function getOverdueCount(): Promise<number> {
  // Lightweight: only installments can be overdue. Count distinct orders with a
  // pending/failed installment past its due date.
  const today = new Date().toISOString().slice(0, 10);
  const rows: Row[] = await supaSelect("order_installments", {
    select: "order_id,orders(order_number)",
    status: "in.(pending,failed)",
    due_date: `lt.${today}`,
  });
  return new Set(
    (rows || []).filter((r) => !isPostponedOrder(r.orders?.order_number ?? "")).map((r) => r.order_id),
  ).size;
}

export async function getOrders(): Promise<Order[]> {
  return fetchOrders();
}

export async function getOrderById(id: string): Promise<Order | null> {
  const rows: Row[] = await supaSelect("orders", { select: ORDER_SELECT, id: `eq.${id}`, limit: "1" });
  return rows?.[0] ? mapOrder(rows[0]) : null;
}

// ── Per-installment detail for the WooCommerce-style order page ──────────────
// Keyed by the WooCommerce order NUMBER (what /wc-orders/[id] receives), not the
// Supabase row id. Returns the raw installment rows (due/paid/link) so the order
// detail page can render a full schedule — amount-paid, remaining, status, link.
export type InstallmentRow = {
  sequence: number;
  kind: string | null;
  label: string | null;
  wcPaymentId: string | null;
  dueDate: string | null;
  amount: number;
  status: string;            // pending | paid | cancelled | failed | refunded
  paymentMethod: string | null;
  paidAt: string | null;
  paymentLinkUrl: string | null;
  chargeId?: string | null;  // Stripe charge recorded for this payment, when known
  id?: string | null;        // order_installments.id
};

export type OrderInstallmentDetail = {
  orderNumber: string;
  customerName: string;
  email: string;
  phone: string;
  status: string;
  totalAmount: number;
  dateCreated: string | null;
  installments: InstallmentRow[];
};

export async function getInstallmentDetailByOrderNumber(
  orderNumber: string,
): Promise<OrderInstallmentDetail | null> {
  const rows: Row[] = await supaSelect("orders", {
    select: ORDER_SELECT,
    order_number: `eq.${orderNumber}`,
    limit: "1",
  });
  const o = rows?.[0];
  if (!o) return null;
  const cust = o.customers || {};
  const name = `${cust.first_name || ""} ${cust.last_name || ""}`.trim() || "—";
  const installments: InstallmentRow[] = (o.order_installments || [])
    .slice()
    .sort((a: Row, b: Row) => a.sequence - b.sequence)
    .map((i: Row) => ({
      sequence: i.sequence,
      kind: i.kind ?? null,
      label: i.label ?? null,
      wcPaymentId: i.wc_payment_id ?? null,
      dueDate: i.due_date ?? null,
      amount: num(i.amount),
      status: i.status || "pending",
      paymentMethod: i.payment_method ?? null,
      paidAt: i.paid_at ?? null,
      paymentLinkUrl: i.stripe_payment_link_url ?? null,
      id: i.id ?? null,
      chargeId: i.raw?.stripe_charge_id ?? null,
    }));
  return {
    orderNumber: String(o.order_number),
    customerName: name,
    email: cust.email || "",
    phone: cust.phone || "",
    status: o.status || "",
    totalAmount: num(o.total_amount),
    dateCreated: o.date_created ?? null,
    installments,
  };
}

// ── Installment summary for a page of WooCommerce orders ─────────────────────
// Given the order NUMBERS visible on one /wc-orders page, return a compact
// installment summary per order (only for true multi-installment plans) so the
// list can show Paid / Remaining / Next due inline. One Supabase query per page.
export type InstallmentSummary = {
  total: number;
  paid: number;
  remaining: number;
  paidCount: number;
  totalCount: number;
  nextDueDate: string | null;
  nextDueAmount: number | null;
  status: "paid" | "overdue" | "due" | "scheduled";
  overdue: boolean;
};

function torontoTodayISO(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date()); // en-CA → YYYY-MM-DD
}

export async function getInstallmentSummaryByOrderNumbers(
  numbers: (string | number)[],
): Promise<Record<string, InstallmentSummary>> {
  const nums = [...new Set(numbers.map((n) => String(n)).filter(Boolean))];
  if (!nums.length) return {};
  const today = torontoTodayISO();
  const rows: Row[] = await supaSelect("orders", {
    select: "order_number,order_installments(due_date,amount,status)",
    order_number: `in.(${nums.join(",")})`,
  });
  const out: Record<string, InstallmentSummary> = {};
  for (const o of rows || []) {
    const insts = (o.order_installments || []).filter((i: Row) => i.status !== "cancelled" && i.status !== "refunded");
    if (insts.length <= 1) continue; // single charge = full payment, not a plan
    const total = insts.reduce((s: number, i: Row) => s + num(i.amount), 0);
    const paidRows = insts.filter((i: Row) => i.status === "paid");
    const paid = paidRows.reduce((s: number, i: Row) => s + num(i.amount), 0);
    const remaining = Math.max(0, total - paid);
    const openRows = insts
      .filter((i: Row) => i.status === "pending" || i.status === "failed")
      .slice()
      .sort((a: Row, b: Row) => String(a.due_date).localeCompare(String(b.due_date)));
    const next = openRows[0] || null;
    const overdue = openRows.some((i: Row) => i.due_date && String(i.due_date).slice(0, 10) < today);
    const status: InstallmentSummary["status"] =
      remaining <= 0.01 ? "paid"
      : overdue ? "overdue"
      : next && String(next.due_date).slice(0, 10) === today ? "due"
      : "scheduled";
    out[String(o.order_number)] = {
      total, paid, remaining,
      paidCount: paidRows.length,
      totalCount: insts.length,
      nextDueDate: next?.due_date ? String(next.due_date).slice(0, 10) : null,
      nextDueAmount: next ? num(next.amount) : null,
      status, overdue,
    };
  }
  return out;
}

// ── Collections / Receivables — who owes money, grouped by person ────────────
// A person is INCLUDED when they have at least one unpaid (pending/failed)
// installment due on or before `cutoff` (default: end of December 2026). For
// each included person we return their FULL plan: how many payments in total,
// how many already paid (count + $), and the complete remaining schedule (what
// is left and when). Obvious test rows are filtered out (token amounts < $1 and
// the owner's own test order). Two Supabase queries: scope detection, then the
// full installment set for the scoped orders.
const PAID_STATUSES = new Set(["paid"]);
const UNPAID_STATUSES = new Set(["pending", "failed"]);
const DEAD_STATUSES = new Set(["cancelled", "refunded"]); // ignored in plan totals

export type RemainingInstallment = {
  label: string;             // e.g. "Installment 3" / "Deposit" / custom label
  dueDate: string | null;    // YYYY-MM-DD
  amount: number;
  status: string;            // pending | failed
  overdue: boolean;          // due date already past (as of today)
  withinCutoff: boolean;     // due on/before the cutoff
  hasLink: boolean;          // a Stripe payment link already exists
  orderNumber: string;
  id: string;                // order_installments.id (for creating a pay link)
  linkUrl: string | null;    // the Stripe payment link, when one exists
};

export type Receivable = {
  customerId: string;
  name: string;
  email: string;
  phone: string;
  orders: string[];          // WooCommerce order numbers involved
  primaryOrderId: string;    // uuid of the largest order (for the detail link)
  course: string;            // course family of the primary order
  planCount: number;         // total payments in the plan(s)
  paidCount: number;         // payments already made
  paidAmount: number;        // $ already collected
  remainingCount: number;    // unpaid payments left (all, incl. beyond cutoff)
  owed: number;              // $ remaining (full balance across all unpaid)
  dueByCutoff: number;       // $ unpaid due on/before the cutoff
  overdueAmount: number;     // $ unpaid already past due
  nextDue: string | null;    // earliest unpaid due date
  finalDue: string | null;   // last unpaid due date
  schedule: RemainingInstallment[]; // every remaining payment, earliest first
  hasFailed: boolean;        // any charge actually failed (needs a fresh link)
  hasLink: boolean;          // a Stripe link exists for some unpaid payment
  note: string | null;       // latest staff note on any of their orders (e.g. "POSTPONED …")
  staffNotes: (OrderNote & { orderNumber: string })[]; // every staff note on their orders, newest first
};

export type ReceivablesResult = {
  cutoff: string;
  today: string;
  people: Receivable[];
  postponed: Receivable[];   // on-hold plans (POSTPONED_ORDERS): not in people or totals
  totals: {
    people: number;
    remainingCount: number;
    owed: number;            // full remaining balance of included people
    dueByCutoff: number;     // portion due on/before the cutoff
    overdue: number;         // portion already past due
    collected: number;       // already paid by these people (on these plans)
  };
};

// Hardcoded exclusions for rows that are not real debts.
const RECEIVABLE_EXCLUDE_ORDERS = new Set<string>(["58309"]); // owner's own test order
const RECEIVABLE_MIN_AMOUNT = 1; // drop $0.50-style token/test installments

function instLabel(i: Row): string {
  if (i.label) return String(i.label);
  if (i.kind === "deposit") return "Deposit";
  if (i.kind === "full") return "Full payment";
  return `Installment ${i.sequence ?? ""}`.trim();
}

export async function getReceivables(cutoff = "2026-12-31"): Promise<ReceivablesResult> {
  const today = torontoTodayISO();

  // 1) Which orders are in scope — have an unpaid installment due ≤ cutoff.
  const scopeRows: Row[] = await supaSelect("order_installments", {
    select: "order_id,orders(order_number)",
    status: "in.(pending,failed)",
    due_date: `lte.${cutoff}`,
    amount: `gte.${RECEIVABLE_MIN_AMOUNT}`,
    limit: "2000",
  });
  const scopedIds = [
    ...new Set(
      (scopeRows || [])
        .filter((r) => !RECEIVABLE_EXCLUDE_ORDERS.has(String(r.orders?.order_number ?? "")))
        .map((r) => r.order_id)
        .filter(Boolean),
    ),
  ];
  if (!scopedIds.length) {
    return { cutoff, today, people: [], postponed: [], totals: { people: 0, remainingCount: 0, owed: 0, dueByCutoff: 0, overdue: 0, collected: 0 } };
  }

  // 2) Full installment set for those orders (the complete plans).
  const rows: Row[] = await supaSelect("order_installments", {
    select:
      "id,sequence,kind,label,amount,due_date,status,stripe_payment_link_url,order_id," +
      "orders(id,order_number,customer_id,order_line_items(name)," +
      "customers(first_name,last_name,email,phone))",
    order_id: `in.(${scopedIds.join(",")})`,
    order: "sequence.asc",
    limit: "5000",
  });

  const byCust = new Map<string, Receivable & { _orderTotals: Map<string, number> }>();

  for (const i of rows || []) {
    const o = i.orders || {};
    const orderNumber = String(o.order_number ?? "");
    // Postponed plans are grouped apart so they never mix into a person's live balance.
    const custId = (isPostponedOrder(orderNumber) ? "postponed:" : "") + (o.customer_id || o.id || orderNumber);
    const cust = o.customers || {};
    const name = `${cust.first_name || ""} ${cust.last_name || ""}`.trim() || cust.email || "—";
    const amt = num(i.amount);
    const status = String(i.status || "pending");
    if (DEAD_STATUSES.has(status)) continue;          // cancelled/refunded don't count
    if (amt < RECEIVABLE_MIN_AMOUNT) continue;         // skip token/test rows
    const due = i.due_date ? String(i.due_date).slice(0, 10) : null;

    let r = byCust.get(custId);
    if (!r) {
      r = {
        customerId: custId, name, email: cust.email || "", phone: cust.phone || "",
        orders: [], primaryOrderId: o.id || "", course: courseFamily(o.order_line_items?.[0]?.name || ""),
        planCount: 0, paidCount: 0, paidAmount: 0, remainingCount: 0, owed: 0,
        dueByCutoff: 0, overdueAmount: 0, nextDue: null, finalDue: null,
        schedule: [], hasFailed: false, hasLink: false, note: null, staffNotes: [], _orderTotals: new Map(),
      };
      byCust.set(custId, r);
    }
    if (orderNumber && !r.orders.includes(orderNumber)) r.orders.push(orderNumber);
    r.planCount += 1;

    if (PAID_STATUSES.has(status)) {
      r.paidCount += 1;
      r.paidAmount += amt;
    } else if (UNPAID_STATUSES.has(status)) {
      const overdue = !!due && due < today;
      r.remainingCount += 1;
      r.owed += amt;
      if (due && due <= cutoff) r.dueByCutoff += amt;
      if (overdue) r.overdueAmount += amt;
      if (due && (!r.nextDue || due < r.nextDue)) r.nextDue = due;
      if (due && (!r.finalDue || due > r.finalDue)) r.finalDue = due;
      if (status === "failed") r.hasFailed = true;
      if (i.stripe_payment_link_url) r.hasLink = true;
      r.schedule.push({
        label: instLabel(i), dueDate: due, amount: amt, status,
        overdue, withinCutoff: !!due && due <= cutoff,
        hasLink: !!i.stripe_payment_link_url, orderNumber,
        id: String(i.id || ""), linkUrl: i.stripe_payment_link_url || null,
      });
      // largest-balance order → used for the "View order" link
      const tot = (r._orderTotals.get(orderNumber) || 0) + amt;
      r._orderTotals.set(orderNumber, tot);
      const biggest = [...r._orderTotals.entries()].sort((a, b) => b[1] - a[1])[0];
      if (biggest && biggest[0] === orderNumber && o.id) r.primaryOrderId = o.id;
    }
  }

  const round2 = (n: number) => Math.round(n * 100) / 100;
  const everyone = [...byCust.values()]
    .map(({ _orderTotals, ...r }) => ({
      ...r,
      owed: round2(r.owed),
      paidAmount: round2(r.paidAmount),
      dueByCutoff: round2(r.dueByCutoff),
      overdueAmount: round2(r.overdueAmount),
      schedule: r.schedule.sort((a, b) => String(a.dueDate).localeCompare(String(b.dueDate))),
    }))
    .sort((a, b) => b.owed - a.owed);

  // Staff notes (withdrawn, postponed, …) so every list shows why someone is listed.
  try {
    const notes = await getNotesByOrderNumbers(everyone.flatMap((p) => p.orders));
    for (const p of everyone as Receivable[]) {
      const n = p.orders.map((o) => staffNote(notes[o])).filter(Boolean) as OrderNote[];
      n.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      p.note = n[0]?.content ?? null;
      p.staffNotes = p.orders
        .flatMap((o) => (notes[o] || []).filter((x) => !/^claude/i.test(x.author)).map((x) => ({ ...x, orderNumber: o })))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    }
  } catch {
    /* lists still work without notes */
  }

  const isOnHold = (p: Receivable) => p.customerId.startsWith("postponed:");
  const people = everyone.filter((p) => !isOnHold(p));
  const postponed = everyone.filter(isOnHold).map((p) => ({ ...p, overdueAmount: 0, schedule: p.schedule.map((s) => ({ ...s, overdue: false })) }));

  const totals = {
    people: people.length,
    remainingCount: people.reduce((s, r) => s + r.remainingCount, 0),
    owed: round2(people.reduce((s, r) => s + r.owed, 0)),
    dueByCutoff: round2(people.reduce((s, r) => s + r.dueByCutoff, 0)),
    overdue: round2(people.reduce((s, r) => s + r.overdueAmount, 0)),
    collected: round2(people.reduce((s, r) => s + r.paidAmount, 0)),
  };

  return { cutoff, today, people, postponed, totals };
}

// ── Full student roster (from the customers table — 35k+ rows, DB-paginated) ──
function mapCustomer(c: any): Student {
  const name = `${c.first_name || ""} ${c.last_name || ""}`.trim() || c.email;
  return {
    id: String(c.wc_customer_id),
    name,
    email: c.email,
    courses: [], // filled once orders are imported
    enrolledAt: fmtDate(c.date_created),
    status: c.is_paying_customer ? "active" : "inactive",
    examDate: null,
    country: c.raw?.country || "—",
  };
}

// Only real students = paying customers (WooCommerce has ~32k junk/bot signups we exclude).
export async function getStudentsPage(page: number, perPage = 50): Promise<{ students: Student[]; total: number }> {
  const offset = (Math.max(1, page) - 1) * perPage;
  const [rows, countRes] = await Promise.all([
    supaSelect("customers", {
      is_paying_customer: "eq.true",
      select: "id,wc_customer_id,first_name,last_name,email,phone,is_paying_customer,date_created,raw",
      order: "date_created.desc.nullslast",
      limit: String(perPage),
      offset: String(offset),
    }),
    supaSelect("customers", { select: "count", is_paying_customer: "eq.true" }),
  ]);
  const students = (rows || []).map(mapCustomer);

  // Enrich each student with the course families from their imported orders.
  const uuids = (rows || []).map((r: any) => r.id).filter(Boolean);
  if (uuids.length) {
    const ords: any[] = await supaSelect("orders", {
      select: "customer_id,order_line_items(name)",
      customer_id: `in.(${uuids.join(",")})`,
    });
    const byCust = new Map<string, Set<string>>();
    for (const o of ords || []) {
      const set = byCust.get(o.customer_id) ?? new Set<string>();
      for (const li of o.order_line_items || []) set.add(courseFamily(li.name));
      byCust.set(o.customer_id, set);
    }
    students.forEach((s: Student, i: number) => {
      const set = byCust.get((rows as any[])[i].id);
      if (set && set.size) s.courses = [...set];
    });
  }
  const total = Number(countRes?.[0]?.count ?? 0);
  return { students, total };
}

export async function getStudentStats(): Promise<{ total: number; active: number; inactive: number; completed: number }> {
  const paying = await supaSelect("customers", { select: "count", is_paying_customer: "eq.true" });
  const total = Number(paying?.[0]?.count ?? 0);
  return { total, active: total, inactive: 0, completed: 0 };
}

export async function getStudents(): Promise<Student[]> {
  const orders = await fetchOrders();
  const byEmail = new Map<string, Order[]>();
  for (const o of orders) {
    if (!o.email) continue;
    (byEmail.get(o.email) ?? byEmail.set(o.email, []).get(o.email)!).push(o);
  }
  const students: Student[] = [];
  for (const [email, os] of byEmail) {
    const courses = [...new Set(os.map((o) => o.course))];
    const enrolledAt = os.map((o) => o.date).sort()[os.length - 1] || os[0].date;
    const anyRefunded = os.every((o) => o.status === "refunded");
    const allPaid = os.every((o) => o.paidAmount >= o.amount - 0.01);
    const status: Student["status"] = anyRefunded ? "inactive" : allPaid ? "completed" : "active";
    const country = os[0].billingAddress?.country || "—";
    students.push({
      id: email, name: os[0].student, email, courses,
      enrolledAt, status, examDate: null, country,
    });
  }
  return students.sort((a, b) => a.name.localeCompare(b.name));
}

export async function getStats() {
  const [orders, custStats] = await Promise.all([fetchOrders(), getStudentStats()]);
  const collected = orders.reduce((s, o) => s + o.paidAmount, 0);
  const contracted = orders.reduce((s, o) => s + o.amount, 0);
  const fullyPaid = orders.filter((o) => o.paidAmount >= o.amount - 0.01).length;
  const now = new Date();
  const newThisMonth = orders.filter((o) => {
    const d = new Date(o.date);
    return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
  }).length;
  return {
    totalRevenue: Math.round(collected),
    totalStudents: custStats.total,
    activeStudents: custStats.active,
    newThisMonth,
    totalOrders: orders.length,
    avgOrderValue: orders.length ? Math.round(contracted / orders.length) : 0,
    completionRate: orders.length ? Math.round((fullyPaid / orders.length) * 100) : 0,
    satisfactionRate: contracted ? Math.round((collected / contracted) * 100) : 0,
  };
}

const PALETTE = [
  "#1B2E5E", "#2E4A97", "#0D9488", "#4C6EC4", "#F59E0B", "#6366F1",
  "#0EA5E9", "#DB2777", "#65A30D", "#9333EA", "#E11D48", "#0891B2", "#94A3B8",
];
const FAMILY_NAMES: Record<string, string> = {
  AFK: "Assessment of Fundamental Knowledge (AFK)",
  ACJ: "Assessment of Clinical Judgement (ACJ)",
  NDECC: "NDECC Clinical Skills",
  OSCE: "Virtual OSCE Preparation",
  ADAT: "Advanced Dental Admission Test (ADAT)",
  "Situational Judgement": "Situational Judgement",
  "Clinical Skills": "Clinical Skills Demos",
  Ortho: "Orthodontics & Clear Aligners",
  Interview: "University Interview Coaching",
  Materials: "Booklets & Shipping",
  "Aesthetics / CE": "Aesthetics & Continuing Education",
  Consulting: "Consulting",
  Other: "Other Products",
};

// Aggregate every course family that appears in real orders (not a fixed list).
export async function getCourses(): Promise<Course[]> {
  const orders = await fetchOrders();
  const map = new Map<string, { sold: number; revenue: number; active: number }>();
  for (const o of orders) {
    const fam = o.course;
    const e = map.get(fam) ?? { sold: 0, revenue: 0, active: 0 };
    e.sold += 1;
    e.revenue += o.paidAmount;
    if (o.status !== "refunded" && o.paidAmount < o.amount - 0.01) e.active += 1;
    map.set(fam, e);
  }
  return [...map.entries()]
    .sort((a, b) => b[1].revenue - a[1].revenue)
    .map(([fam, e], i) => ({
      id: fam.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
      name: FAMILY_NAMES[fam] || fam,
      shortName: fam,
      price: e.sold ? Math.round(e.revenue / e.sold) : 0,
      color: PALETTE[i % PALETTE.length],
      sold: e.sold,
      revenue: Math.round(e.revenue),
      active: e.active,
    }));
}

export async function getMonthlyRevenue(): Promise<MonthlyRevenue[]> {
  const orders = await fetchOrders();
  const map = new Map<string, { revenue: number; orders: number; students: Set<string>; sort: number }>();
  for (const o of orders) {
    const dt = new Date(o.date);
    if (isNaN(dt.getTime())) continue;
    const key = monthKey(o.date);
    const sort = dt.getFullYear() * 12 + dt.getMonth();
    const e = map.get(key) ?? { revenue: 0, orders: 0, students: new Set<string>(), sort };
    e.revenue += o.amount;
    e.orders += 1;
    if (o.email) e.students.add(o.email);
    map.set(key, e);
  }
  return [...map.entries()]
    .sort((a, b) => a[1].sort - b[1].sort)
    .map(([month, e]) => ({ month, revenue: Math.round(e.revenue), orders: e.orders, students: e.students.size }));
}


// ── Order notes ────────────────────────────────────────────────────────────────
// Staff notes ("WITHDRAWN", "POSTPONED", …) and the automated Stripe-check notes, keyed by
// order number, newest first.
export type OrderNote = { content: string; author: string; createdAt: string };

export async function getNotesByOrderNumbers(numbers: (string | number)[]): Promise<Record<string, OrderNote[]>> {
  const nums = [...new Set(numbers.map(String).filter((n) => /^\d+$/.test(n)))];
  if (!nums.length) return {};
  const out: Record<string, OrderNote[]> = {};
  for (let i = 0; i < nums.length; i += 150) {
    const rows: Row[] = await supaSelect("orders", {
      select: "order_number,order_notes(content,author,created_at)",
      order_number: `in.(${nums.slice(i, i + 150).join(",")})`,
    });
    for (const o of rows || []) {
      const list = (o.order_notes || [])
        .map((n: Row) => ({ content: String(n.content || ""), author: String(n.author || ""), createdAt: String(n.created_at || "") }))
        .filter((n: OrderNote) => n.content)
        .sort((a: OrderNote, b: OrderNote) => b.createdAt.localeCompare(a.createdAt));
      if (list.length) out[String(o.order_number)] = list;
    }
  }
  return out;
}

// Newest note written by a person (not an automated check), for one-line display in lists.
export function staffNote(notes?: OrderNote[]): OrderNote | null {
  return (notes || []).find((n) => !/^claude/i.test(n.author)) || null;
}
