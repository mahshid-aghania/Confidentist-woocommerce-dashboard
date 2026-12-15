// Orders that belong together and are shown as ONE order in the dashboard.
// Typical case: a student's balance was paid through a separate one-off WooCommerce order
// (custom product for the exact remaining amount), or someone else paid the deposit.
// The extra order numbers ("parts") are hidden from lists, redirect to the main order,
// and their payments count toward the main order (marked in Supabase as "paid via order …").

export type MergeGroup = {
  main: string; // order number shown in the dashboard
  parts: string[]; // order numbers folded into it
  student?: string; // who the course is for; omit when it is the order's own customer
  studentEmail?: string;
  studentPhone?: string;
  payer?: string; // who placed/paid the main order, when different
  summary: string; // one line shown on the order page
};

export const MERGE_GROUPS: MergeGroup[] = [
  {
    main: "58328",
    parts: ["58681"],
    student: "Manpreet Kaur",
    studentEmail: "mkaurmannat@gmail.com",
    studentPhone: "9029890647",
    payer: "Gurjeet Singh Bhangu",
    summary:
      "One AFK Comprehensive Feb 2027 registration for Manpreet Kaur: deposit $1,424.70 paid on this order by Gurjeet Singh Bhangu (Aug 13), balance $3,724.32 paid by Manpreet Kaur on order #58681 (Sep 18). Paid in full.",
  },
  {
    main: "57924",
    parts: ["57913"],
    summary:
      "Registered twice by mistake: order #57913 (installment plan) was refunded except $88.69 and its payments cancelled; the course was paid in full ($5,061.45) on this order. Settled, nothing owed.",
  },
  {
    main: "56936",
    parts: ["58634"],
    summary:
      "One AFK Comprehensive Feb 2027 registration for Riya Bhardwaj (Alberta, GST 5%): deposit + installments 2–3 paid on this order, the balance (installments 4–5, $872.63 each) paid on order #58634. $4,986.46 paid in full. Shipping $75 paid on order #56951.",
  },
];

// Orders kept in WooCommerce but hidden from the dashboard's order list
// (staff decision on the printed Partially Paid sheet, Dec 2026). Still
// reachable by search and by URL.
export const HIDDEN_ORDERS: Record<string, string> = {
  "43886": "Withdrawn — nothing owed",
  "43909": "Withdrawn — nothing owed",
  "58309": "Internal test order",
};
// Postponed plans (staff notes by Shirin, Dec 15, 2026): the student still owes the
// remaining payments, but they are on hold. Kept out of the red overdue lists and counts
// and shown on Collections under "Postponed" instead.
export const POSTPONED_ORDERS: Record<string, string> = {
  "56524": "Postponed — payments 3–7 on hold; he pays when he comes back",
  "58476": "Postponed (or terminated) — payments 2–5 on hold",
  "55097": "Postponed",
  "57770": "Postponed — moved to another course",
  "58803": "Course stopped — could not pay; don't contact for now",
};
export const isPostponedOrder = (n: string | number) => Object.prototype.hasOwnProperty.call(POSTPONED_ORDERS, String(n));

export const isHiddenOrder = (n: string | number) => Object.prototype.hasOwnProperty.call(HIDDEN_ORDERS, String(n));

const byPart = new Map<string, MergeGroup>();
const byMain = new Map<string, MergeGroup>();
for (const g of MERGE_GROUPS) {
  byMain.set(g.main, g);
  for (const p of g.parts) byPart.set(p, g);
}

/** The group an order number is folded into (as a part), if any. */
export const mergedInto = (n: string | number) => byPart.get(String(n)) || null;
/** The group an order number heads (as the main order), if any. */
export const mergeGroupOf = (n: string | number) => byMain.get(String(n)) || null;
/** Name to show for a main order: the student, plus who paid when different. */
export const mergedName = (g: MergeGroup, fallback = "") => {
  const who = g.student || fallback;
  return g.payer ? `${who} (paid by ${g.payer})` : who;
};
