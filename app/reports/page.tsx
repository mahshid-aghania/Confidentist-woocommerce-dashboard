import { getEnrollmentData } from "@/lib/report/enrollments";
import { applyFilters, buildTree, parseFilters, verifyTree, type Tree } from "@/lib/report/aggregate";
import { COURSE_ORDER, STATUS_ORDER } from "@/lib/report/classify";
import EnrollmentReport, { type ReportNotes, type ReportOptions } from "@/components/report/EnrollmentReport";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type SP = Record<string, string | string[] | undefined>;

// Reports → Student Enrollment Summary. Read-only: nothing on this page changes data.
// Filtering and aggregation happen here on the server; the browser receives only the
// counts (no student details). Student lists load on demand from /api/reports/enrollments.
export default async function ReportsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const filters = parseFilters(await searchParams);

  let data;
  try {
    data = await getEnrollmentData();
  } catch (e) {
    return (
      <div className="p-6 lg:p-8">
        <div className="rp-error" role="alert">
          <strong>The report could not load.</strong> The database did not answer: {(e as Error).message.slice(0, 200)}.
          Reload the page to try again.
        </div>
      </div>
    );
  }

  const rows = applyFilters(data.enrollments, filters);
  const tree = buildTree(rows);
  const problems = verifyTree(tree);
  const uniqueStudents = new Set(rows.map((r) => r.studentKey)).size;

  const uniq = (xs: string[]) => [...new Set(xs)];
  const all = data.enrollments;
  const options: ReportOptions = {
    status: STATUS_ORDER.filter((s) => all.some((e) => e.status === s)),
    year: uniq(all.map((e) => e.year)).sort().reverse(),
    course: uniq(all.map((e) => e.course)).sort((a, b) => COURSE_ORDER.indexOf(a) - COURSE_ORDER.indexOf(b)),
    level: uniq(all.map((e) => e.level)).sort(),
    type: ["New", "Retaker", "Repeater"],
  };
  const notes: ReportNotes = {
    today: data.today,
    generatedAt: data.generatedAt,
    estimatedStarts: rows.filter((r) => !r.startExact).length,
    exactStarts: rows.filter((r) => r.startExact).length,
    unclassified: data.unclassified.map((e) => ({ orderId: e.orderId, orderNumber: e.orderNumber, student: e.studentName, product: e.product, reason: e.typeReason })),
    review: data.review.map((r) => ({ orderId: r.orderId, orderNumber: r.orderNumber, student: r.studentName, product: r.product, reason: r.reason })),
    excludedByStatus: data.excludedByStatus,
    mergedDuplicates: data.mergedDuplicates,
    problems,
  };

  // Counts only: the per-cell id lists stay on the server.
  const slim = JSON.parse(JSON.stringify(tree, (k, v) => (k === "ids" ? undefined : v))) as Tree;

  return <EnrollmentReport tree={slim} filters={filters} options={options} notes={notes} uniqueStudents={uniqueStudents} />;
}
