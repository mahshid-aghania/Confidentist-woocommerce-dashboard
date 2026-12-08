import { correctionFor } from "./order-corrections";
// Tax, shipping and coupon facts for an order, and the tax inside each of its payments.
//
// Every payment (deposit, installment, or a single full payment) is a gross amount that
// already includes sales tax. When the source records the tax of a payment (the
// WooCommerce part-payment child order, or `tax` on the installment row) that figure is
// used. Otherwise the tax inside a payment is worked out from the order's tax rate:
// tax = amount × rate / (1 + rate). The rate comes from the order (tax_rate_percent from
// the WooCommerce sync, or tax_rate from the website checkout), or else from the order's
// own totals: total tax / (total − total tax).

const n = (v: unknown): number => {
  const x = typeof v === "string" ? parseFloat(v) : typeof v === "number" ? v : NaN;
  return Number.isFinite(x) ? x : 0;
};
export const round2 = (x: number) => Math.round(x * 100) / 100;

export type TaxFacts = {
  totalTax: number;      // tax on the whole order
  shipping: number;      // shipping charged (before tax)
  discount: number;      // coupon discount (before tax)
  coupons: string[];     // coupon / promo codes used
  rate: number | null;   // sales-tax rate, e.g. 0.13; null when unknown
  taxLabel: string | null;
};

function uniq(xs: (string | null | undefined)[]): string[] {
  return [...new Set(xs.map((x) => String(x || "").trim()).filter(Boolean))];
}

function rateFrom(total: number, totalTax: number, explicit: number | null): number | null {
  if (explicit != null && explicit >= 0 && explicit < 1) return explicit;
  const pre = total - totalTax;
  return totalTax > 0 && pre > 0 ? totalTax / pre : totalTax === 0 && total > 0 ? 0 : null;
}

/** From a live WooCommerce order (REST v3). */
export function taxFactsFromWoo(o: any): TaxFacts {
  const total = n(o?.total);
  const totalTax = n(o?.total_tax);
  const rateLine = (o?.tax_lines || [])[0];
  const pct = rateLine?.rate_percent != null ? n(rateLine.rate_percent) / 100 : null;
  return {
    totalTax,
    shipping: n(o?.shipping_total),
    discount: n(o?.discount_total),
    coupons: uniq((o?.coupon_lines || []).map((c: any) => c?.code)),
    rate: rateFrom(total, totalTax, pct),
    taxLabel: rateLine?.label || null,
  };
}

/** From a dashboard (Supabase) order row: synced WooCommerce orders and website orders. */
export function taxFactsFromDb(o: any): TaxFacts {
  const raw = o?.raw || {};
  const meta = raw?.session?.metadata || {};
  const total = n(o?.total_amount);
  const totalTax = n(o?.total_tax) || n(raw.tax_total) || n(meta.paid_tax);
  const explicit =
    raw.tax_rate_percent != null && raw.tax_rate_percent !== "" ? n(raw.tax_rate_percent) / 100
    : meta.tax_rate != null && meta.tax_rate !== "" ? n(meta.tax_rate)
    : null;
  const promo = (raw?.session?.discounts || []).some((d: any) => d?.promotion_code || d?.coupon)
    ? "Stripe promotion code" : null;
  return {
    totalTax,
    shipping: n(o?.shipping_total) || n(raw.shipping),
    discount: n(o?.discount_total) || n(raw.discount),
    coupons: uniq([raw.coupon, meta.promo_code, meta.coupon, meta.coupon_code, meta.promo_code ? null : promo]),
    rate: rateFrom(total, totalTax, explicit),
    taxLabel: raw.tax_label || meta.tax_label || null,
  };
}

/** Tax inside one payment of `amount` (gross). `known` wins when the source recorded it. */
export function paymentTax(amount: number, facts: TaxFacts, known?: number | null): number | null {
  if (known != null && Number.isFinite(known)) return round2(known);
  if (facts.rate == null) return null;
  return round2((amount * facts.rate) / (1 + facts.rate));
}

export function couponText(f: TaxFacts): string {
  return f.coupons.length ? f.coupons.join(", ") : "None";
}

/** A tax recorded on a payment row: a number, "78.00", or text like "ON HST 13% = 65.00 CAD". */
export function recordedTax(v: unknown): number | null {
  if (v == null || v === "") return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const s = String(v);
  const m = s.match(/=\s*\$?\s*([\d,]+(?:\.\d+)?)/) || s.match(/^\s*\$?\s*([\d,]+(?:\.\d+)?)\s*$/);
  return m ? parseFloat(m[1].replace(/,/g, "")) : null;
}

/** Tax facts with any staff-verified correction for this order applied (lib/order-corrections). */
export function correctedFacts(orderNumber: string | number, f: TaxFacts): TaxFacts {
  const c = correctionFor(orderNumber);
  if (!c?.tax) return f;
  return { ...f, rate: c.tax.rate, taxLabel: c.tax.label, totalTax: c.tax.totalTax };
}
