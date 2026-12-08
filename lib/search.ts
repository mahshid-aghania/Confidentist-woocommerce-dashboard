// Global search for the header box: one query string -> the best-matching orders.
//
// 1. Candidates are gathered in parallel from every place a staff member might remember a
//    student by: order number, name, email, phone, course and notes (Supabase), plus
//    WooCommerce's own order search for old orders that were never copied to Supabase.
// 2. Every candidate is scored (exact order number > exact email > phone > full name >
//    partial name > course/note), with small typo tolerance on names, and the newest order
//    wins ties. Each hit says what matched so the result is easy to trust.

import { supaSelect } from "./supa";
import { wcListWithMeta } from "./wc";
import { mergedInto, mergeGroupOf, mergedName } from "./merged-orders";

export type SearchHit = {
  orderNumber: string;
  name: string;
  email: string;
  phone: string;
  course: string;
  status: string;
  date: string; // YYYY-MM-DD
  total: number;
  remaining: number | null; // unpaid installments, when the order has a plan
  note: string | null; // newest staff note
  source: "WooCommerce" | "Website";
  href: string;
  matched: string; // e.g. "email", "order #", "name", "note"
  score: number;
};

const SELECT =
  "id,order_number,wc_order_id,status,total_amount,date_created,created_via," +
  "customers(first_name,last_name,email,phone)," +
  "order_addresses(type,first_name,last_name,email,phone)," +
  "order_line_items(name),order_installments(amount,status),order_notes(content,author,created_at)";

// Characters that would break a PostgREST or=() filter.
const clean = (s: string) => s.replace(/[,()"\\*%]/g, " ").replace(/\s+/g, " ").trim();
const norm = (s: string) =>
  s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim();

function lev1(a: string, b: string): boolean {
  // true when a and b differ by at most one insert/delete/substitute, or two swapped
  // neighbouring letters ("harhs" ~ "harsh") — a cheap typo check
  if (a === b) return true;
  if (a.length === b.length) {
    const d = [...a].map((ch, i) => (ch === b[i] ? -1 : i)).filter((i) => i >= 0);
    if (d.length === 2 && d[1] === d[0] + 1 && a[d[0]] === b[d[1]] && a[d[1]] === b[d[0]]) return true;
  }
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else { i++; j++; }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

type Cand = {
  orderNumber: string; name: string; email: string; phone: string; courses: string[];
  notes: string[]; staffNote: string | null; status: string; date: string; total: number;
  remaining: number | null; source: "WooCommerce" | "Website"; href: string;
};

function fromSupabase(o: any): Cand {
  const bill = (o.order_addresses || []).find((a: any) => a.type === "billing") || {};
  const cust = o.customers || {};
  const first = bill.first_name || cust.first_name || "";
  const last = bill.last_name || cust.last_name || "";
  const website = String(o.created_via || "").includes("-");
  const insts = (o.order_installments || []).filter((i: any) => i.status !== "cancelled" && i.status !== "refunded");
  const notes = [...(o.order_notes || [])].sort((a: any, b: any) => String(b.created_at).localeCompare(String(a.created_at)));
  const staff = notes.find((n: any) => !/^claude/i.test(String(n.author || "")));
  return {
    orderNumber: String(o.order_number),
    name: `${first} ${last}`.trim(),
    email: bill.email || cust.email || "",
    phone: bill.phone || cust.phone || "",
    courses: (o.order_line_items || []).map((l: any) => String(l.name || "")).filter(Boolean),
    notes: notes.map((n: any) => String(n.content || "")),
    staffNote: staff ? String(staff.content) : null,
    status: o.status || "",
    date: String(o.date_created || "").slice(0, 10),
    total: Number(o.total_amount) || 0,
    remaining: insts.length > 1
      ? Math.round(insts.filter((i: any) => i.status !== "paid").reduce((s: number, i: any) => s + Number(i.amount || 0), 0) * 100) / 100
      : null,
    source: website ? "Website" : "WooCommerce",
    href: website ? `/orders/${o.id}` : `/wc-orders/${o.wc_order_id || o.order_number}`,
  };
}

function fromWoo(o: any): Cand {
  const b = o.billing || {};
  return {
    orderNumber: String(o.number ?? o.id),
    name: `${b.first_name || ""} ${b.last_name || ""}`.trim(),
    email: b.email || "",
    phone: b.phone || "",
    courses: (o.line_items || []).map((l: any) => String(l.name || "").replace(/&#8211;/g, "–").replace(/&amp;/g, "&")),
    notes: [],
    staffNote: null,
    status: o.status || "",
    date: String(o.date_created || "").slice(0, 10),
    total: parseFloat(o.total || "0") || 0,
    remaining: null,
    source: "WooCommerce",
    href: `/wc-orders/${o.id}`,
  };
}

function score(c: Cand, q: string): { score: number; matched: string } {
  const nq = norm(q);
  const num = nq.replace(/^#/, "");
  const digits = q.replace(/\D/g, "");
  const tokens = nq.split(" ").filter((t) => t.length >= 2);
  const name = norm(c.name);
  const words = name.split(" ").filter(Boolean);
  const email = norm(c.email);
  const phone = c.phone.replace(/\D/g, "");
  let best = 0, why = "";
  const hit = (s: number, w: string) => { if (s > best) { best = s; why = w; } };

  if (/^\d+$/.test(num)) {
    if (c.orderNumber === num) hit(1000, "order #");
    else if (c.orderNumber.startsWith(num)) hit(600 - (c.orderNumber.length - num.length), "order #");
  }
  if (email) {
    if (email === nq) hit(950, "email");
    else if (nq.length >= 3 && email.includes(nq)) hit(email.startsWith(nq) ? 520 : 420, "email");
  }
  if (digits.length >= 7 && phone) {
    if (phone === digits || phone.endsWith(digits) || phone.slice(-10) === digits.slice(-10)) hit(900, "phone");
    else if (phone.includes(digits)) hit(650, "phone");
  }
  if (name && tokens.length) {
    if (name === nq) hit(850, "name");
    const prefix = tokens.filter((t) => words.some((w) => w.startsWith(t))).length;
    const typo = tokens.filter((t) => t.length >= 4 && !words.some((w) => w.startsWith(t)) && words.some((w) => lev1(w, t))).length;
    if (prefix === tokens.length) hit(700 + 10 * prefix, "name");
    else if (prefix + typo === tokens.length) hit(560, "name (close spelling)");
    else if (prefix) hit(200 + 60 * prefix, "name");
  }
  if (nq.length >= 3) {
    if (c.courses.some((x) => norm(x).includes(nq))) hit(320, "course");
    if (c.notes.some((x) => norm(x).includes(nq))) hit(300, "note");
  }
  // newer orders first among equal matches (adds < 1 point)
  const t = Date.parse(c.date);
  return { score: best ? best + (isNaN(t) ? 0 : t / 1e13) : 0, matched: why };
}

export async function searchOrders(raw: string, limit = 12): Promise<SearchHit[]> {
  const q = clean(raw);
  if (q.length < 2) return [];
  const nq = norm(q);
  const num = q.replace(/^#/, "");
  const digits = q.replace(/\D/g, "");
  const tokens = nq.split(" ").filter((t) => t.length >= 2);
  const isNum = /^\d+$/.test(num);

  const custOr: string[] = [`email.ilike.*${q}*`];
  for (const t of tokens) custOr.push(`first_name.ilike.*${t}*`, `last_name.ilike.*${t}*`);
  if (digits.length >= 7) custOr.push(`phone.ilike.*${digits.slice(-7)}*`);
  // Typo tolerance needs candidates the misspelled word can't find, so also look up each
  // name word by its first 3 letters ("harhs" -> "har*") and let the scorer decide.
  for (const t of tokens) if (t.length >= 4 && !/\d/.test(t)) custOr.push(`first_name.ilike.${t.slice(0, 3)}*`, `last_name.ilike.${t.slice(0, 3)}*`);

  const safe = <T,>(p: Promise<T>, d: T) => p.catch(() => d);
  const [byNumber, custs, addrs, items, notes, woo] = await Promise.all([
    isNum ? safe(supaSelect("orders", { select: "id", order_number: `like.${num}*`, order: "date_created.desc", limit: "15" }), []) : Promise.resolve([]),
    safe(supaSelect("customers", { select: "id", or: `(${custOr.join(",")})`, limit: "400" }), []),
    safe(supaSelect("order_addresses", {
      select: "order_id",
      or: `(${[`email.ilike.*${q}*`, ...tokens.flatMap((t) => [`first_name.ilike.*${t}*`, `last_name.ilike.*${t}*`]), ...(digits.length >= 7 ? [`phone.ilike.*${digits.slice(-7)}*`] : [])].join(",")})`,
      limit: "200",
    }), []),
    !isNum && q.length >= 3 ? safe(supaSelect("order_line_items", { select: "order_id", name: `ilike.*${q}*`, limit: "40" }), []) : Promise.resolve([]),
    q.length >= 3 ? safe(supaSelect("order_notes", { select: "order_id", content: `ilike.*${q}*`, limit: "40" }), []) : Promise.resolve([]),
    safe(wcListWithMeta("orders", { search: q, status: "any", per_page: 15, _fields: "id,number,status,date_created,total,billing,line_items" }).then((r) => r.data), [] as any[]),
  ]);

  const ids = new Set<string>([
    ...(byNumber as any[]).map((r) => r.id),
    ...(addrs as any[]).map((r) => r.order_id),
    ...(items as any[]).map((r) => r.order_id),
    ...(notes as any[]).map((r) => r.order_id),
  ].filter(Boolean));
  const custIds = (custs as any[]).map((r) => r.id).filter(Boolean);
  const wooNums = (woo as any[]).map((o) => String(o.number ?? o.id));

  const fetches: Promise<any[]>[] = [];
  const idList = [...ids];
  for (let i = 0; i < idList.length; i += 80)
    fetches.push(safe(supaSelect("orders", { select: SELECT, id: `in.(${idList.slice(i, i + 80).join(",")})` }), []));
  for (let i = 0; i < custIds.length; i += 80)
    fetches.push(safe(supaSelect("orders", { select: SELECT, customer_id: `in.(${custIds.slice(i, i + 80).join(",")})`, order: "date_created.desc", limit: "200" }), []));
  if (wooNums.length)
    fetches.push(safe(supaSelect("orders", { select: SELECT, order_number: `in.(${wooNums.join(",")})` }), []));
  const rows = (await Promise.all(fetches)).flat();

  // One candidate per order number; Supabase (has plan + notes) wins over the bare WooCommerce row.
  const cands = new Map<string, Cand>();
  for (const o of woo as any[]) cands.set(String(o.number ?? o.id), fromWoo(o));
  for (const o of rows) {
    const c = fromSupabase(o);
    const prev = cands.get(c.orderNumber);
    // A website order that reused a WooCommerce number must not replace the WooCommerce order.
    if (prev && prev.source === "WooCommerce" && c.source === "Website") cands.set(`${c.orderNumber}-site`, c);
    else cands.set(c.orderNumber, c);
  }

  // Merged orders: a folded-in part is shown as its main order (and counted once).
  for (const [k, c] of [...cands.entries()]) {
    const g = mergedInto(c.orderNumber);
    if (!g) continue;
    cands.delete(k);
    const main = cands.get(g.main);
    if (main) { main.notes.push(...c.notes); main.courses = [...new Set([...main.courses, ...c.courses])]; main.email ||= c.email; continue; }
    cands.set(g.main, { ...c, orderNumber: g.main, href: `/wc-orders/${g.main}`, name: mergedName(g, c.name) });
  }
  for (const c of cands.values()) {
    const g = mergeGroupOf(c.orderNumber);
    if (g) c.name = mergedName(g, c.name);
  }

  return [...cands.values()]
    .map((c) => ({ c, ...score(c, q) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ c, score: s, matched }) => ({
      orderNumber: c.orderNumber, name: c.name, email: c.email, phone: c.phone,
      course: c.courses.join(" · "), status: c.status, date: c.date, total: c.total,
      remaining: c.remaining, note: c.staffNote, source: c.source, href: c.href, matched, score: s,
    }));
}
