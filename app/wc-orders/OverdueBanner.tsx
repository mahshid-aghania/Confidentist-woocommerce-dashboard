import Link from "next/link";
import type { Receivable } from "@/lib/db";
import LateNotes from "@/components/LateNotes";
import PayLinks from "@/components/PayLinks";

// The overdue "call list": live from Supabase, on top of WC Orders. Collapsed by
// default; "Review overdue accounts" expands it. Pure server component (<details>), no JS.

function money(n: number) {
  return n.toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function when(d: string | null) {
  if (!d) return "—";
  return new Date(d + "T00:00:00").toLocaleDateString("en-CA", { month: "short", day: "numeric", year: "numeric" });
}

export default function OverdueBanner({ people }: { people: Receivable[] }) {
  if (!people.length) return null;
  const total = people.reduce((s, p) => s + p.overdueAmount, 0);

  return (
    <details className="cd-alert">
      <summary className="cd-alert-head">
        <span className="cd-alert-icon" aria-hidden="true">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
            <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
            <path d="M12 9v4" /><path d="M12 17h.01" />
          </svg>
        </span>
        <span className="cd-alert-text">
          <strong className="tabular">{people.length} student{people.length === 1 ? "" : "s"} overdue</strong>
          <span className="cd-alert-sep" aria-hidden="true">·</span>
          <span className="tabular"><b>${money(total)}</b> past due</span>
        </span>
        <span className="cd-alert-action">
          <span className="cd-alert-open">Review overdue accounts</span>
          <span className="cd-alert-close">Hide overdue accounts</span>
          <svg className="cd-alert-chev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
        </span>
      </summary>

      <div className="cd-alert-body">
        <table className="cd-alert-table">
          <thead>
            <tr>
              <th>Student</th>
              <th className="r">Overdue</th>
              <th>Due since</th>
              <th>Contact</th>
              <th>Order</th>
            </tr>
          </thead>
          <tbody>
            {people.map((p) => {
              const orderNo = p.orders[0] || "";
              return (
                <tr key={p.customerId}>
                  <td>
                    <div className="cd-alert-name">{p.name}</div>
                    <div className="cd-alert-meta">{p.course || "—"}</div>
                    <PayLinks schedule={p.schedule} />
                    <LateNotes orderNumbers={p.orders} notes={p.staffNotes || []} compact />
                  </td>
                  <td className="r">
                    <span className="cd-alert-amount tabular">${money(p.overdueAmount)}</span>
                    {p.hasFailed && <div className="cd-alert-failed">Failed charge</div>}
                  </td>
                  <td className="nowrap">{when(p.nextDue)}</td>
                  <td className="cd-alert-contact">
                    {p.phone && <div><a href={`tel:${p.phone}`}>{p.phone}</a></div>}
                    {p.email && <div><a href={`mailto:${p.email}`} className="muted">{p.email}</a></div>}
                  </td>
                  <td className="nowrap">
                    {orderNo ? (
                      <Link href={`/wc-orders?customer=${encodeURIComponent(orderNo)}`} className="cd-alert-order tabular">
                        #{orderNo}
                      </Link>
                    ) : "—"}
                    {p.orders.length > 1 && <span className="cd-alert-meta"> +{p.orders.length - 1}</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </details>
  );
}
