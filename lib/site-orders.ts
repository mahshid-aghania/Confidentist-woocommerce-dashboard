// Orders placed on the new website (www.confidentist.ca, Next.js + Stripe) never reach
// WooCommerce: the site's Stripe webhook writes them straight into Supabase, with
// created_via like "afk-mock-checkout" / "adat-programs-checkout". The WC Orders list reads
// WooCommerce, so these rows are merged in from here to show every order in one list.

import { supaSelect } from "./supa";
import { taxFactsFromDb, correctedFacts } from "./order-tax";
import { correctionFor } from "./order-corrections";
import { statusInfo, decodeEntities, type OrderRow, type OrdersQuery } from "./wc-orders";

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

// Just the tax / shipping / coupon fields of an order (not the whole raw checkout session).
const TAX_SELECT =
  "total_tax,shipping_total,discount_total,raw_coupon:raw->>coupon,raw_tax:raw->>tax_total,raw_ship:raw->>shipping," +
  "raw_disc:raw->>discount,raw_rate:raw->>tax_rate_percent,raw_label:raw->>tax_label," +
  "m_promo:raw->session->metadata->>promo_code,m_tax:raw->session->metadata->>paid_tax," +
  "m_rate:raw->session->metadata->>tax_rate,m_label:raw->session->metadata->>tax_label";

function taxColsFromDb(o: any) {
  const f = correctedFacts(String(o.order_number ?? ""), taxFactsFromDb({
    total_amount: o.total_amount, total_tax: o.total_tax, shipping_total: o.shipping_total, discount_total: o.discount_total,
    raw: {
      coupon: o.raw_coupon, tax_total: o.raw_tax, shipping: o.raw_ship, discount: o.raw_disc,
      tax_rate_percent: o.raw_rate, tax_label: o.raw_label,
      session: { metadata: { promo_code: o.m_promo, paid_tax: o.m_tax, tax_rate: o.m_rate, tax_label: o.m_label } },
    },
  }));
  return { tax: f.totalTax, shipping: f.shipping, coupons: f.coupons };
}

// Every website order, newest first, after the list's filters (month range and search).
export async function fetchSiteOrders(q: OrdersQuery): Promise<OrderRow[]> {
  const rows: any[] = await supaSelect("orders", {
    select: `id,order_number,wc_order_id,status,total_amount,currency,date_created,created_via,order_addresses(type,first_name,last_name,email),order_line_items(name),customers(first_name,last_name,email),${TAX_SELECT}`,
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
      ...taxColsFromDb(o),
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
      select: `id,order_number,wc_order_id,status,total_amount,currency,date_created,created_via,raw->>original_wc_status,order_addresses(type,first_name,last_name,email),order_line_items(name),customers(first_name,last_name,email),${TAX_SELECT}`,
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
    const total = correctionFor(n)?.total ?? (Number(o.total_amount) || 0);
    const wc = Number(o.wc_order_id) || 0;
    out.push({
      id: site ? (wc > 1_000_000 ? wc : 9_000_000_000_000 + (Number(o.order_number) || wc)) : wc,
      number: n,
      customerName: decodeEntities(`${bill.first_name || ""} ${bill.last_name || ""}`.trim()),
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
      courses: (o.order_line_items || []).map((li: any) => decodeEntities(String(li.name || ""))).filter(Boolean),
      ...(site ? { href: `/orders/${o.id}` } : {}),
      ...taxColsFromDb(o),
    });
  }
  return out
    .filter((r) => !q.after || r.dateISO >= q.after)
    .filter((r) => !q.before || r.dateISO < q.before);
}

// ---- Whole WC Orders list from Supabase -------------------------------------------
// The old WooCommerce store answers the live dashboard with empty lists, so the list is
// built from Supabase, which holds every real WooCommerce order (synced) and every
// website order. A light index (number, date, total) is cached briefly; the full rows
// are then loaded only for the page being shown.
type IndexRow = { n: string; d: string; t: number };
let _index: { at: number; rows: IndexRow[] } | null = null;

async function orderIndex(): Promise<IndexRow[]> {
  if (_index && Date.now() - _index.at < 30_000) return _index.rows;
  const raw: any[] = [];
  for (let off = 0; off < 50_000; off += 1000) {
    const part: any[] = await supaSelect("orders", {
      select: "order_number,date_created,total_amount,created_via",
      order: "date_created.desc",
      limit: "1000",
      offset: String(off),
    });
    if (!part?.length) break;
    raw.push(...part);
    if (part.length < 1000) break;
  }
  const seen = new Map<string, IndexRow & { woo: boolean }>();
  for (const o of raw) {
    const n = String(o.order_number ?? "");
    if (!n) continue;
    const woo = !(o.created_via && /-/.test(String(o.created_via)));
    const row = { n, d: torontoISO(o.date_created), t: Number(o.total_amount) || 0, woo };
    const prev = seen.get(n);
    if (!prev || (woo && !prev.woo)) seen.set(n, row); // same number twice: prefer WooCommerce
  }
  const rows = [...seen.values()].map(({ n, d, t }) => ({ n, d, t }));
  _index = { at: Date.now(), rows };
  return rows;
}

async function filteredIndex(q: OrdersQuery): Promise<IndexRow[]> {
  const orderby = q.orderby || "date";
  const dir = q.order === "asc" ? 1 : -1;
  return (await orderIndex())
    .filter((r) => !q.after || r.d >= q.after)
    .filter((r) => !q.before || r.d < q.before)
    .sort((a, b) =>
      orderby === "total" ? (a.t - b.t) * dir
      : orderby === "id" ? (Number(a.n) - Number(b.n)) * dir
      : (a.d < b.d ? -1 : a.d > b.d ? 1 : 0) * dir,
    );
}

export async function fetchDbOrdersPage(
  q: OrdersQuery,
): Promise<{ orders: OrderRow[]; total: number; totalPages: number; scanned: boolean }> {
  const perPage = q.perPage || 20;
  const page = Math.max(1, q.page || 1);
  const idx = await filteredIndex(q);
  const slice = idx.slice((page - 1) * perPage, page * perPage);
  return {
    orders: await dbOrderRows(slice.map((r) => r.n)),
    total: idx.length,
    totalPages: Math.max(1, Math.ceil(idx.length / perPage)),
    scanned: false,
  };
}

// Every order matching the filters (CSV export).
export async function fetchAllDbOrders(q: OrdersQuery): Promise<OrderRow[]> {
  return dbOrderRows((await filteredIndex(q)).map((r) => r.n));
}
