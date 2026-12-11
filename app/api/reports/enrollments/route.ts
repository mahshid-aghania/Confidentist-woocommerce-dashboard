import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { readSession, SESSION_COOKIE, LEGACY_COOKIE, legacyAdminToken } from "@/lib/auth";
import { getEnrollmentData, type Enrollment } from "@/lib/report/enrollments";
import { applyFilters, parseFilters } from "@/lib/report/aggregate";

export const dynamic = "force-dynamic";

// POST /api/reports/enrollments  { filters: {...}, cell: { status?, year?, course?, level?, type? } }
// The student records behind one number in the Enrollment report. It applies the same
// filters as the page plus the clicked cell, so the list length always equals the count.
// Signed-in staff only (also gated by the middleware). Read-only.
export async function POST(req: Request) {
  const jar = await cookies();
  const session = await readSession(jar.get(SESSION_COOKIE)?.value);
  const legacy = !session && jar.get(LEGACY_COOKIE)?.value && jar.get(LEGACY_COOKIE)?.value === (await legacyAdminToken());
  if (!session && !legacy) return NextResponse.json({ error: "Please sign in again." }, { status: 401 });

  let body: { filters?: Record<string, string>; cell?: Record<string, string> };
  try { body = await req.json(); } catch { return NextResponse.json({ error: "Invalid request." }, { status: 400 }); }
  const filters = parseFilters(body.filters || {});
  const cell = body.cell || {};

  const data = await getEnrollmentData();
  const rows = applyFilters(data.enrollments, filters).filter((e) =>
    (!cell.status || e.status === cell.status) &&
    (!cell.year || e.year === cell.year) &&
    (!cell.course || e.course === cell.course) &&
    (!cell.level || e.level === cell.level) &&
    (!cell.type || cell.type === "Total" || e.type === cell.type));

  // Each student's whole journey across every course (unfiltered).
  const keys = new Set(rows.map((r) => r.studentKey));
  const journeys: Record<string, Enrollment[]> = {};
  for (const e of [...data.enrollments, ...data.unclassified]) {
    if (keys.has(e.studentKey)) (journeys[e.studentKey] ||= []).push(e);
  }
  for (const k of Object.keys(journeys)) journeys[k].sort((a, b) => a.start.localeCompare(b.start));

  const pick = (e: Enrollment) => ({
    id: e.id, studentKey: e.studentKey, studentName: e.studentName, email: e.email, phone: e.phone,
    course: e.course, level: e.level, cohort: e.cohort, start: e.start, startExact: e.startExact,
    status: e.status, type: e.type, typeReason: e.typeReason, product: e.product,
    orderId: e.orderId, orderNumber: e.orderNumber, orderDate: e.orderDate, mergedOrders: e.mergedOrders,
  });
  return NextResponse.json({
    count: rows.length,
    rows: rows.sort((a, b) => a.studentName.localeCompare(b.studentName)).map(pick),
    journeys: Object.fromEntries(Object.entries(journeys).map(([k, v]) => [k, v.map(pick)])),
  });
}
