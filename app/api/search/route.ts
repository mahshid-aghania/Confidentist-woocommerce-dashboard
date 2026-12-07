import { NextResponse } from "next/server";
import { searchOrders } from "@/lib/search";

// GET /api/search?q=harsh  -> best-matching orders for the header search box.
// Behind the dashboard's Basic auth like every other page.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams.get("q") || "";
  try {
    return NextResponse.json({ q, hits: await searchOrders(q) });
  } catch (e: any) {
    return NextResponse.json({ q, hits: [], error: String(e?.message || e) }, { status: 500 });
  }
}
