"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { StickyNote, Plus, X } from "lucide-react";

export type StaffNote = { content: string; author: string; createdAt: string; orderNumber: string };

function when(iso: string) {
  if (!iso) return "";
  return new Date(iso).toLocaleString("en-CA", { timeZone: "America/Toronto", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

// Follow-up notes on a late payment (Shiva / Shirin: "called, paying Friday", "postponed", …).
// Shows the newest notes with who wrote them and when, and an inline "Add note" form. Notes are
// saved on the order (order_notes), so they also appear on the order page.
export default function LateNotes({ orderNumbers, notes, compact = false, alwaysOpen = false }: { orderNumbers: string[]; notes: StaffNote[]; compact?: boolean; alwaysOpen?: boolean }) {
  const router = useRouter();
  const [list, setList] = useState<StaffNote[]>(notes);
  const [open, setOpen] = useState(alwaysOpen);
  const [all, setAll] = useState(false);
  const [text, setText] = useState("");
  const [order, setOrder] = useState(orderNumbers[0] || "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function save() {
    if (!text.trim() || busy) return;
    setBusy(true); setErr("");
    try {
      const res = await fetch("/api/notes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ orderNumber: order, content: text }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Couldn't save the note.");
      setList([data.note, ...list]);
      setText(""); setOpen(alwaysOpen); setAll(false);
      router.refresh();
    } catch (e: any) {
      setErr(e.message || "Couldn't save the note.");
    } finally {
      setBusy(false);
    }
  }

  const shown = all ? list : list.slice(0, compact ? 1 : 2);
  return (
    <div className="cd-latenotes" onClick={(e) => e.stopPropagation()}>
      {shown.length > 0 && (
        <ul className="cd-latenotes-list">
          {shown.map((n, i) => (
            <li key={`${n.createdAt}-${i}`}>
              <StickyNote size={12} aria-hidden="true" className="cd-latenotes-ico" />
              <div className="min-w-0">
                <p className="cd-latenotes-text">{n.content}</p>
                <p className="cd-latenotes-meta">
                  {n.author || "Staff"}{n.createdAt ? ` · ${when(n.createdAt)}` : ""}{orderNumbers.length > 1 && n.orderNumber ? ` · #${n.orderNumber}` : ""}
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}
      <div className="cd-latenotes-actions">
        {!open && (
          <button type="button" className="cd-latenotes-add" onClick={() => setOpen(true)}>
            <Plus size={12} aria-hidden="true" /> Add note
          </button>
        )}
        {list.length > shown.length && !open && (
          <button type="button" className="cd-latenotes-more" onClick={() => setAll(true)}>Show all {list.length}</button>
        )}
        {all && list.length > (compact ? 1 : 2) && !open && (
          <button type="button" className="cd-latenotes-more" onClick={() => setAll(false)}>Show less</button>
        )}
      </div>
      {open && (
        <div className="cd-latenotes-form">
          <textarea
            autoFocus
            rows={2}
            maxLength={1000}
            value={text}
            placeholder="Add a follow-up note — e.g. Called, she will pay on Friday"
            aria-label="Note"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) save();
              if (e.key === "Escape" && !alwaysOpen) setOpen(false);
            }}
          />
          <div className="cd-latenotes-row">
            {orderNumbers.length > 1 && (
              <select value={order} onChange={(e) => setOrder(e.target.value)} aria-label="Order">
                {orderNumbers.map((o) => <option key={o} value={o}>#{o}</option>)}
              </select>
            )}
            {err && <span className="cd-latenotes-err" role="alert">{err}</span>}
            <span className="flex-1" />
            {!alwaysOpen && (
              <button type="button" className="cd-latenotes-cancel" onClick={() => { setOpen(false); setErr(""); }} aria-label="Cancel">
                <X size={13} aria-hidden="true" /> Cancel
              </button>
            )}
            <button type="button" className="cd-latenotes-save" onClick={save} disabled={busy || !text.trim()}>
              {busy ? "Saving…" : "Save note"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
