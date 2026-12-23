import CampaignEditor from "@/components/CampaignEditor";
import { SITE_URL, fetchSiteCampaign, campaignTablesReady, campaignStats, campaignAudit, changedKeys } from "@/lib/campaigns";

export const dynamic = "force-dynamic";

const SLUG = "acj-single-2027";
const pct = (a: number, b: number) => (b ? `${((a / b) * 100).toFixed(1)}%` : "—");
const money = (cents: number) => "$" + (cents / 100).toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default async function CampaignsPage() {
  const [site, ready, stats, audit] = await Promise.all([
    fetchSiteCampaign(SLUG).catch(() => null),
    campaignTablesReady(),
    campaignStats(SLUG, 30),
    campaignAudit(SLUG),
  ]);

  if (!site?.config) {
    return <div className="rounded-xl border bg-white p-6 text-sm text-slate-600">Couldn&apos;t reach the website&apos;s campaign settings ({SITE_URL}/api/campaign/). Try again in a minute.</div>;
  }
  const n = (e: string) => stats?.counts[e] || 0;
  const tiles = [
    { label: "Pop-up views", value: n("acj_promotion_impression").toLocaleString() },
    { label: "Pop-up click-through", value: pct(n("acj_promotion_clicked"), n("acj_promotion_impression")), sub: `${n("acj_promotion_clicked")} clicks · ${n("acj_promotion_dismissed")} closed` },
    { label: "Bar clicks", value: n("acj_announcement_clicked").toLocaleString() },
    { label: "Comparison viewed", value: n("acj_package_comparison_viewed").toLocaleString(), sub: `${n("acj_single_enrollment_selected")} chose Single Enrollment` },
    { label: "Checkout conversion", value: pct(n("acj_purchase_completed"), n("acj_checkout_started")), sub: `${n("acj_checkout_started")} started · ${n("acj_purchase_completed")} paid` },
    { label: "Revenue (incl. tax & shipping)", value: money(stats?.revenueCents || 0) },
  ];

  return (
    <div className="space-y-6 max-w-[1400px]">
      <div className="bg-white rounded-xl shadow-sm border px-6 py-5 flex flex-wrap items-center justify-between gap-4" style={{ borderColor: "#E7E5E1" }}>
        <div>
          <p className="text-xs font-semibold text-slate-500">Website campaign</p>
          <h2 className="text-lg font-semibold text-slate-900">{site.config.name}</h2>
          <p className="text-sm text-slate-500">{site.product ? `${site.product.name} · ${site.product.sku} · ${site.product.price} CAD + tax` : "No product linked"}</p>
        </div>
        <span className="px-3 py-1.5 rounded-full text-xs font-bold" style={site.live ? { background: "#ecfdf3", color: "#027a48" } : { background: "#f2f4f7", color: "#475467" }}>
          {site.live ? "Live on the website" : "Not showing on the website"}
        </span>
      </div>

      <div>
        <p className="text-xs font-semibold text-slate-500 mb-2">Last 30 days{stats ? "" : " — no data yet (tables not set up)"}</p>
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
          {tiles.map((t) => (
            <div key={t.label} className="bg-white rounded-xl border px-4 py-3" style={{ borderColor: "#E7E5E1" }}>
              <p className="text-[11px] font-semibold text-slate-500">{t.label}</p>
              <p className="text-xl font-semibold text-slate-900 mt-1">{t.value}</p>
              {t.sub && <p className="text-[11px] text-slate-400 mt-0.5">{t.sub}</p>}
            </div>
          ))}
        </div>
      </div>

      <CampaignEditor slug={SLUG} initial={site.config} price={site.price} siteUrl={SITE_URL} tablesReady={ready} />

      <div className="bg-white rounded-xl shadow-sm border overflow-hidden" style={{ borderColor: "#E7E5E1" }}>
        <div className="px-6 py-4 border-b" style={{ borderColor: "#F2F0EC" }}><h3 className="text-sm font-semibold text-slate-800">Change history</h3></div>
        {audit.length ? (
          <ul className="divide-y text-sm" style={{ borderColor: "#F2F0EC" }}>
            {audit.map((a, i) => (
              <li key={i} className="px-6 py-3 flex flex-wrap gap-x-4 gap-y-1">
                <span className="font-semibold text-slate-800">{a.changed_by || "Unknown"}</span>
                <span className="text-slate-500">{new Date(a.changed_at).toLocaleString("en-CA", { timeZone: "America/Toronto" })}</span>
                <span className="text-slate-600">changed: {changedKeys(a.before, a.after).join(", ") || "nothing"}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-6 py-4 text-sm text-slate-500">No changes yet.</p>
        )}
      </div>
    </div>
  );
}
