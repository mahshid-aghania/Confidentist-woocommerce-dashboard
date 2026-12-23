// Website campaigns (homepage pop-up + announcement bar on www.confidentist.ca).
// The website owns the defaults (Confidentist-products lib/campaigns/acj.ts) and reads
// overrides from Supabase `site_campaigns`; this dashboard writes those overrides and an
// audit row per change (site_campaign_audit). Events come from `campaign_events`.
import { supaSelect } from "@/lib/supa";

export const SITE_URL = process.env.SITE_URL || "https://www.confidentist.ca";

export type CampaignConfig = {
  slug: string; name: string; active: boolean; popup: boolean; bar: boolean;
  startsAt: string | null; endsAt: string | null; product: string;
  label: string; headline: string; subheadline: string; description: string; priceLabel: string; priceNote: string;
  trust: string; cardKicker: string; cardTitle: string;
  ctaLabel: string; ctaHref: string; secondaryLabel: string; secondaryHref: string; disclaimer: string;
  image: string; imageAlt: string; chips: string[]; barText: string; barCta: string; frequencyHours: number;
  countdown: { enabled: boolean; verified: boolean; at: string | null; label: string };
};

export const EDITABLE: (keyof CampaignConfig)[] = [
  "name", "active", "popup", "bar", "startsAt", "endsAt", "label", "headline", "subheadline", "description",
  "priceLabel", "priceNote", "trust", "cardKicker", "cardTitle", "ctaLabel", "ctaHref", "secondaryLabel", "secondaryHref", "disclaimer", "image", "imageAlt",
  "chips", "barText", "barCta", "frequencyHours", "countdown",
];

// Current settings + live state, as the website sees them.
export async function fetchSiteCampaign(slug: string) {
  const res = await fetch(`${SITE_URL}/api/campaign/?slug=${encodeURIComponent(slug)}`, { cache: "no-store", headers: { "User-Agent": "ConfiDentist-Dashboard" } });
  if (!res.ok) throw new Error(`Website answered ${res.status}`);
  return (await res.json()) as { live: boolean; price: string; product: { name: string; sku: string; price: string } | null; config?: CampaignConfig };
}

export async function campaignTablesReady(): Promise<boolean> {
  try { await supaSelect("site_campaigns", { select: "slug", limit: "1" }); return true; } catch { return false; }
}

export type CampaignStats = { counts: Record<string, number>; revenueCents: number; since: string };

export async function campaignStats(slug: string, days = 30): Promise<CampaignStats | null> {
  const since = new Date(Date.now() - days * 864e5).toISOString();
  try {
    const rows: { event: string; value_cents: number | null }[] = await supaSelect("campaign_events", {
      select: "event,value_cents", campaign: `eq.${slug}`, created_at: `gte.${since}`, limit: "50000",
    });
    const counts: Record<string, number> = {};
    let revenueCents = 0;
    for (const r of rows) {
      counts[r.event] = (counts[r.event] || 0) + 1;
      if (r.event === "acj_purchase_completed") revenueCents += r.value_cents || 0;
    }
    return { counts, revenueCents, since };
  } catch {
    return null;
  }
}

export async function campaignAudit(slug: string) {
  try {
    return (await supaSelect("site_campaign_audit", { select: "changed_by,changed_at,before,after", slug: `eq.${slug}`, order: "changed_at.desc", limit: "15" })) as {
      changed_by: string | null; changed_at: string; before: Record<string, unknown> | null; after: Record<string, unknown> | null;
    }[];
  } catch {
    return [];
  }
}

// Which fields differ between two configs (for the audit list).
export function changedKeys(before: Record<string, unknown> | null, after: Record<string, unknown> | null) {
  const keys = new Set([...Object.keys(before || {}), ...Object.keys(after || {})]);
  return [...keys].filter((k) => JSON.stringify((before || {})[k]) !== JSON.stringify((after || {})[k]));
}
