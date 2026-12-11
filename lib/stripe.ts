// Read-only Stripe lookups for reconciling a person's WooCommerce installments
// against what was actually collected in Stripe. Uses STRIPE_SECRET_KEY (read).
const SK = process.env.STRIPE_SECRET_KEY || "";
const BASE = "https://api.stripe.com/v1";

export async function stripe(path: string, params: Record<string, string | number> = {}): Promise<any> {
  if (!SK) return { error: { message: "no STRIPE_SECRET_KEY" } };
  const url = new URL(BASE + path);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
  const res = await fetch(url.toString(), {
    headers: { Authorization: `Bearer ${SK}`, "Stripe-Version": "2023-10-16" },
    cache: "no-store",
  });
  return res.json();
}

// POST to Stripe (form-encoded). Used only by /api/payment-link/create.
export async function stripePost(path: string, params: Record<string, string | number>): Promise<any> {
  if (!SK) return { error: { message: "no STRIPE_SECRET_KEY" } };
  const body = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) body.set(k, String(v));
  const res = await fetch(BASE + path, {
    method: "POST",
    headers: { Authorization: `Bearer ${SK}`, "Stripe-Version": "2023-10-16", "Content-Type": "application/x-www-form-urlencoded" },
    body,
    cache: "no-store",
  });
  return res.json();
}

export type StripeCharge = {
  id: string;
  amount: number;
  currency: string;
  status: string;
  paid: boolean;
  refunded: boolean;
  created: string;       // ISO date
  card: string;          // "Visa ···4242"
  receiptUrl: string | null;
  description: string | null;
};

function mapCharge(c: any): StripeCharge {
  const card = c.payment_method_details?.card;
  return {
    id: c.id,
    amount: (c.amount ?? 0) / 100,
    currency: (c.currency || "cad").toUpperCase(),
    status: c.status,
    paid: !!c.paid,
    refunded: !!c.refunded,
    created: new Date((c.created ?? 0) * 1000).toISOString(),
    card: card ? `${(card.brand || "card").replace(/^\w/, (m: string) => m.toUpperCase())} ···${card.last4}`
      : c.payment_method_details?.type === "link" ? "Stripe Link"
      : (c.payment_method_details?.type || "—"),
    receiptUrl: c.receipt_url ?? null,
    description: c.description ?? null,
  };
}

// All Stripe charges tied to a person's email (billing or receipt email), made on or after
// `sinceIso` (the order date; a week earlier is scanned to be safe).
// Stripe's charge search can't filter on email (billing_details.email isn't a search field,
// so that query always failed and only the store's last 100 charges were ever looked at,
// which hid older payments). So the charges are listed from the order date and filtered here.
export async function chargesByEmail(email: string, sinceIso?: string | null): Promise<StripeCharge[]> {
  if (!SK || !email) return [];
  const want = email.trim().toLowerCase();
  const since = sinceIso ? Date.parse(sinceIso) : NaN;
  const gte = Math.floor(((Number.isFinite(since) ? since : Date.now() - 400 * 86400000) - 7 * 86400000) / 1000);
  const out: any[] = [];
  let after: string | null = null;
  for (let page = 0; page < 40; page++) {
    const params: Record<string, string | number> = { limit: 100, "created[gte]": gte };
    if (after) params.starting_after = after;
    const r = await stripe("/charges", params);
    const data: any[] = r?.data || [];
    for (const c of data) {
      const e = (c.billing_details?.email || c.receipt_email || c.metadata?.customer_email || "").toLowerCase();
      if (e === want) out.push(c);
    }
    if (!r?.has_more || !data.length) break;
    after = data[data.length - 1].id;
  }
  return out.map(mapCharge).sort((a, b) => a.created.localeCompare(b.created));
}

// Whether a given payment link has a completed (paid) checkout session.
export async function paymentLinkPaid(plinkId: string): Promise<boolean | null> {
  if (!SK || !plinkId) return null;
  const r = await stripe("/checkout/sessions", { payment_link: plinkId, limit: 10 });
  if (r?.error || !Array.isArray(r?.data)) return null;
  return r.data.some((s: any) => s.payment_status === "paid");
}
