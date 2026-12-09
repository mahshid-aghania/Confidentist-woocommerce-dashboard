import { NextRequest, NextResponse } from "next/server";
import { checkCredentials, createSession, SESSION_COOKIE, NAME_COOKIE, LEGACY_COOKIE } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST /api/auth/login  { username, password, remember }
export async function POST(req: NextRequest) {
  let body: any = {};
  try { body = await req.json(); } catch { body = {}; }
  const username = String(body?.username ?? "").slice(0, 100);
  const password = String(body?.password ?? "").slice(0, 200);
  if (!username || !password) {
    return NextResponse.json({ error: "Enter your username and password." }, { status: 400 });
  }

  const user = await checkCredentials(username, password);
  if (!user) {
    await new Promise((r) => setTimeout(r, 700)); // slow down guessing
    return NextResponse.json({ error: "That username and password don’t match." }, { status: 401 });
  }

  const maxAge = body?.remember ? 60 * 60 * 24 * 30 : 60 * 60 * 12; // 30 days, or 12 hours
  const res = NextResponse.json({ ok: true, name: user.name });
  const secure = process.env.NODE_ENV === "production";
  res.cookies.set(SESSION_COOKIE, await createSession(user, maxAge), { httpOnly: true, secure, sameSite: "lax", path: "/", maxAge });
  res.cookies.set(NAME_COOKIE, encodeURIComponent(user.name), { httpOnly: false, secure, sameSite: "lax", path: "/", maxAge });
  res.cookies.delete(LEGACY_COOKIE);
  return res;
}
