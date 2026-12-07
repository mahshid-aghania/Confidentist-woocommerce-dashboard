import { NextRequest, NextResponse } from "next/server";

// Gate the whole dashboard behind HTTP Basic Auth.
// Credentials come from env: DASHBOARD_USER / DASHBOARD_PASS.
// Server-to-server endpoints are excluded here because they do their own auth:
//   /api/sync          → SYNC_SECRET header (cron / server-to-server)
//   /api/stripe-webhook → Stripe signature (STRIPE_WEBHOOK_SECRET)
//   /api/wc-webhook     → WooCommerce signature (WC_WEBHOOK_SECRET)
export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};

const PUBLIC_API = ["/api/sync", "/api/stripe-webhook", "/api/wc-webhook"];

// After a successful Basic-auth login we also set this cookie (a hash of the credentials,
// never the password itself). Background requests such as the header search send cookies
// in every browser, while some browsers (e.g. Safari) do not resend Basic credentials to
// other paths like /api/search — so the cookie keeps the session working everywhere.
const COOKIE = "cd_session";
async function sessionToken(user: string, pass: string): Promise<string> {
  const data = new TextEncoder().encode(`confidentist-dashboard:${user}:${pass}`);
  const hash = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function middleware(req: NextRequest) {
  if (PUBLIC_API.some((p) => req.nextUrl.pathname.startsWith(p))) {
    return NextResponse.next();
  }

  const user = process.env.DASHBOARD_USER;
  const pass = process.env.DASHBOARD_PASS;
  if (!user || !pass) {
    // Fail closed in production so the dashboard is never publicly open before
    // the login env vars are configured. In local dev, allow through.
    if (process.env.NODE_ENV === "production") {
      return new NextResponse(
        "Dashboard authentication is not configured (set DASHBOARD_USER / DASHBOARD_PASS).",
        { status: 503 },
      );
    }
    return NextResponse.next();
  }

  const token = await sessionToken(user, pass);
  if (req.cookies.get(COOKIE)?.value === token) return NextResponse.next();

  const header = req.headers.get("authorization") || "";
  const [scheme, encoded] = header.split(" ");
  if (scheme === "Basic" && encoded) {
    let decoded = "";
    try {
      decoded = atob(encoded);
    } catch {
      decoded = "";
    }
    const idx = decoded.indexOf(":");
    const u = decoded.slice(0, idx);
    const p = decoded.slice(idx + 1);
    if (u === user && p === pass) {
      const res = NextResponse.next();
      res.cookies.set(COOKIE, token, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/",
        maxAge: 60 * 60 * 24 * 30,
      });
      return res;
    }
  }

  // Background requests (fetch) get a plain 401 without a password prompt; the page shows
  // "reload to sign in" instead of a browser dialog popping up mid-typing.
  if (req.nextUrl.pathname.startsWith("/api/") && req.headers.get("x-dashboard-fetch") === "1") {
    return NextResponse.json({ error: "signed-out" }, { status: 401 });
  }

  return new NextResponse("Authentication required.", {
    status: 401,
    headers: { "WWW-Authenticate": 'Basic realm="ConfiDentist Dashboard", charset="UTF-8"' },
  });
}
