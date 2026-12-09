import { StickyNote } from "lucide-react";
import type { OrderNote } from "@/lib/db";

// Notes on an order: staff notes (withdrawn, postponed, refunded …) and automated
// Stripe-check notes, newest first. Staff notes are highlighted.
export default function OrderNotes({ notes }: { notes: OrderNote[] }) {
  if (!notes.length) return null;
  return (
    <section className="rounded-2xl bg-white overflow-hidden fade-up" style={{ border: "1px solid #E7E5E1", boxShadow: "0 1px 2px rgba(9,9,11,0.04), 0 8px 24px -16px rgba(9,9,11,0.18)" }}>
      <div className="flex items-center gap-2 px-5 py-3.5" style={{ borderBottom: "1px solid #F2F0EC" }}>
        <StickyNote size={17} style={{ color: "#18181B" }} aria-hidden="true" />
        <h2 className="font-semibold" style={{ color: "#09090B", fontSize: 15 }}>Notes</h2>
        <span className="ml-auto text-xs" style={{ color: "#68707E" }}>{notes.length} note{notes.length === 1 ? "" : "s"}</span>
      </div>
      <ul>
        {notes.map((n, i) => {
          const staff = !/^claude/i.test(n.author);
          const when = n.createdAt
            ? new Date(n.createdAt).toLocaleDateString("en-CA", { timeZone: "America/Toronto", month: "short", day: "numeric", year: "numeric" })
            : "";
          return (
            <li key={i} className="px-5 py-3" style={{ borderTop: i ? "1px solid #F2F0EC" : undefined, background: staff ? "#FEFCE8" : undefined }}>
              <p className="text-sm" style={{ color: staff ? "#713F12" : "#2C2E34", fontWeight: staff ? 500 : 400 }}>{n.content}</p>
              <p className="mt-1 text-xs" style={{ color: "#8A909A" }}>{n.author || "—"}{when ? ` · ${when}` : ""}</p>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
