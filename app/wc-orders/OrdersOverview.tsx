import type { ReceivablesResult } from "@/lib/db";

// Compact financial overview above the orders table. Every figure comes straight from
// existing data: the order count is the current list (with its filters); the money
// figures come from the receivables query that also feeds the overdue list.

const money = (n: number) => "$" + n.toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtDay = (d: string) => new Date(d + "T00:00:00").toLocaleDateString("en-CA", { month: "short", day: "numeric", year: "numeric" });

function Icon({ d }: { d: string }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

export default function OrdersOverview({
  total, scope, receivables, overdueCount, overdueAmount,
}: {
  total: number;
  scope: string;                      // what the order count covers
  receivables: ReceivablesResult | null;
  overdueCount: number;
  overdueAmount: number;
}) {
  const t = receivables?.totals;
  const cutoff = receivables?.cutoff ? fmtDay(receivables.cutoff) : null;
  return (
    <section className="cd-overview" aria-label="Financial overview">
      <div className="cd-stat">
        <div className="cd-stat-top"><span className="cd-stat-icon"><Icon d="M3 7h18M3 12h18M3 17h12" /></span>Orders</div>
        <div className="cd-stat-value tabular">{total.toLocaleString("en-US")}</div>
        <div className="cd-stat-sub">{scope}</div>
      </div>

      {t && (
        <div className="cd-stat">
          <div className="cd-stat-top"><span className="cd-stat-icon ok"><Icon d="M20 6 9 17l-5-5" /></span>Collected on open plans</div>
          <div className="cd-stat-value tabular ok">{money(t.collected)}</div>
          <div className="cd-stat-sub">Paid so far by the {t.people.toLocaleString("en-US")} students still paying</div>
        </div>
      )}

      {t && (
        <div className="cd-stat">
          <div className="cd-stat-top"><span className="cd-stat-icon"><Icon d="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" /></span>Outstanding balance</div>
          <div className="cd-stat-value tabular">{money(t.owed)}</div>
          <div className="cd-stat-sub">
            {t.remainingCount.toLocaleString("en-US")} unpaid installments{cutoff ? ` · plans with payments due by ${cutoff}` : ""}
          </div>
        </div>
      )}

      <div className="cd-stat">
        <div className="cd-stat-top"><span className={`cd-stat-icon ${overdueCount ? "bad" : ""}`}><Icon d="M12 8v4l3 2M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z" /></span>Overdue students</div>
        <div className={`cd-stat-value tabular ${overdueCount ? "bad" : ""}`}>{overdueCount.toLocaleString("en-US")}</div>
        <div className="cd-stat-sub">{overdueCount ? `${money(overdueAmount)} past due today` : "Nobody is behind"}</div>
      </div>
    </section>
  );
}
