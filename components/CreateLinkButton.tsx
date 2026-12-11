"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import CopyLinkButton from "./CopyLinkButton";

const money = (n: number) => "$" + n.toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// "Create link" for an unpaid payment that has no Stripe payment link yet (Payments table on
// the order pages). Asks first, then makes a one-time link for this payment via
// /api/payment-link/create — which refuses if the amount shown here isn't the amount on record.
export default function CreateLinkButton({ installmentId, amount }: { installmentId: string; amount: number }) {
  const router = useRouter();
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [url, setUrl] = useState<string | null>(null);
  const [err, setErr] = useState("");

  if (url) {
    return (
      <span style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
        <a href={url} target="_blank" rel="noreferrer" title={url}
          style={{ background: "#18181B", color: "#fff", borderRadius: 8, padding: "4px 10px", fontSize: 12.5, fontWeight: 600, textDecoration: "none" }}>
          Payment link ↗
        </a>
        <CopyLinkButton url={url} />
      </span>
    );
  }

  async function create() {
    setBusy(true); setErr("");
    try {
      const res = await fetch("/api/payment-link/create", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ installmentId, expectedAmount: amount }),
      });
      const data = await res.json();
      if (!res.ok || !data.url) throw new Error(data.error || "Couldn't create the link.");
      setUrl(data.url);
      router.refresh();
    } catch (e: any) {
      setErr(e.message || "Couldn't create the link.");
    } finally {
      setBusy(false);
    }
  }

  const btn = { borderRadius: 8, padding: "4px 10px", fontSize: 12.5, fontWeight: 600, cursor: "pointer", whiteSpace: "nowrap" as const };
  return (
    <span style={{ display: "inline-flex", flexDirection: "column", gap: 4, whiteSpace: "normal" }}>
      {ask ? (
        <span style={{ display: "inline-flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
          <span style={{ fontSize: 12.5, color: "#4A3A1C", fontWeight: 600 }}>Create {money(amount)} link?</span>
          <button type="button" onClick={create} disabled={busy} style={{ ...btn, background: "#18181B", color: "#fff", border: 0, opacity: busy ? 0.5 : 1 }}>
            {busy ? "Creating…" : "Create"}
          </button>
          <button type="button" onClick={() => { setAsk(false); setErr(""); }} disabled={busy} style={{ ...btn, background: "none", color: "#5C6370", border: 0, padding: "4px 4px" }}>
            Cancel
          </button>
        </span>
      ) : (
        <button type="button" onClick={() => setAsk(true)} style={{ ...btn, background: "#fff", color: "#18181B", border: "1px solid #DCD8D0" }}>
          + Create link
        </button>
      )}
      {err && <span role="alert" style={{ fontSize: 12, color: "#A83246", maxWidth: 260 }}>{err}</span>}
    </span>
  );
}
