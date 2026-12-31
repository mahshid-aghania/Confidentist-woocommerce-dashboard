// Staff-verified corrections for orders whose WooCommerce figures don't match what the
// student was really charged (checked payment by payment against Stripe).
//
// WooCommerce keeps the original plan (e.g. 13% HST for a student who is really in
// Alberta and was charged 5% GST), and the WooCommerce → Supabase sync copies those
// figures back on every run. So the verified figures live here: the order pages, the
// orders list and the sync all apply them, and a re-sync never undoes a fix.

export type PaymentCorrection = {
  amount: number;      // what Stripe actually charged for this payment
  tax: number;         // sales tax inside that amount
  paidAt?: string;     // YYYY-MM-DD, when the payment was made
  paidVia?: string;    // order number the payment was collected on, when not this order
};

export type OrderCorrection = {
  total?: number;                        // what the order really costs (sum of real payments)
  tax?: { rate: number; label: string; totalTax: number };
  payments?: Record<number, PaymentCorrection>; // by installment sequence (1 = deposit)
  dueDates?: Record<number, string>;     // YYYY-MM-DD by sequence: a staff-agreed new schedule
  dueAmounts?: Record<number, number>;   // by sequence: a staff-agreed amount for a payment not yet made
  note: string;                          // why, shown on the order page
};

export const ORDER_CORRECTIONS: Record<string, OrderCorrection> = {
  // Riya Bhardwaj (Edmonton, AB). Course order 56936 was set up with 13% HST, but every
  // payment was charged with 5% GST. Installments 4–5 were replaced by order 58634.
  "56936": {
    total: 4986.46,
    tax: { rate: 0.05, label: "GST (5%)", totalTax: 237.44 },
    payments: {
      1: { amount: 1495.94, tax: 71.24, paidAt: "2026-06-07" },
      2: { amount: 872.63, tax: 41.55, paidAt: "2026-07-09" },
      3: { amount: 872.63, tax: 41.55, paidAt: "2026-08-08" },
      4: { amount: 872.63, tax: 41.55, paidAt: "2026-09-09", paidVia: "58634" },
      5: { amount: 872.63, tax: 41.55, paidAt: "2026-10-06", paidVia: "58634" },
    },
    note: "Verified against Stripe (Dec 8, 2026): AFK Comprehensive $4,749.02 + GST 5% $237.44 = $4,986.46, paid in full. Installments 4–5 were paid on order #58634. Shipping ($75) was paid separately on order #56951.",
  },
  "58634": {
    total: 1745.26,
    tax: { rate: 0.05, label: "GST (5%)", totalTax: 83.10 },
    payments: {
      1: { amount: 872.63, tax: 41.55, paidAt: "2026-09-09" },
      2: { amount: 872.63, tax: 41.55, paidAt: "2026-10-06" },
    },
    note: "Balance of Riya Bhardwaj's course order #56936 (its installments 4–5), charged with GST 5%.",
  },
  // Simrat Sibia (Edmonton, AB): the total was right, the split between the two payments wasn't.
  "58539": {
    payments: {
      1: { amount: 1471.50, tax: 66.50, paidAt: "2026-08-27" },
      2: { amount: 977.55, tax: 46.55, paidAt: "2026-09-30" },
    },
    note: "Verified against Stripe (Dec 8, 2026): deposit $1,471.50 + installment $977.55 = $2,449.05, paid in full.",
  },
  // Books picked up at the office, so the $75 shipping is credited against the final payment.
  "58552": {
    total: 4999.50,
    payments: {
      1: { amount: 1575.20, tax: 0, paidAt: "2026-08-28" },
      2: { amount: 874.83, tax: 0, paidAt: "2026-09-29" },
      3: { amount: 874.83, tax: 0, paidAt: "2026-12-09" },
      4: { amount: 874.83, tax: 0, paidAt: "2026-11-12" },
    },
    note: "Shipping credit (Dec 9, 2026): books picked up at the office, so $75 is taken off the final payment ($874.81 → $799.81, still to be paid). Order total $4,999.50; payments 1–4 verified against Stripe.",
  },
  // Hanna Ometsynska. Payment 2 went through an old link built from the plugin's plan figure,
  // which counted payment 1's tax ($64.99) a second time: charged $690.70, WooCommerce says $674.45.
  // Payments 3–5 were corrected to WooCommerce's amounts (Dec 11, 2026) with new Stripe links.
  "58803": {
    total: 3353.94,
    payments: {
      1: { amount: 639.91, tax: 64.99, paidAt: "2026-09-25" },
      2: { amount: 690.70, tax: 93.84, paidAt: "2026-11-09" },
    },
    note: "Payment 2 was charged $690.70 on Nov 9 — $16.25 more than WooCommerce's $674.45 (the old link counted payment 1's tax twice). Payments 3–5 now match WooCommerce ($674.45, $674.45, $674.43). The $16.25 has not been refunded or credited yet.",
  },
  // ADAT Comprehensive 2026 plan. Payments 2–3 went through old links built from the plugin's "Future payments"
  // figure ($3,159.21 ÷ 3), which counted the deposit's $176.76 HST a second time: charged
  // $1,053.05 each, WooCommerce says $994.15. The $117.80 overpaid is taken off the final payment.
  "58885": {
    payments: {
      1: { amount: 1536.42, tax: 176.76, paidAt: "2026-10-01" },
      2: { amount: 1053.05, tax: 114.37, paidAt: "2026-11-06" },
      3: { amount: 1053.05, tax: 114.37, paidAt: "2026-11-30" },
    },
    dueAmounts: { 4: 876.35 },
    note: "Payment check (Dec 31, 2026): payments 2 and 3 were charged $1,053.05 each — $58.90 more than WooCommerce's $994.15 (the old links counted the deposit's HST twice), $117.80 overpaid in all. The final payment (Jan 1, 2027) is $876.35 ($994.15 − $117.80), so the total stays $4,518.87. The old $1,053.11 link was deactivated and a new one-time link made.",
  },
  // Rescheduled by staff (Shirin's note, Dec 15, 2026): the course starts Jan 15, 2027,
  // so payments 2–5 start Jan 3. WooCommerce still has Oct 3 2026 – Jan 3 2027.
  "58584": {
    dueDates: { 2: "2027-01-03", 3: "2027-02-03", 4: "2027-03-03", 5: "2027-04-03" },
    note: "Payment schedule moved (Dec 15, 2026): course starts Jan 15, 2027, so payments 2–5 are due Jan 3, Feb 3, Mar 3 and Apr 3, 2027. Amounts unchanged.",
  },
  // Website plan orders saved with the old fixed schedule (later payments on the 10th) or with
  // payment 1 dated in UTC (a day late). Re-dated Dec 17, 2026: payment k is due k−1 months
  // after the day payment 1 was made (Toronto time), paid payments included, so an early
  // payment no longer shows as late. Supabase rows were updated the same day
  // (raw.prev_due_date keeps the old date). Amounts unchanged.
  "71000": { // AFK Extended, payment 1 paid November 12, 2026
    dueDates: { 2: "2026-12-12", 3: "2027-01-12", 4: "2027-02-12", 5: "2027-03-12", 6: "2027-04-12", 7: "2027-05-12" },
    note: "Due dates corrected (Dec 17, 2026): payment 1 was made on November 12, 2026; each later payment is due one month after the one before, on day 12 (or the month's last day). Next payment: January 12, 2027. Amounts unchanged.",
  },
  "71409": { // AFK Extended, payment 1 paid November 30, 2026
    dueDates: { 2: "2026-12-30", 3: "2027-01-30", 4: "2027-02-28", 5: "2027-03-30", 6: "2027-04-30", 7: "2027-05-30" },
    note: "Due dates corrected (Dec 17, 2026): payment 1 was made on November 30, 2026; each later payment is due one month after the one before, on day 30 (or the month's last day). Next payment: January 30, 2027. Amounts unchanged.",
  },
  "71418": { // AFK Extended, payment 1 paid December 1, 2026
    dueDates: { 2: "2027-01-01", 3: "2027-02-01", 4: "2027-03-01", 5: "2027-04-01", 6: "2027-05-01", 7: "2027-06-01" },
    note: "Due dates corrected (Dec 17, 2026): payment 1 was made on December 1, 2026; each later payment is due one month after the one before, on day 1 (or the month's last day). Next payment: February 1, 2027. Amounts unchanged.",
  },
  "71801": { // AFK Comprehensive, payment 1 paid December 4, 2026
    dueDates: { 2: "2027-01-04", 3: "2027-02-04", 4: "2027-03-04", 5: "2027-04-04" },
    note: "Due dates corrected (Dec 17, 2026): payment 1 was made on December 4, 2026; each later payment is due one month after the one before, on day 4 (or the month's last day). Next payment: February 4, 2027. Amounts unchanged.",
  },
  "72072": { // AFK Comprehensive, payment 1 paid December 7, 2026
    dueDates: { 2: "2027-01-07", 3: "2027-02-07", 4: "2027-03-07", 5: "2027-04-07" },
    note: "Due dates corrected (Dec 17, 2026): payment 1 was made on December 7, 2026; each later payment is due one month after the one before, on day 7 (or the month's last day). Next payment: January 7, 2027. Amounts unchanged.",
  },
  "72270": { // AFK Comprehensive, payment 1 paid December 10, 2026
    dueDates: { 2: "2027-01-10", 3: "2027-02-10", 4: "2027-03-10", 5: "2027-04-10" },
    note: "Due dates corrected (Dec 17, 2026): payment 1 was made on December 10, 2026; each later payment is due one month after the one before, on day 10 (or the month's last day). Next payment: February 10, 2027. Amounts unchanged.",
  },
  "72289": { // AFK Extended, payment 1 paid December 11, 2026
    dueDates: { 2: "2027-01-11", 3: "2027-02-11", 4: "2027-03-11", 5: "2027-04-11", 6: "2027-05-11", 7: "2027-06-11" },
    note: "Due dates corrected (Dec 17, 2026): payment 1 was made on December 11, 2026; each later payment is due one month after the one before, on day 11 (or the month's last day). Next payment: January 11, 2027. Amounts unchanged.",
  },
  "72494": { // AFK Extended, payment 1 paid December 13, 2026
    dueDates: { 2: "2027-01-13", 3: "2027-02-13", 4: "2027-03-13", 5: "2027-04-13", 6: "2027-05-13", 7: "2027-06-13" },
    note: "Due dates corrected (Dec 17, 2026): payment 1 was made on December 13, 2026; each later payment is due one month after the one before, on day 13 (or the month's last day). Next payment: January 13, 2027. Amounts unchanged.",
  },
  "72587": { // AFK Comprehensive, payment 1 paid December 14, 2026
    dueDates: { 2: "2027-01-14", 3: "2027-02-14", 4: "2027-03-14", 5: "2027-04-14" },
    note: "Due dates corrected (Dec 17, 2026): payment 1 was made on December 14, 2026; each later payment is due one month after the one before, on day 14 (or the month's last day). Next payment: January 14, 2027. Amounts unchanged.",
  },
  "72841": { // AFK Comprehensive, payment 1 paid December 16, 2026
    dueDates: { 2: "2027-01-16", 3: "2027-02-16", 4: "2027-03-16", 5: "2027-04-16" },
    note: "Due dates corrected (Dec 17, 2026): payment 1 was made on December 16, 2026; each later payment is due one month after the one before, on day 16 (or the month's last day). Next payment: January 16, 2027. Amounts unchanged.",
  },
  // WooCommerce order: payment 1 was paid Nov 21, 2026 (Toronto) but Woo dates it Nov 22;
  // later payments are already on the 21st. Kept here so the Woo sync doesn't undo it.
  "59069": { // AFK Extended
    dueDates: { 1: "2026-11-21" },
    note: "Due date corrected (Dec 17, 2026): payment 1 was paid on November 21, 2026; later payments are due on the 21st of each month. Amounts unchanged.",
  },
};

export const correctionFor = (orderNumber: string | number): OrderCorrection | null =>
  ORDER_CORRECTIONS[String(orderNumber)] || null;
