import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { readSession, SESSION_COOKIE, LEGACY_COOKIE, legacyAdminToken } from "@/lib/auth";
import { supaSelect, supaUpsert, supaInsert } from "@/lib/supa";
import { EDITABLE } from "@/lib/campaigns";

export const dynamic = "force-dynamic";

const SLUGS = new Set(["acj-single-2027"]);
const TEXT_MAX = 600;

// Keep only known fields with the right type; anything else is dropped.
function clean(input: Record<string, unknown>) {
  const out: Record<string, unknown> = {};
  const str = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, TEXT_MAX) : undefined);
  const date = (v: unknown) => (v === null || v === "" ? null : typeof v === "string" && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : undefined);
  const href = (v: unknown) => { const s = str(v); return s && (s.startsWith("/") || s.startsWith("https://")) ? s : undefined; };
  for (const k of EDITABLE) {
    const v = input[k];
    if (v === undefined) continue;
    if (k === "active" || k === "popup" || k === "bar") { if (typeof v === "boolean") out[k] = v; }
    else if (k === "startsAt" || k === "endsAt") { const d = date(v); if (d !== undefined) out[k] = d; }
    else if (k === "frequencyHours") { const n = Math.round(Number(v)); if (n >= 0 && n <= 720) out[k] = n; /* 0 = every page load */ }
    else if (k === "chips") { if (Array.isArray(v)) out[k] = v.map(str).filter(Boolean).slice(0, 3); }
    else if (k === "ctaHref" || k === "secondaryHref" || k === "image") { const h = href(v); if (h) out[k] = h; }
    else if (k === "countdown") {
      const c = (v || {}) as Record<string, unknown>;
      const at = date(c.at);
      out[k] = { enabled: c.enabled === true, verified: c.verified === true, at: at === undefined ? null : at, label: str(c.label) || "ACJ seat opening" };
    } else { const s = str(v); if (s) out[k] = s; }
  }
  return out;
}

// PUT /api/campaigns  { slug, config } — save the website campaign settings (signed-in staff).
export async function PUT(req: Request) {
  const jar = await cookies();
  const session = await readSession(jar.get(SESSION_COOKIE)?.value);
  const legacy = !session && jar.get(LEGACY_COOKIE)?.value && jar.get(LEGACY_COOKIE)?.value === (await legacyAdminToken());
  if (!session && !legacy) return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  const who = session?.name || "Admin";

  let body: { slug?: unknown; config?: unknown };
  try { body = await req.json(); } catch { return NextResponse.json({ error: "Invalid request." }, { status: 400 }); }
  const slug = String(body.slug || "");
  if (!SLUGS.has(slug)) return NextResponse.json({ error: "Unknown campaign." }, { status: 400 });
  const config = clean((body.config || {}) as Record<string, unknown>);
  const cd = config.countdown as { enabled: boolean; verified: boolean; at: string | null } | undefined;
  if (cd?.enabled && (!cd.verified || !cd.at)) {
    return NextResponse.json({ error: "A countdown needs an officially verified NDEB date and time. Tick 'verified' and enter the date, or turn the countdown off." }, { status: 400 });
  }
  if (config.startsAt && config.endsAt && Date.parse(config.endsAt as string) <= Date.parse(config.startsAt as string)) {
    return NextResponse.json({ error: "The end date must be after the start date." }, { status: 400 });
  }

  try {
    const prev: { config: Record<string, unknown> }[] = await supaSelect("site_campaigns", { select: "config", slug: `eq.${slug}`, limit: "1" });
    const now = new Date().toISOString();
    await supaUpsert("site_campaigns", [{ slug, config, updated_by: who, updated_at: now }], "slug");
    await supaInsert("site_campaign_audit", [{ slug, changed_by: who, before: prev?.[0]?.config ?? null, after: config, changed_at: now }]);
    return NextResponse.json({ ok: true, savedAt: now, by: who });
  } catch (e) {
    const msg = String((e as Error).message || e);
    if (/site_campaigns|relation|does not exist|PGRST205/i.test(msg)) {
      return NextResponse.json({ error: "The campaign tables are not set up yet (run supabase/migrations/0005_site_campaigns.sql)." }, { status: 503 });
    }
    return NextResponse.json({ error: "Could not save. Please try again." }, { status: 502 });
  }
}
