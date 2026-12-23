"use client";

import { useMemo, useState } from "react";
import type { CampaignConfig } from "@/lib/campaigns";

type Props = { slug: string; initial: CampaignConfig; price: string; siteUrl: string; tablesReady: boolean };

const box = "bg-white rounded-xl shadow-sm border overflow-hidden";
const border = { borderColor: "#E7E5E1" };
const input = "w-full px-3 py-2 rounded-lg border text-sm text-slate-800 outline-none focus:ring-2 focus:ring-blue-200";
const inputStyle = { borderColor: "#E7E5E1", background: "#FAF9F6" };

// ISO → value for <input type="datetime-local"> in the browser's time zone, and back.
const toLocal = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};
const fromLocal = (v: string) => (v ? new Date(v).toISOString() : null);

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));

// Same markup and stylesheet as the website's pop-up (/_assets/acj-campaign.css).
function previewDoc(c: CampaignConfig, price: string, siteUrl: string) {
  const fill = (s: string) => esc(s.split("{price}").join(price));
  const kick = ["Program", "Cohort", "Package"];
  const chips = (c.chips || []).map((t, i) => `<span class="cfp-chip"><small>${kick[i] || ""}</small>${esc(t)}</span>`).join("");
  const parts = fill(c.barText).split(" — ");
  return `<!DOCTYPE html><html><head><base href="${siteUrl}/"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Playfair+Display:wght@700&family=Inter:wght@400;500;600;700&display=swap"><link rel="stylesheet" href="${siteUrl}/_assets/acj-campaign.css"><style>body{margin:0;background:#dfe6f0;font-family:Inter,sans-serif}.cfp-overlay{position:absolute;opacity:1;top:42px}.cfp-overlay .cfp-modal{opacity:1;transform:none}.cfp-bar{position:absolute}</style></head><body>
${c.bar ? `<div class="cfp-bar"><span class="cfp-bar-dot"></span><span class="cfp-bar-text"><strong>${parts[0]}</strong>${parts.length > 1 ? `<span class="cfp-long"> — ${parts.slice(1).join(" — ")}</span>` : ""}</span><a class="cfp-bar-cta" href="#">${esc(c.barCta)} →</a><button class="cfp-bar-x">×</button></div>` : ""}
${c.popup ? `<div class="cfp-overlay cfp-in"><div class="cfp-modal"><button class="cfp-x">×</button><div class="cfp-copy"><span class="cfp-label"><i></i>${esc(c.label)}</span><h2 class="cfp-h">${esc(c.headline)}</h2><p class="cfp-sub">${esc(c.subheadline)}</p><p class="cfp-desc">${esc(c.description)}</p><div class="cfp-price-row"><span class="cfp-price">${esc(price)}</span><span class="cfp-price-meta"><b>CAD + applicable tax</b>${esc(c.priceNote)}</span></div><div class="cfp-actions"><a class="cfp-cta" href="#">${fill(c.ctaLabel)} <span>→</span></a><a class="cfp-link" href="#">${esc(c.secondaryLabel)}</a></div>${c.countdown.enabled && c.countdown.verified && c.countdown.at ? `<p class="cfp-count">${esc(c.countdown.label)} — ${esc(new Date(c.countdown.at).toLocaleString("en-CA", { timeZone: "America/Toronto" }))}</p>` : ""}<p class="cfp-fine">${esc(c.disclaimer)}</p></div><div class="cfp-media"><span class="cfp-grab"></span><img src="${esc(c.image)}" alt=""><div class="cfp-chips">${chips}</div></div></div></div>` : `<p style="padding:80px 24px;text-align:center;color:#555">Pop-up is switched off.</p>`}
</body></html>`;
}

export default function CampaignEditor({ slug, initial, price, siteUrl, tablesReady }: Props) {
  const [c, setC] = useState<CampaignConfig>(initial);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [view, setView] = useState<"desktop" | "mobile">("desktop");
  const set = <K extends keyof CampaignConfig>(k: K, v: CampaignConfig[K]) => setC((p) => ({ ...p, [k]: v }));
  const doc = useMemo(() => previewDoc(c, price, siteUrl), [c, price, siteUrl]);

  async function save(patch?: Partial<CampaignConfig>) {
    const next = { ...c, ...(patch || {}) };
    setSaving(true);
    setMsg(null);
    try {
      const res = await fetch("/api/campaigns", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ slug, config: next }) });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || "Could not save.");
      setC(next);
      setMsg({ ok: true, text: `Saved by ${j.by}. The website updates within about a minute.` });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setSaving(false);
    }
  }

  const text = (k: keyof CampaignConfig, label: string, opts: { area?: boolean; hint?: string } = {}) => (
    <label className="block">
      <span className="block text-xs font-semibold text-slate-500 mb-1">{label}</span>
      {opts.area ? (
        <textarea className={input} style={inputStyle} rows={3} value={String(c[k] ?? "")} onChange={(e) => set(k, e.target.value as never)} />
      ) : (
        <input className={input} style={inputStyle} value={String(c[k] ?? "")} onChange={(e) => set(k, e.target.value as never)} />
      )}
      {opts.hint && <span className="block text-[11px] text-slate-400 mt-1">{opts.hint}</span>}
    </label>
  );
  const toggle = (k: "active" | "popup" | "bar", label: string, hint: string) => (
    <label className="flex items-start gap-3 py-2 cursor-pointer">
      <input type="checkbox" className="mt-1 h-4 w-4" checked={c[k]} onChange={(e) => set(k, e.target.checked)} />
      <span><span className="block text-sm font-semibold text-slate-800">{label}</span><span className="block text-xs text-slate-500">{hint}</span></span>
    </label>
  );

  return (
    <div className="space-y-6">
      {!tablesReady && (
        <div className="rounded-xl border px-5 py-4 text-sm" style={{ borderColor: "#f0c75e", background: "#fff8e6", color: "#5b4300" }}>
          <b>One-time setup needed.</b> The campaign tables don&apos;t exist in Supabase yet, so changes can&apos;t be saved. Run
          <code className="mx-1">supabase/migrations/0005_site_campaigns.sql</code> (website repo) in the Supabase SQL editor. Until then the website uses its built-in defaults shown below.
        </div>
      )}

      <div className={box} style={border}>
        <div className="px-6 py-4 border-b flex flex-wrap items-center justify-between gap-3" style={{ borderColor: "#F2F0EC" }}>
          <div>
            <h3 className="text-sm font-semibold text-slate-800">On / off</h3>
            <p className="text-xs text-slate-500">The pop-up and the announcement bar share these switches.</p>
          </div>
          <div className="flex gap-2">
            <button disabled={saving || !tablesReady} onClick={() => save({ active: !c.active })}
              className="px-4 py-2 rounded-lg text-sm font-semibold text-white disabled:opacity-50" style={{ background: c.active ? "#b42318" : "#027a48" }}>
              {c.active ? "Turn campaign off now" : "Turn campaign on now"}
            </button>
          </div>
        </div>
        <div className="px-6 py-3 grid md:grid-cols-3 gap-x-6">
          {toggle("active", "Campaign active", "Master switch for everything below.")}
          {toggle("popup", "Homepage pop-up", "Shown on the homepage, once per visit.")}
          {toggle("bar", "Announcement bar", "Slim bar above the menu on every page.")}
        </div>
        <div className="px-6 pb-5 grid md:grid-cols-3 gap-4">
          <label className="block"><span className="block text-xs font-semibold text-slate-500 mb-1">Start (optional)</span>
            <input type="datetime-local" className={input} style={inputStyle} value={toLocal(c.startsAt)} onChange={(e) => set("startsAt", fromLocal(e.target.value))} /></label>
          <label className="block"><span className="block text-xs font-semibold text-slate-500 mb-1">End (optional)</span>
            <input type="datetime-local" className={input} style={inputStyle} value={toLocal(c.endsAt)} onChange={(e) => set("endsAt", fromLocal(e.target.value))} /></label>
          <label className="block"><span className="block text-xs font-semibold text-slate-500 mb-1">Hide after closing (hours)</span>
            <input type="number" min={1} max={720} className={input} style={inputStyle} value={c.frequencyHours} onChange={(e) => set("frequencyHours", Number(e.target.value))} /></label>
        </div>
      </div>

      <div className="grid xl:grid-cols-2 gap-6 items-start">
        <div className={box} style={border}>
          <div className="px-6 py-4 border-b" style={{ borderColor: "#F2F0EC" }}>
            <h3 className="text-sm font-semibold text-slate-800">Wording, image and links</h3>
            <p className="text-xs text-slate-500">Write <code>{"{price}"}</code> where the price should appear — it always comes from the product ({price}), so it can&apos;t be mistyped here.</p>
          </div>
          <div className="p-6 space-y-4">
            {text("name", "Campaign name (staff only)")}
            {text("label", "Announcement label")}
            {text("headline", "Main headline")}
            {text("subheadline", "Supporting headline")}
            {text("description", "Description", { area: true })}
            {text("priceNote", "Price description")}
            <div className="grid md:grid-cols-2 gap-4">
              {text("ctaLabel", "Main button")}
              {text("ctaHref", "Main button link", { hint: "A page on the site, e.g. /acj-programs/single-enrollment/" })}
              {text("secondaryLabel", "Second link")}
              {text("secondaryHref", "Second link goes to")}
            </div>
            {text("disclaimer", "Disclaimer")}
            <div className="grid md:grid-cols-2 gap-4">
              {text("image", "Image", { hint: "Path on the website, e.g. /images/campaigns/acj-single-enrollment.jpg" })}
              {text("imageAlt", "Image description (for screen readers)")}
            </div>
            <label className="block"><span className="block text-xs font-semibold text-slate-500 mb-1">Image cards (up to 3, one per line)</span>
              <textarea className={input} style={inputStyle} rows={3} value={(c.chips || []).join("\n")} onChange={(e) => set("chips", e.target.value.split("\n").map((s) => s.trim()).filter(Boolean).slice(0, 3))} /></label>
            {text("barText", "Announcement bar text")}
            {text("barCta", "Announcement bar button")}

            <fieldset className="rounded-lg border p-4" style={border}>
              <legend className="px-1 text-xs font-semibold text-slate-500">Countdown (optional)</legend>
              <p className="text-xs text-slate-500 mb-3">Only for an <b>officially announced</b> NDEB seat-opening date and time. The countdown never resets and disappears when the time passes.</p>
              <label className="flex items-center gap-2 text-sm mb-2"><input type="checkbox" checked={c.countdown.enabled} onChange={(e) => set("countdown", { ...c.countdown, enabled: e.target.checked })} /> Show a countdown</label>
              <label className="flex items-center gap-2 text-sm mb-3"><input type="checkbox" checked={c.countdown.verified} onChange={(e) => set("countdown", { ...c.countdown, verified: e.target.checked })} /> I confirmed this date on the NDEB website</label>
              <div className="grid md:grid-cols-2 gap-4">
                <input type="datetime-local" className={input} style={inputStyle} value={toLocal(c.countdown.at)} onChange={(e) => set("countdown", { ...c.countdown, at: fromLocal(e.target.value) })} />
                <input className={input} style={inputStyle} value={c.countdown.label} onChange={(e) => set("countdown", { ...c.countdown, label: e.target.value })} />
              </div>
            </fieldset>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button disabled={saving || !tablesReady} onClick={() => save()} className="px-5 py-2 rounded-lg text-sm font-semibold text-white disabled:opacity-50" style={{ background: "#18181B" }}>
                {saving ? "Saving…" : "Save changes"}
              </button>
              <button type="button" onClick={() => { setC(initial); setMsg(null); }} className="px-4 py-2 rounded-lg text-sm font-semibold border" style={border}>Undo unsaved changes</button>
              {msg && <span role="status" className="text-sm" style={{ color: msg.ok ? "#027a48" : "#b42318" }}>{msg.text}</span>}
            </div>
          </div>
        </div>

        <div className={`${box} xl:sticky xl:top-4`} style={border}>
          <div className="px-6 py-4 border-b flex items-center justify-between" style={{ borderColor: "#F2F0EC" }}>
            <h3 className="text-sm font-semibold text-slate-800">Preview</h3>
            <div className="inline-flex rounded-lg border p-0.5" style={border} role="group" aria-label="Preview size">
              {(["desktop", "mobile"] as const).map((v) => (
                <button key={v} onClick={() => setView(v)} aria-pressed={view === v}
                  className="px-3 py-1 text-xs font-semibold rounded-md" style={view === v ? { background: "#18181B", color: "#fff" } : {}}>
                  {v === "desktop" ? "Desktop" : "Mobile"}
                </button>
              ))}
            </div>
          </div>
          <div className="p-4 overflow-auto" style={{ background: "#F4F3F0" }}>
            {view === "desktop" ? (
              <div style={{ width: 1100, height: 760, transform: "scale(.55)", transformOrigin: "0 0", marginBottom: -340, marginRight: -495 }}>
                <iframe title="Desktop preview" srcDoc={doc} style={{ width: 1100, height: 760, border: 0, borderRadius: 12, background: "#fff" }} sandbox="allow-same-origin" />
              </div>
            ) : (
              <iframe title="Mobile preview" srcDoc={doc} style={{ width: 390, height: 760, border: 0, borderRadius: 24, background: "#fff", display: "block", margin: "0 auto" }} sandbox="allow-same-origin" />
            )}
            <p className="text-[11px] text-slate-400 mt-3">Unsaved changes show here first. The live site: <a className="underline" href={siteUrl} target="_blank" rel="noreferrer">{siteUrl.replace("https://", "")}</a></p>
          </div>
        </div>
      </div>
    </div>
  );
}
