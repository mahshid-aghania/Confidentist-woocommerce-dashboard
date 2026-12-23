import "./styles.css";
import { after } from "next/server";
import { monthOptions, monthToRange, type OrdersQuery } from "@/lib/wc-orders";
import { dbOrderRows, fetchDbOrdersPage } from "@/lib/site-orders";
import { searchOrders } from "@/lib/search";
import { getInstallmentSummaryByOrderNumbers, getReceivables, getNotesByOrderNumbers, staffNote, type InstallmentSummary, type Receivable, type ReceivablesResult } from "@/lib/db";
import { reconcileRecentPayments } from "@/lib/live-payments";
import WcOrdersClient from "./WcOrdersClient";
import { mergedInto, mergeGroupOf, mergedName, MERGE_GROUPS, HIDDEN_ORDERS, isHiddenOrder } from "@/lib/merged-orders";
import OverdueBanner from "./OverdueBanner";
import OrdersOverview from "./OrdersOverview";
import CourseSchedule from "@/components/schedule/CourseSchedule";
import { loadSchedule } from "@/lib/schedule/source";

export const dynamic = "force-dynamic";

const PER_PAGE = 20;

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function WcOrdersPage({
  searchParams,
}: {
  searchParams: Promise<SP>;
}) {
  const sp = await searchParams;

  const page = Math.max(1, parseInt(one(sp.page) || "1", 10) || 1);
  const orderbyRaw = one(sp.orderby) || "date";
  const orderby = (["date", "id", "total", "export"].includes(orderbyRaw)
    ? orderbyRaw
    : "date") as OrdersQuery["orderby"];
  const order = (one(sp.order) === "asc" ? "asc" : "desc") as "asc" | "desc";

  const month = one(sp.month) || ""; // "YYYY-MM" or ""
  const customerRaw = one(sp.customer) || ""; // numeric id or free text (name/email)

  // The Course Schedule opens the dashboard (first page, no search), loaded alongside the orders.
  const showSchedule = page === 1 && !month && !customerRaw.trim();
  const schedulePromise = showSchedule ? loadSchedule() : null;

  const q: OrdersQuery = {
    page,
    perPage: PER_PAGE,
    status: "any",
    orderby,
    order,
  };
  const range = month ? monthToRange(month) : null;
  if (range) {
    q.after = range.after;
    q.before = range.before;
  }
  if (customerRaw) {
    // WooCommerce `search` matches order number, customer name, and email — so
    // route every typed term (including a numeric order number like 58952)
    // through it. (Previously an all-digits term was treated as a registered
    // customer ID, which matched nothing when someone searched an order number.)
    q.search = customerRaw.trim();
  }

  let result;
  let error: string | null = null;
  try {
    if (customerRaw.trim()) {
      // Search runs on the dashboard's own database (every WooCommerce order is copied
      // there, plus all website orders), best match first and typo-tolerant — it no longer
      // depends on the old WooCommerce store answering.
      const hits = await searchOrders(customerRaw, 200);
      const rows = await dbOrderRows(hits.map((h) => h.orderNumber), q);
      const start = (page - 1) * PER_PAGE;
      result = {
        orders: rows.slice(start, start + PER_PAGE),
        total: rows.length,
        totalPages: Math.max(1, Math.ceil(rows.length / PER_PAGE)),
        scanned: false,
      };
    } else {
      result = await fetchDbOrdersPage(q);
    }
  } catch (e: any) {
    error = e?.message || "Failed to load orders from WooCommerce.";
  }

  // Merged orders: hide the folded-in parts, show the student on the main order.
  if (result) {
    const before = result.orders.length;
    result.orders = result.orders
      // Typing an order number still finds a hidden order.
      .filter((o) => !mergedInto(o.number) && (!isHiddenOrder(o.number) || String(o.number) === customerRaw.trim()))
      .map((o) => {
        const g = mergeGroupOf(o.number);
        return g ? { ...o, customerName: mergedName(g, o.customerName) } : o;
      });
    if (!month && !customerRaw) result.total = Math.max(0, result.total - MERGE_GROUPS.reduce((s, g) => s + g.parts.length, 0) - Object.keys(HIDDEN_ORDERS).length);
    else result.total = Math.max(0, result.total - (before - result.orders.length));
  }

  // Live Stripe check runs AFTER the response is sent, so it never slows the page
  // down; anything it marks paid shows on the next load (the Stripe webhook covers
  // the instant case).
  after(() => reconcileRecentPayments(45, 25000));

  // Enrich the visible rows with their installment financials (one Supabase
  // query for the whole page). Only multi-installment plans get a summary.
  let installments: Record<string, InstallmentSummary> = {};
  if (result?.orders?.length) {
    try {
      installments = await getInstallmentSummaryByOrderNumbers(result.orders.map((o) => o.number));
    } catch {
      installments = {};
    }
  }

  // Staff notes (withdrawn, postponed, refunded …) for the visible rows.
  let notes: Record<string, string> = {};
  if (result?.orders?.length) {
    try {
      const all = await getNotesByOrderNumbers(result.orders.map((o) => o.number));
      for (const [n, list] of Object.entries(all)) {
        const s = staffNote(list);
        if (s) notes[n] = s.content;
      }
    } catch {
      notes = {};
    }
  }

  // Month options are derived from the newest visible order (falls back to the
  // first page's top row); purely for the "All dates" dropdown.
  const newestISO = result?.orders?.[0]?.dateISO || "";
  const months = monthOptions(newestISO || "2026-10-01", 24);

  // Overdue students — the old Accountant "call list", now live from Supabase.
  // Surfaced as a banner on top of WC Orders so staff still see who's behind.
  let overdue: Receivable[] = [];
  let receivables: ReceivablesResult | null = null;
  try {
    const rec = await getReceivables();
    receivables = rec;
    overdue = rec.people
      .filter((p) => p.overdueAmount > 0)
      .sort((a, b) => b.overdueAmount - a.overdueAmount);
  } catch {
    overdue = [];
  }

  if (error) {
    return (
      <div className="wcx">
        <div className="wcx-error">
          <strong>Couldn’t load orders.</strong> {error}
        </div>
      </div>
    );
  }

  const schedule = schedulePromise ? await schedulePromise : null;

  return (
    <>
      {schedule && (
        <div className="cd-page" style={{ paddingBottom: 0 }}>
          <CourseSchedule data={schedule} variant="compact" />
        </div>
      )}
      <div className="cd-page">
        <OrdersOverview
          total={result!.total}
          scope={
            customerRaw.trim() ? `Matching “${customerRaw.trim()}”`
            : month ? `Placed in ${months.find((m) => m.value === month)?.label || month}`
            : "All orders · website and WooCommerce"
          }
          receivables={receivables}
          overdueCount={overdue.length}
          overdueAmount={overdue.reduce((a, p) => a + p.overdueAmount, 0)}
        />
        <OverdueBanner people={overdue} />
      </div>
      <WcOrdersClient
        orders={result!.orders}
        total={result!.total}
        totalPages={result!.totalPages}
        page={page}
        perPage={PER_PAGE}
        orderby={orderby!}
        order={order}
        month={month}
        customer={customerRaw}
        months={months}
        scanned={result!.scanned}
        installments={installments}
        notes={notes}
      />
    </>
  );
}
