import { notFound } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft, CheckCircle2, XCircle, Clock, AlertTriangle,
  CreditCard, MapPin, Receipt, User, Phone, Mail,
} from "lucide-react";
import { type Transaction, type Order } from "@/lib/data";
import { getOrderById, getNotesByOrderNumbers } from "@/lib/db";
import OrderNotes from "@/components/OrderNotes";
import { couponText } from "@/lib/order-tax";

// ── helpers ───────────────────────────────────────────────────────────────────

function fmt(amount: number) {
  const abs = Math.abs(amount);
  return (amount < 0 ? "−" : "") + "$" + abs.toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function TxnStatusIcon({ status }: { status: Transaction["status"] }) {
  if (status === "success") return <CheckCircle2 size={14} style={{ color: "#16A34A" }} />;
  if (status === "failed")  return <XCircle      size={14} style={{ color: "#DC2626" }} />;
  return                          <Clock         size={14} style={{ color: "#D97706" }} />;
}

function TxnStatusBadge({ status }: { status: Transaction["status"] }) {
  const styles = {
    success: { bg: "#DCFCE7", color: "#15803D", label: "Success" },
    failed:  { bg: "#FEE2E2", color: "#DC2626", label: "Failed"  },
    pending: { bg: "#FEF3C7", color: "#B45309", label: "Pending" },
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

  const plan = order.installmentPlan;
  const hasPending  = order.transactions.some(t => t.status === "pending");
  const hasFailed   = order.transactions.some(t => t.status === "failed");
  const isOverdue   = (plan?.overdueDays ?? 0) > 0;

  const remainingAmount = order.amount - order.paidAmount;
  const progressPct = order.amount > 0 ? Math.round((order.paidAmount / order.amount) * 100) : 0;

  const orderStatusStyle: Record<string, { bg: string; color: string; label: string }> = {
    completed:  { bg: "#DCFCE7", color: "#15803D", label: "Completed"  },
    processing: { bg: "#DBEAFE", color: "#1D4ED8", label: "Processing" },
    refunded:   { bg: "#FEE2E2", color: "#DC2626", label: "Refunded"   },
    pending:    { bg: "#FEF3C7", color: "#B45309", label: "Pending"    },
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
          background: "radial-gradient(80% 120% at 100% 0%, rgba(76,110,196,0.55) 0%, rgba(76,110,196,0) 60%), linear-gradient(135deg, #0F1D3E 0%, #1B2E5E 55%, #2E4A97 100%)",
          boxShadow: "0 18px 40px -18px rgba(15,29,62,0.55)",
        }}
      >
        <div className="absolute -right-16 -bottom-24 w-72 h-72 rounded-full" style={{ background: "rgba(255,255,255,0.04)" }} />
        <div className="relative flex items-start justify-between gap-6 flex-wrap">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <span className="text-xs font-semibold uppercase tracking-[0.14em] px-2.5 py-1 rounded-full" style={{ background: "rgba(255,255,255,0.10)", color: "#B3C4EC" }}>
                Order {order.orderId}
              </span>
              <span className="text-xs font-semibold px-2.5 py-1 rounded-full" style={{ background: st.bg, color: st.color }}>
                {st.label}
              </span>
            </div>
            <h1 className="mt-3 text-2xl font-bold tracking-tight truncate">{order.student}</h1>
            <p className="mt-1 text-sm" style={{ color: "#B3C4EC" }}>
              {order.productName || order.course} · placed {order.date}
            </p>

            {/* Alert badges */}
            <div className="mt-3 flex flex-wrap gap-2">
              {isOverdue && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold" style={{ background: "rgba(220,38,38,0.22)", color: "#FECACA", boxShadow: "inset 0 0 0 1px rgba(254,202,202,0.35)" }}>
                  <AlertTriangle size={12} /> {plan!.overdueDays} day{plan!.overdueDays !== 1 ? "s" : ""} overdue
                </span>
              )}
              {hasPending && !isOverdue && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold" style={{ background: "rgba(245,158,11,0.18)", color: "#FDE68A", boxShadow: "inset 0 0 0 1px rgba(253,230,138,0.3)" }}>
                  <Clock size={12} /> {plan?.nextDueDate ? `Next payment ${plan.nextDueDate}` : "Payment pending"}
                </span>
              )}
              {hasFailed && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold" style={{ background: "rgba(220,38,38,0.22)", color: "#FECACA", boxShadow: "inset 0 0 0 1px rgba(254,202,202,0.35)" }}>
                  <XCircle size={12} /> Failed payment
                </span>
              )}
            </div>
          </div>

          <div className="text-right shrink-0">
            <p className="text-3xl font-bold tracking-tight">{fmt(order.paidAmount)}</p>
            <p className="text-xs mt-0.5" style={{ color: "#B3C4EC" }}>paid of {fmt(order.amount)} CAD</p>
            <div className="mt-3 w-56 h-2 rounded-full overflow-hidden ml-auto" style={{ background: "rgba(255,255,255,0.14)" }}>
              <div className="h-full rounded-full" style={{ width: `${progressPct}%`, background: progressPct >= 100 ? "linear-gradient(90deg,#22C55E,#4ADE80)" : isOverdue ? "linear-gradient(90deg,#EF4444,#F87171)" : "linear-gradient(90deg,#34D399,#6EE7B7)" }} />
            </div>
            <p className="text-xs mt-1.5" style={{ color: remainingAmount > 0.005 ? "#E8EDF8" : "#86EFAC" }}>
              {remainingAmount > 0.005 ? `${fmt(remainingAmount)} to go · ${progressPct}%` : "✓ Paid in full"}
            </p>
          </div>
        </div>
      </div>

      {/* Top row: Payment summary + Customer */}
      <div className="grid lg:grid-cols-3 gap-4">

        {/* Payment Summary */}
        <div className="lg:col-span-2 bg-white rounded-2xl p-5 border space-y-4 fade-up" style={{ borderColor: "#E6EAF2", boxShadow: "0 1px 2px rgba(15,29,62,0.04), 0 8px 24px -16px rgba(15,29,62,0.18)" }}>
          <h2 className="text-sm font-semibold text-slate-700 flex items-center gap-2">
            <Receipt size={15} style={{ color: "#1B2E5E" }} /> Payment Summary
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
                <span className="inline-block mt-1 text-xs font-semibold px-2 py-0.5 rounded-full" style={{ background: "#E8EDF8", color: "#1B2E5E" }}>
                  {order.variation}
                </span>
              )}
            </div>
          </div>

          {/* Tax, shipping & coupon */}
          {order.taxFacts && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 rounded-lg p-3" style={{ background: "#F8FAFC", border: "1px solid #E2E8F0" }}>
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
                <p className="text-sm font-semibold" style={{ color: "#16A34A" }}>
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
            <div className="h-2 rounded-full overflow-hidden" style={{ background: "#F1F5F9" }}>
              <div
                className="h-full rounded-full"
                style={{
                  width: `${progressPct}%`,
                  background: progressPct === 100 ? "#16A34A" : isOverdue ? "#DC2626" : "#2E4A97",
                }}
              />
            </div>
            <div className="flex justify-between mt-1">
              <span className="text-xs text-slate-400">{progressPct}% paid</span>
              {remainingAmount > 0 && (
                <span className="text-xs font-medium" style={{ color: isOverdue ? "#DC2626" : "#64748B" }}>
                  {fmt(remainingAmount)} remaining
                </span>
              )}
            </div>
          </div>

          {/* Installment plan detail */}
          {plan && (
            <div className="rounded-lg p-4 space-y-3" style={{ background: isOverdue ? "#FEF2F2" : "#F8FAFC", border: `1px solid ${isOverdue ? "#FECACA" : "#E2E8F0"}` }}>
              <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: isOverdue ? "#991B1B" : "#475569" }}>
                Installment Plan
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <p className="text-xs text-slate-400">Total Installments</p>
                  <p className="text-sm font-bold text-slate-800">{plan.totalInstallments}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-400">Paid</p>
                  <p className="text-sm font-bold" style={{ color: "#16A34A" }}>{plan.paidInstallments}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-400">Remaining</p>
                  <p className="text-sm font-bold" style={{ color: isOverdue ? "#DC2626" : "#1B2E5E" }}>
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
                          background: paid ? "linear-gradient(135deg,#22C55E,#15803D)" : overdue ? "linear-gradient(135deg,#F87171,#DC2626)" : "#CBD5E1",
                          boxShadow: paid ? "0 0 0 3px #DCFCE7" : overdue ? "0 0 0 3px #FEE2E2" : "none",
                        }}
                        title={paid ? `Paid` : overdue ? `Overdue ${plan.overdueDays}d` : "Upcoming"}
                      >
                        {i + 1}
                      </div>
                      {i < plan.totalInstallments - 1 && (
                        <div className="w-6 h-0.5" style={{ background: paid ? "#16A34A" : "#E2E8F0" }} />
                      )}
                    </div>
                  );
                })}
                <span className="text-xs text-slate-500 ml-2">
                  {plan.nextDueDate && !isOverdue ? `Next due: ${plan.nextDueDate}` : ""}
                  {isOverdue ? `⚠ Overdue by ${plan.overdueDays} day${plan.overdueDays !== 1 ? "s" : ""}` : ""}
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Customer info */}
        <div className="bg-white rounded-2xl p-5 border space-y-4 fade-up" style={{ borderColor: "#E6EAF2", boxShadow: "0 1px 2px rgba(15,29,62,0.04), 0 8px 24px -16px rgba(15,29,62,0.18)" }}>
          <h2 className="text-sm font-semibold text-slate-700 flex items-center gap-2">
            <User size={15} style={{ color: "#1B2E5E" }} /> Customer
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
          <hr style={{ borderColor: "#F1F5F9" }} />
          <AddressCard title="Billing Address" address={order.billingAddress} />
          {order.shippingAddress && (
            <>
              <hr style={{ borderColor: "#F1F5F9" }} />
              <AddressCard title="Shipping Address" address={order.shippingAddress} />
            </>
          )}
          {!order.shippingAddress && (
            <p className="text-xs text-slate-400 italic">Shipping = Billing address</p>
          )}
        </div>
      </div>

      {order.correctionNote && (
        <div className="rounded-xl px-4 py-3 text-sm" style={{ background: "#EFF6FF", color: "#1E3A8A", border: "1px solid #BFDBFE" }}>
          ✔ {order.correctionNote}
        </div>
      )}

      <OrderNotes notes={notes} />

      {/* Transaction history */}
      <div className="bg-white rounded-2xl border overflow-hidden fade-up" style={{ borderColor: "#E6EAF2", boxShadow: "0 1px 2px rgba(15,29,62,0.04), 0 8px 24px -16px rgba(15,29,62,0.18)" }}>
        <div className="px-5 py-4 border-b flex items-center gap-2" style={{ borderColor: "#F1F5F9" }}>
          <CreditCard size={15} style={{ color: "#1B2E5E" }} />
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
                    <p className="text-xs mt-1" style={{ color: txn.status === "failed" ? "#DC2626" : txn.status === "pending" ? "#B45309" : "#64748B" }}>
                      {txn.note}
                    </p>
                  )}
                </div>
              </div>
              <div className="text-right shrink-0">
                <p className="text-sm font-semibold" style={{ color: txn.amount < 0 ? "#DC2626" : "#1E293B" }}>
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
