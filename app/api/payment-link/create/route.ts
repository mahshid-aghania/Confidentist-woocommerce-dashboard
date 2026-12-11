import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { readSession, SESSION_COOKIE, LEGACY_COOKIE, legacyAdminToken } from "@/lib/auth";
import { supaSelect, supaInsert, supaUpdate } from "@/lib/supa";
import { stripePost } from "@/lib/stripe";

export const dynamic = "force-dynamic";

// POST /api/payment-link/create  { installmentId }
//
// Creates a one-time Stripe payment link for ONE unpaid installment (overdue list /
// Collections "Create pay link" button) and saves it on the installment row.
//  - The amount, name and order are read SERVER-SIDE from Supabase; the client only sends the id.
//  - If the installment already has a link, that link is returned and nothing new is made.
//  - The link carries wc_payment_id + auto_receipt=yes and is saved as stripe_payment_link_id,
//    so when it's paid the webhook / Recent Payments match marks the installment paid.
//  - Limited to one completed payment, so it can't be paid twice.
const money = (n: number) => "$" + n.toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export async function POST(req: Request) {
  const jar = await cookies();
  const session = await readSession(jar.get(SESSION_COOKIE)?.value);
  const legacy = !session && jar.get(LEGACY_COOKIE)?.value && jar.get(LEGACY_COOKIE)?.value === (await legacyAdminToken());
  if (!session && !legacy) return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  const who = session?.name || "Admin";

  let body: any;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "Invalid request." }, { status: 400 }); }
  const id = String(body?.installmentId ?? "").trim();
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Unknown installment." }, { status: 400 });

  const rows: any[] = await supaSelect("order_installments", {
    select: "id,sequence,label,kind,amount,status,due_date,wc_payment_id,stripe_payment_link_id,stripe_payment_link_url,order_id," +
      "orders(id,order_number,order_line_items(name),customers(first_name,last_name,email))",
    id: `eq.${id}`,
    limit: "1",
  });
  const inst = rows?.[0];
  if (!inst) return NextResponse.json({ error: "Installment not found." }, { status: 404 });
  if (inst.stripe_payment_link_url) return NextResponse.json({ ok: true, existing: true, url: inst.stripe_payment_link_url });
  if (!["pending", "failed"].includes(String(inst.status || "pending"))) {
    return NextResponse.json({ error: `This payment is ${inst.status}; there's nothing to collect.` }, { status: 409 });
  }
  const amount = Number(inst.amount) || 0;
  // The order page shows WooCommerce's schedule; refuse if the dashboard row disagrees with
  // the amount staff saw, so a link is never made for a stale figure.
  const expected = Number(body?.expectedAmount);
  if (Number.isFinite(expected) && expected > 0 && Math.abs(expected - amount) > 0.01) {
    return NextResponse.json({ error: `Amounts disagree: the page shows ${money(expected)} but the dashboard record says ${money(amount)}. Ask for the amount to be checked before creating a link.` }, { status: 409 });
  }
  const cents = Math.round(amount * 100);
  if (cents < 100) return NextResponse.json({ error: "The amount on this payment is too small for a link." }, { status: 409 });

  const o = inst.orders || {};
  const orderNumber = String(o.order_number || "");
  const c = o.customers || {};
  const student = `${c.first_name || ""} ${c.last_name || ""}`.trim();
  const course = o.order_line_items?.[0]?.name || "ConfiDentist course";
  const label = inst.label || (inst.kind === "deposit" ? "Deposit" : `Installment ${inst.sequence}`);
  const ref = inst.wc_payment_id || `${orderNumber}-${inst.sequence}`;
  const name = `${course} · ${label} · Order #${orderNumber}`.slice(0, 250);

  const price = await stripePost("/prices", {
    currency: "cad",
    unit_amount: cents,
    "product_data[name]": name,
  });
  if (price?.error || !price?.id) {
    return NextResponse.json({ error: `Stripe couldn't create the price: ${price?.error?.message || "unknown error"}` }, { status: 502 });
  }
  const link = await stripePost("/payment_links", {
    "line_items[0][price]": price.id,
    "line_items[0][quantity]": 1,
    "restrictions[completed_sessions][limit]": 1,
    "metadata[wc_payment_id]": ref,
    "metadata[order_number]": orderNumber,
    "metadata[installment_id]": inst.id,
    "metadata[auto_receipt]": "yes",
    "metadata[created_by]": `${who} (dashboard)`,
    "payment_intent_data[metadata][wc_payment_id]": ref,
    "payment_intent_data[metadata][order_number]": orderNumber,
    "payment_intent_data[description]": `Order ${ref} — ${student || "student"}`,
    "after_completion[type]": "hosted_confirmation",
    "after_completion[hosted_confirmation][custom_message]": "Thank you — your ConfiDentist payment was received. A receipt is on its way to your email.",
  });
  if (link?.error || !link?.url) {
    return NextResponse.json({ error: `Stripe couldn't create the link: ${link?.error?.message || "unknown error"}` }, { status: 502 });
  }

  await supaUpdate("order_installments",
    { stripe_payment_link_id: link.id, stripe_payment_link_url: link.url, wc_payment_id: ref, updated_at: new Date().toISOString() },
    { id: `eq.${inst.id}` });
  try {
    const now = new Date().toISOString();
    await supaInsert("order_notes", [{
      order_id: inst.order_id,
      content: `Stripe payment link created for ${label} (${money(amount)} CAD): ${link.url}`,
      author: who, is_customer_note: false, date_created: now, created_at: now,
    }]);
  } catch {}

  return NextResponse.json({ ok: true, existing: false, url: link.url, amount });
}
