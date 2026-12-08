// Orders placed on the new website (www.confidentist.ca, Next.js + Stripe) never reach
// WooCommerce: the site's Stripe webhook writes them straight into Supabase, with
// created_via like "afk-mock-checkout" / "adat-programs-checkout". The WC Orders list reads
// WooCommerce, so these rows are merged in from here to show every order in one list.

import { supaSelect } from "./supa";
import { statusInfo, type OrderRow, type OrdersQuery } from "./wc-orders";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const STATUS: Record<string, { label: string; bg: string; color: string }> = {
  completed: { label: "Completed", bg: "#c8d7e1", color: "#2e4453" },
  processing: { label: "Processing", bg: "#c6e1c6", color: "#2c4700" },
  "on-hold": { label: "On hold", bg: "#f8dda7", color: "#573b00" },
  pending: { label: "Pending payment", bg: "#e5e5e5", color: "#2c3338" },
  refunded: { label: "Refunded", bg: "#e5e5e5", color: "#2c3338" },
  cancelled: { label: "Cancelled", bg: "#e5e5e5", color: "#2c3338" },
  failed: { label: "Failed", bg: "#eba3a3", color: "#3c1313" },
};

// UTC timestamp -> store-local (Toronto) "YYYY-MM-DDTHH:MM:SS", the same form WooCommerce
// uses for date_created, so both kinds of order sort and filter on one clock.
function torontoISO(utc: string): string {
  const d = new Date(utc);
  if (isNaN(d.getTime())) return "";
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Toronto",
      year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
    }).formatToParts(d).map((x) => [x.type, x.value]),
  );
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}`;
}

const ACRONYMS = new Set(["afk", "acj", "adat", "ndecc", "osce", "ce"]);
function originLabel(via: string): string {
  const words = via.replace(/-checkout$/, "").split("-").filter(Boolean);
  return "New website: " + words.map((w) => (ACRONYMS.has(w) ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1))).join(" ");
}

type SiteRow = OrderRow & { email: string };

// Every website order, newest first, after the list's filters (month range and search).
export async function fetchSiteOrders(q: OrdersQuery): Promise<OrderRow[]> {
  const rows: any[] = await supaSelect("orders", {
    select: "id,order_number,wc_order_id,status,total_amount,currency,date_created,created_via,order_addresses(type,first_name,last_name,email),order_line_items(name),customers(first_name,last_name,email)",
    created_via: "like.*-*",
    order: "date_created.desc",
    limit: "5000",
  });
  const out: SiteRow[] = (rows || []).map((o) => {
    const addr = (o.order_addresses || []).find((a: any) => a.type === "billing");
    const bill = addr && (addr.first_name || addr.last_name) ? addr : o.customers || addr || {};
    const iso = torontoISO(o.date_created);
    const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
    const si = STATUS[o.status] || { label: o.status, bg: "#e5e5e5", color: "#2c3338" };
    const total = Number(o.total_amount) || 0;
    const wc = Number(o.wc_order_id) || 0;
    return {
      // Row key/selection id: kept apart from WooCommerce ids (a few website orders reused
      // a WooCommerce number before the separate number sequence existed).
      id: wc > 1_000_000 ? wc : 9_000_000_000_000 + (Number(o.order_number) || wc),
      number: String(o.order_number ?? wc),
      customerName: `${bill.first_name || ""} ${bill.last_name || ""}`.trim(),
      customerId: 0,
      status: o.status,
      statusLabel: si.label,
      statusBg: si.bg,
      statusColor: si.color,
      dateISO: iso,
      dateLabel: m ? `${MONTHS[parseInt(m[2], 10) - 1]} ${parseInt(m[3], 10)}, ${m[1]}` : "",
      currency: o.currency || "CAD",
      total,
      net: total,
      hasRefund: false,
      exportStatus: null,
      origin: originLabel(o.created_via || ""),
      courses: (o.order_line_items || []).map((li: any) => String(li.name || "")).filter(Boolean),
      href: `/orders/${o.id}`,
      email: bill.email || "",
    };
  });
  const term = (q.search || "").trim().toLowerCase();
  return out
    .filter((r) => !q.after || r.dateISO >= q.after)
    .filter((r) => !q.before || r.dateISO < q.before)
    .filter((r) => !term || `${r.number} ${r.customerName} ${r.email}`.toLowerCase().includes(term))
    .map(({ email, ...r }) => r);
}

// Rows for the WC Orders list built from Supabase alone (used for searches, so a search
// never depends on the old WooCommerce store answering). Works for WooCommerce orders
// copied into Supabase and for new-website orders, in the order of `numbers`.
export async function dbOrderRows(numbers: string[], q: OrdersQuery = {}): Promise<OrderRow[]> {
  const uniq = [...new Set(numbers.filter(Boolean))];
  if (!uniq.length) return [];
  const rows: any[] = [];
  for (let i = 0; i < uniq.length; i += 80) {
    rows.push(...((await supaSelect("orders", {
      select: "id,order_number,wc_order_id,status,total_amount,currency,date_created,created_via,raw->>original_wc_status,order_addresses(type,first_name,last_name,email),order_line_items(name),customers(first_name,last_name,email)",
      order_number: `in.(${uniq.slice(i, i + 80).join(",")})`,
    })) || []));
  }
  const byNumber = new Map<string, any>();
  for (const o of rows) {
    const n = String(o.order_number);
    // a number can exist twice (website order that reused a WooCommerce number): prefer WooCommerce
    if (!byNumber.has(n) || !o.created_via) byNumber.set(n, o);
  }
  const out: OrderRow[] = [];
  for (const n of uniq) {
    const o = byNumber.get(n);
    if (!o) continue;
    const site = !!o.created_via && /-/.test(String(o.created_via));
    const addr = (o.order_addresses || []).find((a: any) => a.type === "billing");
    const bill = addr && (addr.first_name || addr.last_name) ? addr : o.customers || addr || {};
    const iso = torontoISO(o.date_created);
    const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
    const wcStatus = site ? o.status : o.original_wc_status || o.status;
    const si = site ? STATUS[wcStatus] || statusInfo(wcStatus) : statusInfo(wcStatus);
    const total = Number(o.total_amount) || 0;
    const wc = Number(o.wc_order_id) || 0;
    out.push({
      id: site ? (wc > 1_000_000 ? wc : 9_000_000_000_000 + (Number(o.order_number) || wc)) : wc,
      number: n,
      customerName: `${bill.first_name || ""} ${bill.last_name || ""}`.trim(),
      customerId: 0,
      status: wcStatus,
      statusLabel: si.label,
      statusBg: si.bg,
      statusColor: si.color,
      dateISO: iso,
      dateLabel: m ? `${MONTHS[parseInt(m[2], 10) - 1]} ${parseInt(m[3], 10)}, ${m[1]}` : "",
      currency: o.currency || "CAD",
      total,
      net: total,
      hasRefund: wcStatus === "refunded",
      exportStatus: null,
      origin: site ? originLabel(o.created_via || "") : "WooCommerce",
      courses: (o.order_line_items || []).map((li: any) => String(li.name || "")).filter(Boolean),
      ...(site ? { href: `/orders/${o.id}` } : {}),
    });
  }
  return out
    .filter((r) => !q.after || r.dateISO >= q.after)
    .filter((r) => !q.before || r.dateISO < q.before);
}
