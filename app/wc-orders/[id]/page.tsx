import Link from "next/link";
import OnBehalfNote from "@/components/OnBehalfNote";
import { redirect } from "next/navigation";
import { mergedInto, mergeGroupOf, mergedName } from "@/lib/merged-orders";
import {
  ArrowLeft, CheckCircle2, XCircle, Clock, AlertTriangle, Ban,
  CreditCard, User, Mail, Phone, Receipt, GraduationCap, CalendarClock,
  RotateCcw, ExternalLink, Wallet,
} from "lucide-react";
import { getOrder } from "@/lib/wc";
import { supaSelect } from "@/lib/supa";
import { mapOrder } from "@/lib/wc-orders";
import { getInstallmentDetailByOrderNumber, getNotesByOrderNumbers, type InstallmentRow } from "@/lib/db";
import OrderNotes from "@/components/OrderNotes";
import { getAwcdpPlan } from "@/lib/awcdp";
import { taxFactsFromWoo, paymentTax, couponText, correctedFacts } from "@/lib/order-tax";
import { correctionFor } from "@/lib/order-corrections";
import { chargesByEmail, type StripeCharge } from "@/lib/stripe";
import SendLinkDialog from "./SendLinkDialog";
import PaymentsGlanceTable from "@/components/PaymentsGlanceTable";
import { buildGlance, singlePayment } from "@/lib/payments-glance";

export const dynamic = "force-dynamic";

// Unified installment row for the schedule table. Sourced from the WooCommerce
// AWCDP deposits/part-payments plugin (authoritative, includes per-installment
// tax) when available, otherwise from the ConfiDentist database.
type UiInst = {
  sequence: number;
  label: string | null;
  kind: string | null;
  dueDate: string | null;
  amount: number;
  tax: number | null;     // null when the source doesn't record per-installment tax
  status: string;
  paidAt: string | null;
  paymentLinkUrl: string | null;
  chargeId?: string | null; // Stripe charge recorded for this payment (Supabase), when known
  installmentId?: string | null; // order_installments.id (for "Create link")
};

// ── Design tokens (WCAG 2.2 AA — validated contrast on white/pale backgrounds) ──
const C = {
  ink: "#18181B",      // primary text
  slate: "#5C6370",    // secondary text
  border: "#DCD8D0",
  line: "#F0EEEA",
  blue: "#18181B",     // primary action
  navy: "#09090B",
  bg: "#F8F7F4",
  cardBorder: "#E7E5E1",
};

function fmt(n: number): string {
  const abs = Math.abs(n);
  return (n < 0 ? "−" : "") + "$" +
    abs.toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function torontoToday(): string {
  // "YYYY-MM-DD" in America/Toronto for lexicographic comparison with due dates.
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date());
  return parts; // en-CA already yields YYYY-MM-DD
}

function fmtDate(d: string | null): string {
  if (!d) return "—";
  const iso = d.length > 10 ? d.slice(0, 10) : d;
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return d;
  const MON = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  return `${MON[parseInt(m[2],10)-1]} ${parseInt(m[3],10)}, ${m[1]}`;
}

// ── Installment financial state (distinct from a single payment attempt) ──
type DisplayStatus =
  | "Paid" | "Partially Paid" | "Due" | "Upcoming" | "Overdue" | "Failed" | "Cancelled" | "Refunded";

function deriveStatus(inst: UiInst, today: string): DisplayStatus {
  switch (inst.status) {
    case "paid": return "Paid";
    case "failed": return "Failed";
    case "cancelled": return "Cancelled";
    case "refunded": return "Refunded";
    default: break; // pending
  }
  const due = inst.dueDate ? inst.dueDate.slice(0, 10) : null;
  // Overdue is not shown on WC Orders: any open payment on/after its due date reads as "Due".
  if (due && due <= today) return "Due";
  return "Upcoming";
}

const STATUS_STYLE: Record<DisplayStatus, { bg: string; color: string; Icon: typeof CheckCircle2 }> = {
  "Paid":           { bg: "#EAF6F0", color: "#168064", Icon: CheckCircle2 },
  "Partially Paid": { bg: "#FCF3E1", color: "#9A681C", Icon: Wallet },
  "Due":            { bg: "#F4F4F5", color: "#18181B", Icon: CalendarClock },
  "Upcoming":       { bg: "#F2F0EC", color: "#5C6370", Icon: Clock },
  "Overdue":        { bg: "#FCEDF0", color: "#A83246", Icon: AlertTriangle },
  "Failed":         { bg: "#FCEDF0", color: "#A83246", Icon: XCircle },
  "Cancelled":      { bg: "#F2F0EC", color: "#5C6370", Icon: Ban },
  "Refunded":       { bg: "#F4F3FF", color: "#5925DC", Icon: RotateCcw },
};

function StatusChip({ status, size = "sm" }: { status: DisplayStatus; size?: "sm" | "md" }) {
  const s = STATUS_STYLE[status];
  const Icon = s.Icon;
  const pad = size === "md" ? "6px 12px" : "3px 9px";
  const fs = size === "md" ? 14 : 12.5;
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full font-semibold whitespace-nowrap"
      style={{ background: s.bg, color: s.color, padding: pad, fontSize: fs }}
    >
      <Icon size={size === "md" ? 15 : 13} aria-hidden="true" />
      {status}
    </span>
  );
}

function amountPaidOf(inst: UiInst): number {
  return inst.status === "paid" ? inst.amount : 0;
}
function remainingOf(inst: UiInst): number {
  if (inst.status === "paid" || inst.status === "cancelled" || inst.status === "refunded") return 0;
  return inst.amount;
}

// ── Summary stat tile ──
function Stat({ label, value, sub, color }: { label: string; value: string; sub?: string; color?: string }) {
  return (
    <div className="rounded-xl bg-white p-4" style={{ border: `1px solid ${C.cardBorder}` }}>
      <p className="font-medium" style={{ color: C.slate, fontSize: 13 }}>{label}</p>
      <p className="font-bold mt-1" style={{ color: color || C.ink, fontSize: 22, lineHeight: 1.15 }}>{value}</p>
      {sub && <p className="mt-0.5" style={{ color: C.slate, fontSize: 12.5 }}>{sub}</p>}
    </div>
  );
}

function Card({ title, icon: Icon, children, right }: {
  title: string; icon: typeof User; children: React.ReactNode; right?: React.ReactNode;
}) {
  return (
    <section className="rounded-xl bg-white overflow-hidden" style={{ border: `1px solid ${C.cardBorder}` }}>
      <div className="flex items-center gap-2 px-5 py-3.5" style={{ borderBottom: `1px solid ${C.line}` }}>
        <Icon size={17} style={{ color: C.navy }} aria-hidden="true" />
        <h2 className="font-semibold" style={{ color: C.ink, fontSize: 15 }}>{title}</h2>
        {right && <div className="ml-auto">{right}</div>}
      </div>
      {children}
    </section>
  );
}

export default async function WcOrderDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const folded = mergedInto(id);
  if (folded) redirect(`/wc-orders/${folded.main}`);

  let o: any;
  let loadError: any = null;
  try {
    o = await getOrder(id);
  } catch (e: any) {
    loadError = e;
  }
  if (loadError || !o?.id) {
    // The old store sometimes doesn't answer the live dashboard: open the dashboard's own
    // copy of the order (Supabase) instead of an error page.
    const copy: any[] = await supaSelect("orders", {
      select: "id",
      or: `(wc_order_id.eq.${Number(id) || 0},order_number.eq.${String(id).replace(/[^0-9A-Za-z-]/g, "")})`,
      limit: "1",
    }).catch(() => []);
    if (copy?.[0]?.id) redirect(`/orders/${copy[0].id}`);
  }
  if (loadError || !o?.id) {
    const e = loadError || new Error("The store returned no order.");
    return (
      <div style={{ padding: 24, maxWidth: 1120, margin: "0 auto" }}>
        <div className="rounded-xl p-5" style={{ background: "#FCEDF0", border: "1px solid #F2D3D9", color: "#A83246" }}>
          <strong>Couldn’t load order #{id}.</strong> {e?.message || ""}
        </div>
        <Link href="/wc-orders" className="inline-flex items-center gap-1.5 mt-4 font-medium" style={{ color: C.blue, fontSize: 14 }}>
          <ArrowLeft size={15} /> Back to orders
        </Link>
      </div>
    );
  }

  const row = mapOrder(o);
  const b = o.billing || {};
  const facts = correctedFacts(row.number, taxFactsFromWoo(o));
  const corr = correctionFor(row.number);
  const today = torontoToday();

  // WooCommerce AWCDP schedule + Supabase plan + live Stripe reconciliation, in parallel.
  const [plan, awcdp, stripeCharges, notesMap] = await Promise.all([
    getInstallmentDetailByOrderNumber(row.number).catch(() => null),
    getAwcdpPlan(o).catch(() => null),
    (b.email ? chargesByEmail(b.email, o.date_created_gmt ? `${o.date_created_gmt}Z` : o.date_created) : Promise.resolve([])).catch(() => [] as StripeCharge[]),
    getNotesByOrderNumbers([row.number]).catch(() => ({} as Awaited<ReturnType<typeof getNotesByOrderNumbers>>)),
  ]);
  const notes = notesMap[row.number] || [];

  // Prefer the WooCommerce AWCDP deposits/part-payments schedule — it is the
  // authoritative source for orders paid through that plugin and carries the tax
  // for each installment. Fall back to the ConfiDentist DB plan for other orders.
  // WooCommerce never hears about payment-link payments, so a payment the dashboard DB
  // has as paid (webhook, live Stripe check, staff fix, merged order) wins over Woo "pending".
  const dbBySeq = new Map((plan?.installments ?? []).map((i: InstallmentRow) => [i.sequence, i]));
  const insts: UiInst[] = awcdp
    ? awcdp.installments.map((i) => {
        const db = dbBySeq.get(i.sequence);
        const dbPaid = db && db.status === "paid" && i.status !== "paid";
        return {
          sequence: i.sequence, label: i.label, kind: i.kind, dueDate: i.dueDate,
          amount: i.amount, tax: paymentTax(i.amount, facts, i.tax),
          status: dbPaid ? "paid" : i.status,
          paidAt: dbPaid ? db!.paidAt : i.paidAt,
          paymentLinkUrl: db?.paymentLinkUrl ?? null,
          chargeId: db?.chargeId ?? null,
          installmentId: db?.id ?? null,
        };
      })
    : (plan?.installments ?? []).map((i: InstallmentRow) => ({
        sequence: i.sequence, label: i.label, kind: i.kind, dueDate: i.dueDate,
        amount: i.amount, tax: paymentTax(i.amount, facts), status: i.status, paidAt: i.paidAt, paymentLinkUrl: i.paymentLinkUrl, chargeId: i.chargeId ?? null, installmentId: i.id ?? null,
      }));
  if (corr?.payments) {
    // Staff-verified amounts (lib/order-corrections) win over WooCommerce's plan.
    for (const i of insts) {
      const c = corr.payments[i.sequence];
      if (!c) continue;
      i.amount = c.amount;
      i.tax = c.tax;
      i.status = "paid";
      i.paidAt = c.paidAt || i.paidAt || null;
      if (c.paidVia) i.label = `${i.label || (i.kind === "deposit" ? "Deposit" : `Installment ${i.sequence}`)} (paid on order #${c.paidVia})`;
    }
  }
  const hasPlan = insts.length > 0;
  const hasTax = insts.some((i) => i.tax != null);
  const planSource = awcdp ? "WooCommerce" : (plan ? "ConfiDentist DB" : "");
  const totalTax = facts.totalTax;

  // Financials — prefer installment data, fall back to the WooCommerce order total.
  const orderTotal = corr?.total ?? (awcdp ? awcdp.total : (plan?.totalAmount || row.total));
  // An order without a plan is one payment: paid in full once WooCommerce has it as paid.
  const paidInOne = !!o.date_paid || o.status === "completed" || o.status === "processing";
  const paid = hasPlan ? insts.reduce((s, i) => s + amountPaidOf(i), 0) : paidInOne ? orderTotal : 0;
  const remaining = Math.max(0, orderTotal - paid);
  const paidCount = insts.filter((i) => i.status === "paid").length;
  const activeInsts = insts.filter((i) => i.status !== "cancelled" && i.status !== "refunded");
  const nextDue = activeInsts
    .filter((i) => i.status === "pending" || i.status === "failed")
    .slice()
    .sort((a, b) => String(a.dueDate).localeCompare(String(b.dueDate)))[0];
  const progressPct = orderTotal > 0 ? Math.min(100, Math.round((paid / orderTotal) * 100)) : 0;

  // Live Stripe reconciliation.
  const stripeCollected = stripeCharges.filter((c) => c.paid && !c.refunded).reduce((s, c) => s + c.amount, 0);
  const reconciled = Math.abs(stripeCollected - paid) < 1;
  // Every order gets the table: an order paid in one go is a single "Full payment" line.
  const glance = buildGlance(
    hasPlan ? insts : [singlePayment({
      total: corr?.total ?? row.total,
      status: o.status,
      createdAt: o.date_created_gmt ? `${o.date_created_gmt}Z` : o.date_created || null,
      paidAt: o.date_paid_gmt ? `${o.date_paid_gmt}Z` : o.date_paid || null,
    })],
    stripeCharges, today,
  );
  const gPaid = glance.filter((g) => g.status === "Paid");
  const gLeft = glance.filter((g) => g.status === "Due" || g.status === "Upcoming" || g.status === "Failed").reduce((a, g) => a + g.amount, 0);

  const courseName = o.line_items?.[0]?.name || plan?.customerName || "—";
  const group = mergeGroupOf(row.number);
  // Every payment of the plan settled (incl. link / merged payments) => paid in full,
  // even when WooCommerce still says "Partially Paid".
  const settled = hasPlan && activeInsts.length > 0 && activeInsts.every((i) => i.status === "paid");
  const badge = settled
    ? { label: "Paid in full", bg: "#EAF6F0", color: "#168064" }
    : { label: row.statusLabel, bg: row.statusBg, color: row.statusColor };
  const subtotal = parseFloat(o.total || "0") - parseFloat(o.total_tax || "0") - parseFloat(o.shipping_total || "0") + parseFloat(o.discount_total || "0");

  return (
    <div style={{ background: C.bg, minHeight: "100%" }}>
      <div style={{ padding: 24, maxWidth: 1120, margin: "0 auto" }} className="space-y-5">

        {/* ── Header ── */}
        <div>
          <Link href="/wc-orders" className="inline-flex items-center gap-1.5 font-medium mb-3" style={{ color: C.slate, fontSize: 14, minHeight: 32 }}>
            <ArrowLeft size={15} /> Back to Orders
          </Link>
          <div className="flex items-start justify-between gap-4 flex-wrap">
            <div>
              <h1 className="font-bold flex items-center gap-3 flex-wrap" style={{ color: C.ink, fontSize: 26 }}>
                Order #{row.number}
                <span className="rounded-full font-semibold" style={{ background: badge.bg, color: badge.color, fontSize: 14, padding: "5px 12px" }}>
                  {badge.label}
                </span>
              </h1>
              <p className="mt-1.5" style={{ color: C.slate, fontSize: 15 }}>
                {group ? mergedName(group, row.customerName) : row.customerName}{row.customerId ? ` · Customer #${row.customerId}` : ""} · Registered {row.dateLabel}
              </p>
              {group && (
                <p className="mt-2 rounded-lg px-3 py-2" style={{ background: "#F4F4F5", color: "#18181B", fontSize: 13.5, maxWidth: 760 }}>
                  🔗 Includes order{group.parts.length > 1 ? "s" : ""} {group.parts.map((n) => `#${n}`).join(", ")}. {group.summary}
                </p>
              )}
            </div>
          </div>
        </div>

        {/* ── Financial summary ── */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <Stat label="Order total" value={fmt(orderTotal)} sub="CAD" />
          <Stat label="Amount paid" value={fmt(paid)} sub={`${progressPct}% of total`} color="#168064" />
          <Stat label="Remaining balance" value={fmt(remaining)} color={remaining > 0 ? C.ink : "#168064"} sub={hasPlan ? `${paidCount} of ${insts.length} installments paid` : "Paid in full"} />
          <Stat label="Next payment" value={nextDue ? fmt(nextDue.amount) : "—"} sub={nextDue ? `Due ${fmtDate(nextDue.dueDate)}` : "Nothing scheduled"} color={C.ink} />
        </div>

        {/* ── Tax, shipping & coupon ── */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <Stat label="Total tax" value={fmt(facts.totalTax)} sub={facts.taxLabel || (facts.rate != null ? `${Math.round(facts.rate * 1000) / 10}% sales tax` : "Sales tax")} />
          <Stat label="Shipping" value={fmt(facts.shipping)} sub={facts.shipping > 0 ? "Before tax" : "No shipping"} />
          <Stat label="Coupon code" value={couponText(facts)} sub={facts.discount > 0 ? `Discount ${fmt(facts.discount)}` : "No discount"} />
          <Stat label="Tax paid so far" value={fmt(insts.filter((i) => i.status === "paid").reduce((t, i) => t + (i.tax || 0), 0) || (hasPlan ? 0 : facts.totalTax))} sub="Inside payments received" />
        </div>

        {/* progress bar */}
        {orderTotal > 0 && (
          <div className="rounded-xl bg-white p-4" style={{ border: `1px solid ${C.cardBorder}` }}>
            <div className="flex items-center justify-between mb-2">
              <span className="font-medium" style={{ color: C.slate, fontSize: 13 }}>Payment progress</span>
              <span className="font-semibold" style={{ color: C.ink, fontSize: 13 }}>{fmt(paid)} <span style={{ color: C.slate, fontWeight: 400 }}>of {fmt(orderTotal)} CAD</span></span>
            </div>
            <div className="h-2.5 rounded-full overflow-hidden" style={{ background: "#F0EEEA" }} role="progressbar" aria-valuenow={progressPct} aria-valuemin={0} aria-valuemax={100} aria-label="Payment progress">
              <div className="h-full rounded-full" style={{ width: `${progressPct}%`, background: progressPct === 100 ? "#12B76A" : C.blue }} />
            </div>
          </div>
        )}

        {/* ── Student + Billing ── */}
        <div className="grid lg:grid-cols-2 gap-5">
          <Card title="Student Information" icon={User}>
            <div className="px-5 py-4 space-y-3">
              <div>
                <p className="font-semibold" style={{ color: C.ink, fontSize: 16 }}>{group?.student || row.customerName}</p>
                {group?.payer
                  ? <p style={{ color: C.slate, fontSize: 13 }}>Paid by {group.payer}{row.customerId ? ` · Customer ID #${row.customerId}` : ""}</p>
                  : row.customerId ? <p style={{ color: C.slate, fontSize: 13 }}>Customer ID #{row.customerId}</p> : null}
              </div>
              <div className="space-y-2">
                {[...new Set([group?.studentEmail, b.email].filter(Boolean) as string[])].map((em) => (
                  <a key={em} href={`mailto:${em}`} className="flex items-center gap-2 font-medium" style={{ color: C.blue, fontSize: 14, minHeight: 32 }}>
                    <Mail size={15} aria-hidden="true" /> {em}
                  </a>
                ))}
                {[...new Set([group?.studentPhone, b.phone].filter(Boolean) as string[])].map((ph) => (
                  <a key={ph} href={`tel:${ph}`} className="flex items-center gap-2 font-medium" style={{ color: C.blue, fontSize: 14, minHeight: 32 }}>
                    <Phone size={15} aria-hidden="true" /> {ph}
                  </a>
                ))}
                {!b.email && !group?.studentEmail && <span style={{ color: C.slate }}>—</span>}
              </div>
              <OnBehalfNote className="mt-1" />
            </div>
          </Card>

          <Card title="Billing & Contact" icon={Receipt}>
            <div className="px-5 py-4" style={{ color: C.ink, fontSize: 14, lineHeight: 1.7 }}>
              {b.first_name} {b.last_name}<br />
              {b.address_1 || "—"}{b.address_2 ? `, ${b.address_2}` : ""}<br />
              {[b.city, b.state, b.postcode].filter(Boolean).join(" ")}<br />
              {b.country}
              <div className="mt-3 pt-3" style={{ borderTop: `1px solid ${C.line}` }}>
                <span style={{ color: C.slate, fontSize: 13 }}>Payment method: </span>
                <span style={{ color: C.ink, fontSize: 13 }}>{o.payment_method_title || o.payment_method || "—"}</span>
              </div>
            </div>
          </Card>
        </div>

        {/* ── Courses & pricing ── */}
        <Card title="Courses & Pricing" icon={GraduationCap}>
          <div className="overflow-x-auto">
            <table className="w-full" style={{ borderCollapse: "collapse", fontSize: 14 }}>
              <thead>
                <tr style={{ background: "#FBFAF8" }}>
                  <th className="text-left font-semibold px-5 py-3" style={{ color: C.slate }}>Course / Program</th>
                  <th className="text-center font-semibold px-3 py-3" style={{ color: C.slate }}>Qty</th>
                  <th className="text-right font-semibold px-5 py-3" style={{ color: C.slate }}>Total</th>
                </tr>
              </thead>
              <tbody>
                {(o.line_items || []).map((li: any, i: number) => (
                  <tr key={i} style={{ borderTop: `1px solid ${C.line}` }}>
                    <td className="px-5 py-3" style={{ color: C.ink }}>{li.name}</td>
                    <td className="text-center px-3 py-3" style={{ color: C.slate }}>{li.quantity}</td>
                    <td className="text-right px-5 py-3 font-medium" style={{ color: C.ink }}>{fmt(parseFloat(li.total || "0"))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex justify-end px-5 py-4" style={{ borderTop: `1px solid ${C.line}` }}>
            <dl className="w-full" style={{ maxWidth: 340, fontSize: 14 }}>
              <Row k="Subtotal" v={fmt(subtotal)} />
              {parseFloat(o.discount_total || "0") > 0 && <Row k={facts.coupons.length ? `Discount (${facts.coupons.join(", ")})` : "Discount"} v={`− ${fmt(parseFloat(o.discount_total))}`} />}
              {facts.coupons.length > 0 && parseFloat(o.discount_total || "0") <= 0 && <Row k="Coupon code" v={facts.coupons.join(", ")} />}
              {parseFloat(o.shipping_total || "0") > 0 && <Row k="Shipping" v={fmt(parseFloat(o.shipping_total))} />}
              <Row k={facts.taxLabel ? `Tax · ${facts.taxLabel}` : "Tax"} v={fmt(corr?.tax ? facts.totalTax : parseFloat(o.total_tax || "0"))} />
              <Row k="Order total" v={fmt(corr?.total ?? parseFloat(o.total || "0"))} bold />
              <Row k="Payments received" v={fmt(paid)} color="#168064" />
              <Row k="Remaining balance" v={fmt(remaining)} bold color={remaining > 0 ? C.ink : "#168064"} />
            </dl>
          </div>
        </Card>

        {corr && (
          <p className="rounded-lg px-4 py-3" style={{ background: "#F4F4F5", color: "#18181B", fontSize: 13.5, border: "1px solid #E4E4E7" }}>
            ✔ {corr.note}
          </p>
        )}

        <OrderNotes notes={notes} />

        {/* ── Payments at a glance: one line per payment, matched to Stripe ── */}
        {glance.length > 0 && (
          <Card
            title="Payments at a glance"
            icon={Wallet}
            right={<span className="font-medium" style={{ color: C.slate, fontSize: 13 }}>{gPaid.length} of {glance.length} paid · {fmt(gLeft)} left</span>}
          >
            <PaymentsGlanceTable rows={glance} />
            <p className="px-5 py-3" style={{ color: C.slate, fontSize: 12.5, borderTop: `1px solid ${C.line}` }}>
              Paid {fmt(gPaid.reduce((a, g) => a + g.amount, 0))} of {fmt(glance.reduce((a, g) => a + (g.status === "Cancelled" ? 0 : g.amount), 0))} · {fmt(gLeft)} left. Paid times come from the matching Stripe charge; “declined attempts” are failed Stripe charges for the same amount in the 2 days before it.
            </p>
          </Card>
        )}

        {/* ── Installment schedule ── */}
        {hasPlan && (
          <Card
            title="Installment Schedule"
            icon={CalendarClock}
            right={<span className="font-medium" style={{ color: C.slate, fontSize: 13 }}>{paidCount} of {insts.length} paid{planSource ? ` · from ${planSource}` : ""}</span>}
          >
            <div className="overflow-x-auto">
              <table className="w-full" style={{ borderCollapse: "collapse", fontSize: 14 }}>
                <thead>
                  <tr style={{ background: "#FBFAF8" }}>
                    <th className="text-left font-semibold px-5 py-3" style={{ color: C.slate }}>Installment</th>
                    <th className="text-left font-semibold px-3 py-3" style={{ color: C.slate }}>Due date</th>
                    <th className="text-right font-semibold px-3 py-3" style={{ color: C.slate }}>Amount due</th>
                    {hasTax && <th className="text-right font-semibold px-3 py-3" style={{ color: C.slate }}>Tax in payment</th>}
                    <th className="text-right font-semibold px-3 py-3" style={{ color: C.slate }}>Paid</th>
                    <th className="text-right font-semibold px-3 py-3" style={{ color: C.slate }}>Remaining</th>
                    <th className="text-left font-semibold px-3 py-3" style={{ color: C.slate }}>Status</th>
                    <th className="text-left font-semibold px-3 py-3" style={{ color: C.slate }}>Paid on</th>
                    <th className="text-right font-semibold px-5 py-3" style={{ color: C.slate }}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {insts.map((inst) => {
                    const ds = deriveStatus(inst, today);
                    const ap = amountPaidOf(inst);
                    const rem = remainingOf(inst);
                    const label = inst.label || (inst.kind === "deposit" ? "Deposit" : `Installment ${inst.sequence} of ${insts.length}`);
                    const canSend = (inst.status === "pending" || inst.status === "failed");
                    return (
                      <tr key={inst.sequence} style={{ borderTop: `1px solid ${C.line}` }}>
                        <td className="px-5 py-3.5" style={{ color: C.ink }}>
                          <span className="font-medium">{label}</span>
                        </td>
                        <td className="px-3 py-3.5" style={{ color: C.slate }}>{fmtDate(inst.dueDate)}</td>
                        <td className="text-right px-3 py-3.5 font-medium" style={{ color: C.ink }}>{fmt(inst.amount)}</td>
                        {hasTax && <td className="text-right px-3 py-3.5" style={{ color: C.slate }}>{inst.tax != null ? fmt(inst.tax) : "—"}</td>}
                        <td className="text-right px-3 py-3.5" style={{ color: ap > 0 ? "#168064" : C.slate }}>{ap > 0 ? fmt(ap) : "—"}</td>
                        <td className="text-right px-3 py-3.5" style={{ color: rem > 0 ? C.ink : C.slate }}>{rem > 0 ? fmt(rem) : "—"}</td>
                        <td className="px-3 py-3.5"><StatusChip status={ds} /></td>
                        <td className="px-3 py-3.5" style={{ color: C.slate }}>{inst.paidAt ? fmtDate(inst.paidAt) : "—"}</td>
                        <td className="text-right px-5 py-3.5">
                          {inst.status === "paid" ? (
                            <span style={{ color: C.slate, fontSize: 13 }}>—</span>
                          ) : canSend && inst.paymentLinkUrl ? (
                            <SendLinkDialog
                              orderNumber={row.number}
                              sequence={inst.sequence}
                              instLabel={label}
                              amountLabel={fmt(inst.amount)}
                              dueLabel={fmtDate(inst.dueDate)}
                              email={b.email || ""}
                              customerName={row.customerName}
                              course={courseName}
                              url={inst.paymentLinkUrl}
                            />
                          ) : canSend && planSource === "WooCommerce" ? (
                            <span style={{ color: C.slate, fontSize: 13 }}>Auto-charge</span>
                          ) : canSend ? (
                            <span style={{ color: C.slate, fontSize: 13 }}>No link yet</span>
                          ) : (
                            <span style={{ color: C.slate, fontSize: 13 }}>—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {planSource === "WooCommerce" ? (
              <p className="px-5 py-3" style={{ color: C.slate, fontSize: 12.5, borderTop: `1px solid ${C.line}` }}>
                Schedule read live from WooCommerce (Deposits &amp; Part-Payments). Each amount is the gross payment including tax; the plugin collects each scheduled payment automatically on its due date.
                {` Total tax: ${fmt(totalTax)} · Shipping: ${fmt(facts.shipping)} · Coupon: ${couponText(facts)}.`}
              </p>
            ) : (
              <p className="px-5 py-3" style={{ color: C.slate, fontSize: 12.5, borderTop: `1px solid ${C.line}` }}>
                Total tax: {fmt(totalTax)} · Shipping: {fmt(facts.shipping)} · Coupon: {couponText(facts)}. “Tax in payment” is the sales tax included in each payment.{" "}
                Payment links shown here were generated through the authorized Stripe flow. “Copy link” / “Open” never charge a card or mark anything paid — status updates only when Stripe confirms the payment.
              </p>
            )}
          </Card>
        )}

        {/* ── Live Stripe reconciliation ── */}
        <Card
          title="Payment History — Stripe (live)"
          icon={CreditCard}
          right={
            <span className="rounded-full font-semibold" style={reconciled
              ? { background: "#EAF6F0", color: "#168064", padding: "4px 10px", fontSize: 12.5 }
              : { background: "#FCF3E1", color: "#9A681C", padding: "4px 10px", fontSize: 12.5 }}>
              {reconciled ? "✓ Reconciled with dashboard" : "⚠ Mismatch — review"}
            </span>
          }
        >
          <div className="grid grid-cols-3 gap-4 px-5 py-4" style={{ background: "#FBFAF8", borderBottom: `1px solid ${C.line}` }}>
            <div><p style={{ color: C.slate, fontSize: 12.5 }}>Dashboard — paid</p><p className="font-bold" style={{ color: C.ink, fontSize: 16 }}>{fmt(paid)} CAD</p></div>
            <div><p style={{ color: C.slate, fontSize: 12.5 }}>Stripe — collected</p><p className="font-bold" style={{ color: "#635BFF", fontSize: 16 }}>{fmt(stripeCollected)} CAD</p></div>
            <div><p style={{ color: C.slate, fontSize: 12.5 }}>Difference</p><p className="font-bold" style={{ color: reconciled ? "#168064" : "#A83246", fontSize: 16 }}>{fmt(stripeCollected - paid)} CAD</p></div>
          </div>
          {stripeCharges.length === 0 ? (
            <p className="px-5 py-6 text-center" style={{ color: C.slate, fontSize: 13.5 }}>
              No Stripe charges found for {b.email || "this customer"}. Payments may have been collected under a different email, or Stripe access isn’t configured for this environment.
            </p>
          ) : (
            <div>
              {stripeCharges.map((c) => (
                <div key={c.id} className="flex items-start justify-between gap-4 px-5 py-3.5" style={{ borderTop: `1px solid ${C.line}` }}>
                  <div className="flex items-start gap-3">
                    <span className="mt-0.5">
                      {c.refunded ? <RotateCcw size={16} style={{ color: "#5925DC" }} /> : c.paid ? <CheckCircle2 size={16} style={{ color: "#168064" }} /> : <Clock size={16} style={{ color: "#9A681C" }} />}
                    </span>
                    <div>
                      <p className="font-medium" style={{ color: C.ink, fontSize: 14 }}>{c.card}</p>
                      <p style={{ color: C.slate, fontSize: 12.5 }}>
                        Stripe · {fmtDate(c.created)}{c.description ? ` · ${c.description}` : ""}
                      </p>
                      {c.receiptUrl && (
                        <a href={c.receiptUrl} target="_blank" rel="noopener" className="font-semibold inline-flex items-center gap-1" style={{ color: "#635BFF", fontSize: 13 }}>
                          View receipt <ExternalLink size={12} />
                        </a>
                      )}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="font-semibold" style={{ color: C.ink, fontSize: 15 }}>{fmt(c.amount)} {c.currency}</p>
                    {paymentTax(c.amount, facts) != null && (
                      <p style={{ color: C.slate, fontSize: 12.5 }}>incl. {fmt(paymentTax(c.amount, facts)!)} tax</p>
                    )}
                    <span className="rounded-full font-semibold" style={c.refunded
                      ? { background: "#F4F3FF", color: "#5925DC", padding: "3px 9px", fontSize: 12 }
                      : c.paid ? { background: "#EAF6F0", color: "#168064", padding: "3px 9px", fontSize: 12 }
                      : { background: "#FCF3E1", color: "#9A681C", padding: "3px 9px", fontSize: 12 }}>
                      {c.refunded ? "Refunded" : c.paid ? "Paid" : c.status}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <p style={{ color: C.slate, fontSize: 12.5 }}>
          Order facts are read live from WooCommerce; the installment schedule is read from the ConfiDentist database; Stripe figures are read live. This page performs no store-changing or card-charging actions.
        </p>
      </div>
    </div>
  );
}

function Row({ k, v, bold, color }: { k: string; v: string; bold?: boolean; color?: string }) {
  return (
    <div className="flex items-center justify-between py-1.5" style={{ borderTop: k === "Order total" ? `1px solid ${C.line}` : undefined }}>
      <dt style={{ color: C.slate, fontWeight: bold ? 600 : 400 }}>{k}</dt>
      <dd style={{ color: color || C.ink, fontWeight: bold ? 700 : 500, margin: 0 }}>{v}</dd>
    </div>
  );
}
