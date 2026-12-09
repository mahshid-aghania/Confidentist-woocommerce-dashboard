import { NextResponse } from "next/server";
import { SESSION_COOKIE, NAME_COOKIE, LEGACY_COOKIE } from "@/lib/auth";

export const dynamic = "force-dynamic";

// POST /api/auth/logout — ends the session on this browser.
export async function POST() {
  const res = NextResponse.json({ ok: true });
  for (const c of [SESSION_COOKIE, NAME_COOKIE, LEGACY_COOKIE]) res.cookies.set(c, "", { path: "/", maxAge: 0 });
  return res;
}
