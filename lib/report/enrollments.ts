// Enrollment records for the Reports tab, built from Supabase orders + line items.
// Server-only (uses the service-role key through lib/supa).
//
// One record = one student in one course offering. Rules (also shown on the page):
//  - Counted orders: WooCommerce / website orders that are "completed" or "processing"
//    (processing = paid or on an installment plan). Cancelled, refunded, failed, pending
//    and on-hold orders are left out and tallied in the data notes.
//  - Installments are not orders of their own here (child payment orders are never
//    synced), so a plan counts once. A student who bought the same course offering on
//    several orders (reservation + balance, upgrade) is counted once; the order with
//    the largest amount is kept and the others are listed as merged.
//  - A student is identified by email (lower-case: billing address, else the WooCommerce
//    customer, else the imported billing email); with no email, by the WooCommerce
//    customer id; with neither, by the order.
//  - Student type, per student and per course (AFK, ACJ, ...), in start-date order:
//      first enrollment, paid  -> New
//      later enrollment, paid  -> Retaker  (paid again to retake the course)
//      later enrollment, $0    -> Repeater (free repeat: "1 initial enrollment + 1 repeat")
//      first enrollment, $0    -> Unclassified (no earlier paid enrollment on record);
//                                 listed in the data notes and not counted, so that
//                                 Total = Repeater + Retaker + New always holds.

import { unstable_cache } from "next/cache";
import { supaSelect } from "@/lib/supa";
import { classify, statusOf, type CourseStatus } from "@/lib/report/classify";

export type StudentType = "New" | "Retaker" | "Repeater";

export type Enrollment = {
  id: string;            // line item id
  orderId: string;       // orders.id (uuid) -> /orders/[id]
  orderNumber: string;
  orderDate: string;     // YYYY-MM-DD
  product: string;
  course: string;
  level: string;
  cohort: string;
  start: string;
  end: string;
  startExact: boolean;
  status: CourseStatus;
  year: string;          // start year
  studentKey: string;
  studentName: string;
  email: string;
  phone: string;
  paid: number;          // line total (after discounts, before tax)
  type: StudentType | null;
  typeReason: string;
  mergedOrders: string[]; // other orders folded into this enrollment
};

export type ReviewLine = { orderId: string; orderNumber: string; orderDate: string; product: string; studentName: string; reason: string; paid: number };

export type EnrollmentData = {
  today: string;
  generatedAt: string;
  enrollments: Enrollment[];   // counted (type != null)
  unclassified: Enrollment[];  // type == null: not counted, listed for staff
  review: ReviewLine[];        // payment / personalized lines: not counted
  excludedByStatus: Record<string, number>; // course lines on unpaid / cancelled orders
  mergedDuplicates: number;    // extra order lines folded into an existing enrollment
};

const COUNTED_STATUSES = new Set(["completed", "processing"]);

type Row = {
  id: string;
  name: string;
  total: number | string | null;
  orders: {
    id: string;
    order_number: string;
    status: string;
    date_created: string;
    customer_id: string | null;
    raw_email: string | null;
    customers: { email: string | null; first_name: string | null; last_name: string | null; phone: string | null } | null;
    order_addresses: { type: string; first_name: string | null; last_name: string | null; email: string | null; phone: string | null }[];
  } | null;
};

async function fetchLines(): Promise<Row[]> {
  const select =
    "id,name,total,orders!inner(id,order_number,status,date_created,customer_id,raw_email:raw->>billing_email," +
    "customers(email,first_name,last_name,phone),order_addresses(type,first_name,last_name,email,phone))";
  const PAGE = 1000;
  const out: Row[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const rows: Row[] = await supaSelect("order_line_items", {
      select, order: "id.asc", offset: String(offset), limit: String(PAGE),
    });
    out.push(...rows);
    if (rows.length < PAGE) break;
  }
  return out;
}

function decode(s: string) {
  return s.replace(/&#8211;/g, "–").replace(/&#8217;/g, "’").replace(/&amp;/g, "&").replace(/&trade;/g, "™");
}
function torontoToday() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto" }).format(new Date());
}

export async function buildEnrollmentData(lines: Row[], today: string): Promise<EnrollmentData> {
  const excludedByStatus: Record<string, number> = {};
  const review: ReviewLine[] = [];
  const raw: Enrollment[] = [];

  for (const r of lines) {
    const o = r.orders;
    if (!o) continue;
    const product = decode(r.name || "");
    const orderDate = (o.date_created || "").slice(0, 10);
    const c = classify(product, orderDate);
    if (!c) continue;

    // Identity: the order's billing address, else the WooCommerce customer, else the
    // billing email kept in the order's raw import.
    const bill = o.order_addresses?.find((a) => a.type === "billing") || o.order_addresses?.[0];
    const cust = o.customers;
    const email = (bill?.email || cust?.email || o.raw_email || "").trim().toLowerCase();
    const nameOf = (x?: { first_name: string | null; last_name: string | null } | null) =>
      [x?.first_name, x?.last_name].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
    const studentName = nameOf(bill) || nameOf(cust) || email || `Order #${o.order_number}`;
    const phone = bill?.phone || cust?.phone || "";
    const paid = Math.round(Number(r.total || 0) * 100) / 100;

    if (!COUNTED_STATUSES.has(o.status)) {
      excludedByStatus[o.status] = (excludedByStatus[o.status] || 0) + 1;
      continue;
    }
    if (c.kind === "review") {
      review.push({ orderId: o.id, orderNumber: o.order_number, orderDate, product, studentName, reason: c.reason, paid });
      continue;
    }
    const studentKey = email ? `e:${email}` : o.customer_id ? `c:${o.customer_id}` : `o:${o.order_number}`;
    c.offerings.forEach((of, i) => {
      raw.push({
        id: c.offerings.length > 1 ? `${r.id}:${i}` : String(r.id),
        orderId: o.id, orderNumber: o.order_number, orderDate, product,
        course: of.course, level: of.level, cohort: of.cohort, start: of.start, end: of.end,
        startExact: of.startExact, status: statusOf(of, today), year: of.start.slice(0, 4),
        studentKey, studentName, email, phone,
        // A bundle's price covers both courses; it is still a paid enrollment in each.
        paid,
        type: null, typeReason: "", mergedOrders: [],
      });
    });
  }

  // One enrollment per student per course offering.
  // The offering is the course + its cohort month (exam month for AFK/ACJ/OSCE, else the
  // start month), so "Full Package - Feb 2021" and "Prerecorded - Feb 2021" by the same
  // student are one enrollment.
  const offeringKey = (e: Enrollment) => `${e.studentKey}|${e.course}|${(e.cohort.endsWith("exam") ? e.end : e.start).slice(0, 7)}`;
  const byOffering = new Map<string, Enrollment>();
  let mergedDuplicates = 0;
  for (const e of raw) {
    const k = offeringKey(e);
    const prev = byOffering.get(k);
    if (!prev) { byOffering.set(k, e); continue; }
    mergedDuplicates++;
    const [keep, drop] = e.paid > prev.paid ? [e, prev] : [prev, e];
    keep.mergedOrders = [...new Set([...keep.mergedOrders, ...drop.mergedOrders, drop.orderNumber])].filter((n) => n !== keep.orderNumber);
    byOffering.set(k, keep);
  }

  // Student type, per student per course, in start-date order.
  const byStudentCourse = new Map<string, Enrollment[]>();
  for (const e of byOffering.values()) {
    const k = `${e.studentKey}|${e.course}`;
    (byStudentCourse.get(k) || byStudentCourse.set(k, []).get(k)!).push(e);
  }
  for (const list of byStudentCourse.values()) {
    list.sort((a, b) => a.start.localeCompare(b.start) || a.orderDate.localeCompare(b.orderDate));
    let hadPaid = false;
    list.forEach((e, i) => {
      const free = e.paid < 1;
      if (i === 0 || !hadPaid) {
        if (free) { e.type = null; e.typeReason = "$0 enrollment with no earlier paid enrollment in this course on record"; }
        else { e.type = "New"; e.typeReason = "First enrollment in this course"; }
      } else if (free) {
        e.type = "Repeater"; e.typeReason = "Free repeat after an earlier paid enrollment";
      } else {
        e.type = "Retaker"; e.typeReason = "Paid again after an earlier enrollment in this course";
      }
      if (!free) hadPaid = true;
    });
  }

  const all = [...byOffering.values()].sort((a, b) => a.start.localeCompare(b.start) || a.studentName.localeCompare(b.studentName));
  return {
    today,
    generatedAt: new Date().toISOString(),
    enrollments: all.filter((e) => e.type),
    unclassified: all.filter((e) => !e.type),
    review: review.sort((a, b) => b.orderDate.localeCompare(a.orderDate)),
    excludedByStatus,
    mergedDuplicates,
  };
}

// Cached for 5 minutes: the report reads ~4,700 order lines; filters and views reuse
// the same result instead of querying Supabase again.
export const getEnrollmentData = unstable_cache(
  async (): Promise<EnrollmentData> => buildEnrollmentData(await fetchLines(), torontoToday()),
  ["enrollment-report-v1"],
  { revalidate: 300 },
);
