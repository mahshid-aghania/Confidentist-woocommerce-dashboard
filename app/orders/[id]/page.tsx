import { notFound } from "next/navigation";
import OnBehalfNote from "@/components/OnBehalfNote";
import Link from "next/link";
import {
  ArrowLeft, CheckCircle2, XCircle, Clock, AlertTriangle,
  CreditCard, MapPin, Receipt, User, Phone, Mail,
} from "lucide-react";
import { type Transaction, type Order } from "@/lib/data";
import { getOrderById, getNotesByOrderNumbers, getInstallmentDetailByOrderNumber } from "@/lib/db";
import { chargesByEmail, type StripeCharge } from "@/lib/stripe";
import { buildGlance, fromInstallmentRows, singlePayment, torontoToday } from "@/lib/payments-glance";
import PaymentsGlanceTable from "@/components/PaymentsGlanceTable";
import { Wallet } from "lucide-react";
import OrderNotes from "@/components/OrderNotes";
import LateNotes from "@/components/LateNotes";
import { couponText } from "@/lib/order-tax";

// ── helpers ───────────────────────────────────────────────────────────────────

function fmt(amount: number) {
  const abs = Math.abs(amount);
  return (amount < 0 ? "−" : "") + "$" + abs.toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function TxnStatusIcon({ status }: { status: Transaction["status"] }) {
  if (status === "success") return <CheckCircle2 size={14} style={{ color: "#168064" }} />;
  if (status === "failed")  return <XCircle      size={14} style={{ color: "#A83246" }} />;
  return                          <Clock         size={14} style={{ color: "#9A681C" }} />;
}

function TxnStatusBadge({ status }: { status: Transaction["status"] }) {
  const styles = {
    success: { bg: "#EAF6F0", color: "#168064", label: "Success" },
    failed:  { bg: "#FCEDF0", color: "#A83246", label: "Failed"  },
    pending: { bg: "#FCF3E1", color: "#9A681C", label: "Pending" },
  }[status];
  return (
    <span className="text-xs font-semibold px-2 py-0.5 rounded-full" style={{ background: styles.bg, color: styles.color }}>
      {styles.label}
    </span>
  );
}

function AddressCard({ title, address }: { title: string; address: NonNullable<Order["billingAddress"]> }) {
  return (
    <div className="space-y-1.5">
      <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide flex items-center gap-1.5">
        <MapPin size={12} /> {title}
      </p>
      <p className="text-sm font-medium text-slate-800">{address.name}</p>
      <p className="text-xs text-slate-500 leading-relaxed">
        {address.line1}{address.line2 ? `, ${address.line2}` : ""}<br />
        {address.city}, {address.province} {address.postal}<br />
        {address.country}
      </p>
      <p className="text-xs text-slate-500">{address.phone}</p>
    </div>
  );
}

// ── page ─────────────────────────────────────────────────────────────────────

export default async function OrderDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const order = await getOrderById(id);
  if (!order) notFound();

  const orderNo = order.orderId.replace(/^#/, "");
  const notes = (await getNotesByOrderNumbers([orderNo]).catch(() => ({} as Awaited<ReturnType<typeof getNotesByOrderNumbers>>)))[orderNo] || [];

  // Payments at a glance: the order's payments from the dashboard DB, matched to Stripe.
  const detail = await getInstallmentDetailByOrderNumber(orderNo).catch(() => null);
  const planInsts = detail ? fromInstallmentRows(detail.installments, orderNo) : [];
  // Every order gets the table: an order paid in one go is a single "Full payment" line.
  const glanceInsts = planInsts.length ? planInsts : [singlePayment({
    total: order.amount,
    status: order.status,
    createdAt: detail?.dateCreated ?? null,
    paidAt: order.paidAmount >= order.amount - 0.01 && order.amount > 0 ? (detail?.dateCreated ?? null) : null,
  })];
  const glanceCharges: StripeCharge[] = glanceInsts.length && order.email
    ? await chargesByEmail(order.email, detail?.dateCreated).catch(() => [] as StripeCharge[])
    : [];
  const glance = glanceInsts.length ? buildGlance(glanceInsts, glanceCharges, torontoToday()) : [];
  const glancePaid = glance.filter((g) => g.status === "Paid");
  const glanceLeft = glance.filter((g) => g.status !== "Paid" && g.status !== "Cancelled" && g.status !== "Refunded").reduce((a, g) => a + g.amount, 0);

  const plan = order.installmentPlan;
  const hasPending  = order.transactions.some(t => t.status === "pending");
  const hasFailed   = order.transactions.some(t => t.status === "failed");
  const isOverdue   = (plan?.overdueDays ?? 0) > 0;

  const remainingAmount = order.amount - order.paidAmount;
  const progressPct = order.amount > 0 ? Math.round((order.paidAmount / order.amount) * 100) : 0;

  const orderStatusStyle: Record<string, { bg: string; color: string; label: string }> = {
    completed:  { bg: "#EAF6F0", color: "#168064", label: "Completed"  },
    processing: { bg: "#DBEAFE", color: "#18181B", label: "Processing" },
    refunded:   { bg: "#FCEDF0", color: "#A83246", label: "Refunded"   },
    pending:    { bg: "#FCF3E1", color: "#9A681C", label: "Pending"    },
  };
  const st = orderStatusStyle[order.status];

  return (
    <div className="space-y-6 max-w-5xl">
      {/* Back + hero header */}
      <Link
        href="/wc-orders"
        className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-800 transition-colors"
      >
        <ArrowLeft size={13} /> Back to Orders
      </Link>

      <div
        className="fade-up relative overflow-hidden rounded-2xl p-6 text-white"
        style={{
          background: "radial-gradient(80% 120% at 100% 0%, rgba(113,113,122,0.55) 0%, rgba(113,113,122,0) 60%), linear-gradient(135deg, #09090B 0%, #18181B 55%, #3F3F46 100%)",
          boxShadow: "0 18px 40px -18px rgba(9,9,11,0.55)",
        }}
      >
        <div className="absolute -right-16 -bottom-24 w-72 h-72 rounded-full" style={{ background: "rgba(255,255,255,0.04)" }} />
        <div className="relative flex items-start justify-between gap-6 flex-wrap">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <span className="text-xs font-semibold uppercase tracking-[0.14em] px-2.5 py-1 rounded-full" style={{ background: "rgba(255,255,255,0.10)", color: "#D4D4D8" }}>
                Order {order.orderId}
              </span>
              <span className="text-xs font-semibold px-2.5 py-1 rounded-full" style={{ background: st.bg, color: st.color }}>
                {st.label}
              </span>
            </div>
            <h1 className="mt-3 text-2xl font-bold tracking-tight truncate">{order.student}</h1>
            <p className="mt-1 text-sm" style={{ color: "#D4D4D8" }}>
              {order.productName || order.course} · placed {order.date}
            </p>

            {/* Alert badges */}
            <div className="mt-3 flex flex-wrap gap-2">
              {isOverdue && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold" style={{ background: "rgba(220,38,38,0.22)", color: "#F2D3D9", boxShadow: "inset 0 0 0 1px rgba(254,202,202,0.35)" }}>
                  <AlertTriangle size={12} /> {plan!.overdueDays} day{plan!.overdueDays !== 1 ? "s" : ""} overdue
                </span>
              )}
              {hasPending && !isOverdue && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold" style={{ background: "rgba(245,158,11,0.18)", color: "#FDE68A", boxShadow: "inset 0 0 0 1px rgba(253,230,138,0.3)" }}>
                  <Clock size={12} /> {plan?.nextDueDate ? `Next payment ${plan.nextDueDate}` : "Payment pending"}
                </span>
              )}
              {hasFailed && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold" style={{ background: "rgba(220,38,38,0.22)", color: "#F2D3D9", boxShadow: "inset 0 0 0 1px rgba(254,202,202,0.35)" }}>
                  <XCircle size={12} /> Failed payment
                </span>
              )}
            </div>
          </div>

          <div className="text-right shrink-0">
            <p className="text-3xl font-bold tracking-tight">{fmt(order.paidAmount)}</p>
            <p className="text-xs mt-0.5" style={{ color: "#D4D4D8" }}>paid of {fmt(order.amount)} CAD</p>
            <div className="mt-3 w-56 h-2 rounded-full overflow-hidden ml-auto" style={{ background: "rgba(255,255,255,0.14)" }}>
              <div className="h-full rounded-full" style={{ width: `${progressPct}%`, background: progressPct >= 100 ? "linear-gradient(90deg,#22C55E,#4ADE80)" : isOverdue ? "linear-gradient(90deg,#EF4444,#F87171)" : "linear-gradient(90deg,#34D399,#6EE7B7)" }} />
            </div>
            <p className="text-xs mt-1.5" style={{ color: remainingAmount > 0.005 ? "#F4F4F5" : "#86EFAC" }}>
              {remainingAmount > 0.005 ? `${fmt(remainingAmount)} to go · ${progressPct}%` : "✓ Paid in full"}
            </p>
          </div>
        </div>
      </div>

      {/* Top row: Payment summary + Customer */}
      <div className="grid lg:grid-cols-3 gap-4">

        {/* Payment Summary */}
        <div className="lg:col-span-2 bg-white rounded-2xl p-5 border space-y-4 fade-up" style={{ borderColor: "#E7E5E1", boxShadow: "0 1px 2px rgba(9,9,11,0.04), 0 8px 24px -16px rgba(9,9,11,0.18)" }}>
          <h2 className="text-sm font-semibold text-slate-700 flex items-center gap-2">
            <Receipt size={15} style={{ color: "#18181B" }} /> Payment Summary
          </h2>

          {/* Type + method row */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
            <div>
              <p className="text-xs text-slate-400 mb-1">Payment Type</p>
              <p className="text-sm font-semibold text-slate-800 capitalize">
                {order.paymentType === "partial" ? "Partial Payment" : "Full Payment"}
              </p>
            </div>
            {plan && (
              <div>
                <p className="text-xs text-slate-400 mb-1">Payment Method</p>
                <p className="text-sm font-semibold text-slate-800 capitalize">
                  {plan.method === "installment" ? "Equal Installments" : "Deposit + Balance"}
                </p>
              </div>
            )}
            <div>
              <p className="text-xs text-slate-400 mb-1">Course(s)</p>
              <p className="text-sm font-semibold text-slate-800">{order.productName || order.course}</p>
              {order.variation && order.variation !== "Standard" && (
                <span className="inline-block mt-1 text-xs font-semibold px-2 py-0.5 rounded-full" style={{ background: "#F4F4F5", color: "#18181B" }}>
                  {order.variation}
                </span>
              )}
            </div>
          </div>

          {/* Tax, shipping & coupon */}
          {order.taxFacts && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 rounded-lg p-3" style={{ background: "#FAF9F6", border: "1px solid #E7E5E1" }}>
              <div>
                <p className="text-xs text-slate-400 mb-1">Total Tax</p>
                <p className="text-sm font-semibold text-slate-800">{fmt(order.taxFacts.totalTax)}</p>
                {order.taxFacts.taxLabel && <p className="text-xs text-slate-400">{order.taxFacts.taxLabel}</p>}
              </div>
              <div>
                <p className="text-xs text-slate-400 mb-1">Shipping</p>
                <p className="text-sm font-semibold text-slate-800">{fmt(order.taxFacts.shipping)}</p>
              </div>
              <div>
                <p className="text-xs text-slate-400 mb-1">Coupon Code</p>
                <p className="text-sm font-semibold text-slate-800 break-words">{couponText(order.taxFacts)}</p>
                {order.taxFacts.discount > 0 && <p className="text-xs text-slate-400">−{fmt(order.taxFacts.discount)} discount</p>}
              </div>
              <div>
                <p className="text-xs text-slate-400 mb-1">Tax Paid So Far</p>
                <p className="text-sm font-semibold" style={{ color: "#168064" }}>
                  {fmt(order.transactions.filter((t) => t.status === "success").reduce((a, t) => a + (t.tax || 0), 0))}
                </p>
              </div>
            </div>
          )}

          {/* Amount progress */}
          <div className="pt-1">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-xs text-slate-500">Amount Paid</span>
              <span className="text-xs font-semibold text-slate-700">
                {fmt(order.paidAmount)} <span className="font-normal text-slate-400">/ {fmt(order.amount)} CAD</span>
              </span>
            </div>
            <div className="h-2 rounded-full overflow-hidden" style={{ background: "#F2F0EC" }}>
              <div
                className="h-full rounded-full"
                style={{
                  width: `${progressPct}%`,
                  background: progressPct === 100 ? "#168064" : isOverdue ? "#A83246" : "#3F3F46",
                }}
              />
            </div>
            <div className="flex justify-between mt-1">
              <span className="text-xs text-slate-400">{progressPct}% paid</span>
              {remainingAmount > 0 && (
                <span className="text-xs font-medium" style={{ color: isOverdue ? "#A83246" : "#68707E" }}>
                  {fmt(remainingAmount)} remaining
                </span>
              )}
            </div>
          </div>

          {/* Installment plan detail */}
          {plan && (
            <div className="rounded-lg p-4 space-y-3" style={{ background: isOverdue ? "#FDF5F6" : "#FAF9F6", border: `1px solid ${isOverdue ? "#F2D3D9" : "#E7E5E1"}` }}>
              <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: isOverdue ? "#7E2435" : "#4C525C" }}>
                Installment Plan
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <p className="text-xs text-slate-400">Total Installments</p>
                  <p className="text-sm font-bold text-slate-800">{plan.totalInstallments}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-400">Paid</p>
                  <p className="text-sm font-bold" style={{ color: "#168064" }}>{plan.paidInstallments}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-400">Remaining</p>
                  <p className="text-sm font-bold" style={{ color: isOverdue ? "#A83246" : "#18181B" }}>
                    {plan.totalInstallments - plan.paidInstallments}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-400">Per Installment</p>
                  <p className="text-sm font-bold text-slate-800">{fmt(plan.installmentAmount)}</p>
                </div>
              </div>

              {/* Installment timeline dots */}
              <div className="flex items-center gap-1.5 flex-wrap pt-1">
                {Array.from({ length: plan.totalInstallments }).map((_, i) => {
                  const paid    = i < plan.paidInstallments;
                  const overdue = !paid && plan.overdueDays > 0 && i === plan.paidInstallments;
                  return (
                    <div
                      key={i}
                      className="flex items-center gap-1.5"
                    >
                      <div
                        className="w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold text-white"
                        style={{
                          background: paid ? "linear-gradient(135deg,#22C55E,#168064)" : overdue ? "linear-gradient(135deg,#F87171,#A83246)" : "#CFCBC3",
                          boxShadow: paid ? "0 0 0 3px #EAF6F0" : overdue ? "0 0 0 3px #FCEDF0" : "none",
                        }}
                        title={paid ? `Paid` : overdue ? `Overdue ${plan.overdueDays}d` : "Upcoming"}
                      >
                        {i + 1}
                      </div>
                      {i < plan.totalInstallments - 1 && (
                        <div className="w-6 h-0.5" style={{ background: paid ? "#168064" : "#E7E5E1" }} />
                      )}
                    </div>
                  );
                })}
                <span className="text-xs text-slate-500 ml-2">
                  {plan.nextDueDate && !isOverdue ? `Next due: ${plan.nextDueDate}` : ""}
                  {isOverdue ? `⚠ Overdue by ${plan.overdueDays} day${plan.overdueDays !== 1 ? "s" : ""}` : ""}
                </span>
              </div>

              {/* Overdue: follow-up notes (Shirin / Shiva) right in the red area */}
              {isOverdue && (
                <div className="pt-3 mt-1" style={{ borderTop: "1px solid #F2D3D9" }}>
                  <p className="text-xs font-semibold uppercase tracking-wide mb-1" style={{ color: "#7E2435" }}>Follow-up notes</p>
                  <LateNotes
                    orderNumbers={[orderNo]}
                    notes={notes.filter((n) => !/^claude/i.test(n.author || "")).map((n) => ({ ...n, orderNumber: orderNo }))}
                    alwaysOpen
                  />
                </div>
              )}
            </div>
          )}
        </div>

        {/* Customer info */}
        <div className="bg-white rounded-2xl p-5 border space-y-4 fade-up" style={{ borderColor: "#E7E5E1", boxShadow: "0 1px 2px rgba(9,9,11,0.04), 0 8px 24px -16px rgba(9,9,11,0.18)" }}>
          <h2 className="text-sm font-semibold text-slate-700 flex items-center gap-2">
            <User size={15} style={{ color: "#18181B" }} /> Customer
          </h2>
          <div>
            <p className="text-sm font-semibold text-slate-800">{order.student}</p>
            <div className="mt-2 space-y-1.5">
              <a href={`mailto:${order.email}`} className="flex items-center gap-2 text-xs text-slate-500 hover:text-slate-700">
                <Mail size={12} /> {order.email}
              </a>
              <a href={`tel:${order.phone}`} className="flex items-center gap-2 text-xs text-slate-500 hover:text-slate-700">
                <Phone size={12} /> {order.phone}
              </a>
            </div>
          </div>
          <OnBehalfNote participant={order.registeredFor} />
          <hr style={{ borderColor: "#F2F0EC" }} />
          <AddressCard title="Billing Address" address={order.billingAddress} />
          {order.shippingAddress && (
            <>
              <hr style={{ borderColor: "#F2F0EC" }} />
              <AddressCard title="Shipping Address" address={order.shippingAddress} />
            </>
          )}
          {!order.shippingAddress && (
            <p className="text-xs text-slate-400 italic">Shipping = Billing address</p>
          )}
        </div>
      </div>

      {order.correctionNote && (
        <div className="rounded-xl px-4 py-3 text-sm" style={{ background: "#F4F4F5", color: "#18181B", border: "1px solid #E4E4E7" }}>
          ✔ {order.correctionNote}
        </div>
      )}

      <OrderNotes notes={notes} />

      {/* Payments at a glance */}
      {glance.length > 0 && (
        <div className="bg-white rounded-2xl border overflow-hidden fade-up" style={{ borderColor: "#E7E5E1", boxShadow: "0 1px 2px rgba(9,9,11,0.04), 0 8px 24px -16px rgba(9,9,11,0.18)" }}>
          <div className="px-5 py-4 border-b flex items-center gap-2" style={{ borderColor: "#F2F0EC" }}>
            <Wallet size={15} style={{ color: "#18181B" }} />
            <h2 className="text-sm font-semibold text-slate-700">Payments at a glance</h2>
            <span className="ml-auto text-xs font-medium text-slate-500">
              {glancePaid.length} of {glance.length} paid · {fmt(glanceLeft)} left
            </span>
          </div>
          <PaymentsGlanceTable rows={glance} />
        </div>
      )}

      {/* Transaction history */}
      <div className="bg-white rounded-2xl border overflow-hidden fade-up" style={{ borderColor: "#E7E5E1", boxShadow: "0 1px 2px rgba(9,9,11,0.04), 0 8px 24px -16px rgba(9,9,11,0.18)" }}>
        <div className="px-5 py-4 border-b flex items-center gap-2" style={{ borderColor: "#F2F0EC" }}>
          <CreditCard size={15} style={{ color: "#18181B" }} />
          <h2 className="text-sm font-semibold text-slate-700">Transaction History</h2>
          <span className="text-xs text-slate-400 ml-auto">{order.transactions.length} transaction{order.transactions.length !== 1 ? "s" : ""}</span>
        </div>

        <div className="divide-y divide-slate-100">
          {order.transactions.map((txn) => (
            <div key={txn.id} className="px-5 py-4 flex items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="mt-0.5">
                  <TxnStatusIcon status={txn.status} />
                </div>
                <div>
                  <p className="text-xs font-medium text-slate-700">{txn.method}</p>
                  <p className="text-xs text-slate-400 mt-0.5">{txn.gateway} · {txn.date}</p>
                  {txn.note && (
                    <p className="text-xs mt-1" style={{ color: txn.status === "failed" ? "#A83246" : txn.status === "pending" ? "#9A681C" : "#68707E" }}>
                      {txn.note}
                    </p>
                  )}
                </div>
              </div>
              <div className="text-right shrink-0">
                <p className="text-sm font-semibold" style={{ color: txn.amount < 0 ? "#A83246" : "#18181B" }}>
                  {fmt(txn.amount)} CAD
                </p>
                {txn.tax != null && (
                  <p className="text-xs text-slate-500 mt-0.5">incl. {fmt(txn.tax)} tax</p>
                )}
                <div className="mt-1">
                  <TxnStatusBadge status={txn.status} />
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
