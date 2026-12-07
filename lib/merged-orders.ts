// Orders that belong together and are shown as ONE order in the dashboard.
// Typical case: a student's balance was paid through a separate one-off WooCommerce order
// (custom product for the exact remaining amount), or someone else paid the deposit.
// The extra order numbers ("parts") are hidden from lists, redirect to the main order,
// and their payments count toward the main order (marked in Supabase as "paid via order …").

export type MergeGroup = {
  main: string; // order number shown in the dashboard
  parts: string[]; // order numbers folded into it
  student: string; // who the course is for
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
];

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
export const mergedName = (g: MergeGroup) => (g.payer ? `${g.student} (paid by ${g.payer})` : g.student);
