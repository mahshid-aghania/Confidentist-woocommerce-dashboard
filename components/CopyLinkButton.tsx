"use client";

import { useState } from "react";

// Copies a payment link to the clipboard. Never opens or pays anything.
export default function CopyLinkButton({ url }: { url: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try { await navigator.clipboard.writeText(url); } catch { window.prompt("Copy this link:", url); return; }
        setDone(true);
        setTimeout(() => setDone(false), 1600);
      }}
      style={{
        border: "1px solid #DCD8D0", background: done ? "#EAF6F0" : "#fff", color: done ? "#168064" : "#18181B",
        borderRadius: 8, padding: "3px 9px", fontSize: 12.5, fontWeight: 600, cursor: "pointer", whiteSpace: "nowrap",
      }}
    >
      {done ? "Copied ✓" : "Copy"}
    </button>
  );
}
