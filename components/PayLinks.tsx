"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Link2, Copy, Check, ExternalLink } from "lucide-react";
import type { RemainingInstallment } from "@/lib/db";

const money = (n: number) => "$" + n.toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
function day(d: string | null) {
  if (!d) return "";
  const [y, m, dd] = d.split("-").map(Number);
  return new Date(y, m - 1, dd).toLocaleDateString("en-CA", { month: "short", day: "numeric" });
}

// Stripe pay link per OVERDUE payment: copy/open it when it exists, or create one
// (one-time link for the exact amount on file; it's saved on the payment and marked paid
// automatically when Stripe confirms).
export default function PayLinks({ schedule }: { schedule: RemainingInstallment[] }) {
  const overdue = schedule.filter((s) => s.overdue && s.id);
  if (!overdue.length) return null;
  return (
    <div className="cd-paylinks" onClick={(e) => e.stopPropagation()}>
      {overdue.map((s) => <PayLinkRow key={s.id} inst={s} />)}
    </div>
  );
}

function PayLinkRow({ inst }: { inst: RemainingInstallment }) {
  const router = useRouter();
  const [url, setUrl] = useState<string | null>(inst.linkUrl);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [copied, setCopied] = useState(false);

  async function create() {
    setBusy(true); setErr("");
    try {
      const res = await fetch("/api/payment-link/create", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ installmentId: inst.id }) });
      const data = await res.json();
      if (!res.ok || !data.url) throw new Error(data.error || "Couldn't create the link.");
      setUrl(data.url); setConfirm(false);
      router.refresh();
    } catch (e: any) {
      setErr(e.message || "Couldn't create the link.");
    } finally {
      setBusy(false);
    }
  }
  async function copy() {
    if (!url) return;
    try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch {}
  }

  const what = `${inst.label} · ${money(inst.amount)}${inst.dueDate ? ` · due ${day(inst.dueDate)}` : ""}`;
  return (
    <div className="cd-paylink">
      <span className="cd-paylink-what">{what}</span>
      {url ? (
        <>
          <button type="button" className="cd-paylink-btn" onClick={copy} title={url}>
            {copied ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />} {copied ? "Copied" : "Copy pay link"}
          </button>
          <a className="cd-paylink-open" href={url} target="_blank" rel="noreferrer" aria-label="Open pay link"><ExternalLink size={12} aria-hidden="true" /></a>
        </>
      ) : confirm ? (
        <>
          <span className="cd-paylink-ask">Create a {money(inst.amount)} link for #{inst.orderNumber}?</span>
          <button type="button" className="cd-paylink-go" onClick={create} disabled={busy}>{busy ? "Creating…" : "Create"}</button>
          <button type="button" className="cd-paylink-cancel" onClick={() => setConfirm(false)} disabled={busy}>Cancel</button>
        </>
      ) : (
        <button type="button" className="cd-paylink-btn cd-paylink-new" onClick={() => setConfirm(true)}>
          <Link2 size={12} aria-hidden="true" /> Create Stripe pay link
        </button>
      )}
      {err && <span className="cd-paylink-err" role="alert">{err}</span>}
    </div>
  );
}
