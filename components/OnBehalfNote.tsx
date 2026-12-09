import { UserRoundPlus } from "lucide-react";

// Staff reminder that matches the "Registering on behalf of someone else?" card on the website,
// Stripe checkout and receipts: the student name/email should be the course participant's,
// while billing and payment may belong to whoever paid.
export default function OnBehalfNote({ className = "" }: { className?: string }) {
  return (
    <aside
      aria-label="Registered on behalf of someone else"
      className={`flex items-start gap-3 rounded-xl ${className}`}
      style={{ background: "#FAF8F3", border: "1px solid #E5DFD3", padding: "12px 14px" }}
    >
      <span
        className="grid place-items-center shrink-0 rounded-lg"
        style={{ width: 30, height: 30, background: "#fff", border: "1px solid #E5DFD3", color: "#B69A68" }}
      >
        <UserRoundPlus size={16} strokeWidth={1.75} aria-hidden="true" />
      </span>
      <div className="min-w-0">
        <p style={{ margin: 0, fontSize: 13, fontWeight: 650, color: "#171717", lineHeight: 1.35 }}>
          Registered on behalf of someone else?
        </p>
        <p style={{ margin: "2px 0 0", fontSize: 12.5, lineHeight: 1.55, color: "#716B61" }}>
          The student name and email should be the <strong style={{ color: "#3d3a35", fontWeight: 600 }}>course participant&rsquo;s</strong>. Billing and payment may be in the purchaser&rsquo;s name.
        </p>
      </div>
    </aside>
  );
}
