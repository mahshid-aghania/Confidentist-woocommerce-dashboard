import { NextRequest, NextResponse } from "next/server";
import { authConfigured, readSession, legacyAdminToken, SESSION_COOKIE, LEGACY_COOKIE } from "@/lib/auth";

// Gate the whole dashboard behind the sign-in page (/login, lib/auth.ts).
// Server-to-server endpoints are excluded here because they do their own auth:
//   /api/sync          → SYNC_SECRET header (cron / server-to-server)
//   /api/stripe-webhook → Stripe signature (STRIPE_WEBHOOK_SECRET)
//   /api/wc-webhook     → WooCommerce signature (WC_WEBHOOK_SECRET)
//   /api/cron/payment-reminders → CRON_SECRET (Vercel Cron); sends each reminder once only
export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};

const PUBLIC_API = ["/api/sync", "/api/stripe-webhook", "/api/wc-webhook", "/api/cron/payment-reminders"];
const PUBLIC_PAGES = ["/login", "/api/auth/login"];

export async function middleware(req: NextRequest) {
  const path = req.nextUrl.pathname;
  if (PUBLIC_API.some((p) => path.startsWith(p))) return NextResponse.next();

  if (!authConfigured()) {
    // Fail closed in production so the dashboard is never publicly open before the
    // login env vars are configured.
    return new NextResponse(
      "Dashboard authentication is not configured (set DASHBOARD_USER / DASHBOARD_PASS).",
      { status: 503 },
    );
  }

  if (PUBLIC_PAGES.some((p) => path === p)) {
    // Already signed in: skip the sign-in page.
    if (path === "/login" && (await readSession(req.cookies.get(SESSION_COOKIE)?.value))) {
      return NextResponse.redirect(new URL(safeNext(req.nextUrl.searchParams.get("next")), req.url));
    }
    return NextResponse.next();
  }

  if (await readSession(req.cookies.get(SESSION_COOKIE)?.value)) return NextResponse.next();

  // Sessions from before the sign-in page (admin) keep working.
  const legacy = req.cookies.get(LEGACY_COOKIE)?.value;
  if (legacy && legacy === (await legacyAdminToken())) return NextResponse.next();

  // Scripts may still send the admin credentials as HTTP Basic auth.
  const header = req.headers.get("authorization") || "";
  const [scheme, encoded] = header.split(" ");
  if (scheme === "Basic" && encoded && process.env.DASHBOARD_USER && process.env.DASHBOARD_PASS) {
    let decoded = "";
    try { decoded = atob(encoded); } catch { decoded = ""; }
    const i = decoded.indexOf(":");
    if (i > 0 && decoded.slice(0, i) === process.env.DASHBOARD_USER && decoded.slice(i + 1) === process.env.DASHBOARD_PASS) {
      return NextResponse.next();
    }
  }

  if (path.startsWith("/api/")) {
    return NextResponse.json({ error: "signed-out" }, { status: 401 });
  }
  const login = new URL("/login", req.url);
  const next = path + req.nextUrl.search;
  if (next && next !== "/") login.searchParams.set("next", next);
  return NextResponse.redirect(login);
}

/** Only same-site paths are allowed as the post-login destination. */
function safeNext(n: string | null): string {
  return n && n.startsWith("/") && !n.startsWith("//") && !n.startsWith("/login") ? n : "/";
}
