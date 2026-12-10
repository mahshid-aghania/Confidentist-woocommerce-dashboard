import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { readSession, SESSION_COOKIE, LEGACY_COOKIE, legacyAdminToken } from "@/lib/auth";
import { supaSelect, supaInsert } from "@/lib/supa";

export const dynamic = "force-dynamic";

// POST /api/notes  { orderNumber, content } — a staff note on an order (late-payment follow-ups:
// "called, will pay Friday", "postponed to March", …). The author is the signed-in staff member.
// Notes live in order_notes and show on the order page, Collections and the overdue list.
export async function POST(req: Request) {
  const jar = await cookies();
  const session = await readSession(jar.get(SESSION_COOKIE)?.value);
  const legacy = !session && jar.get(LEGACY_COOKIE)?.value && jar.get(LEGACY_COOKIE)?.value === (await legacyAdminToken());
  if (!session && !legacy) return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  const author = session?.name || "Admin";

  let body: { orderNumber?: unknown; content?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  const orderNumber = String(body.orderNumber ?? "").replace(/^#/, "").trim();
  const content = String(body.content ?? "").replace(/\s+\n/g, "\n").trim().slice(0, 1000);
  if (!/^[0-9A-Za-z-]{1,30}$/.test(orderNumber)) return NextResponse.json({ error: "Unknown order." }, { status: 400 });
  if (!content) return NextResponse.json({ error: "Write a note first." }, { status: 400 });

  const orders: { id: string }[] = await supaSelect("orders", { select: "id", order_number: `eq.${orderNumber}`, limit: "1" });
  if (!orders?.[0]?.id) return NextResponse.json({ error: `Order #${orderNumber} isn't in the dashboard yet.` }, { status: 404 });

  const createdAt = new Date().toISOString();
  await supaInsert("order_notes", [{ order_id: orders[0].id, content, author, is_customer_note: false, date_created: createdAt, created_at: createdAt }]);
  return NextResponse.json({ ok: true, note: { content, author, createdAt, orderNumber } });
}
